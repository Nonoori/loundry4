import { sha256Hex, hmacSha256Hex, writeAuditLog, json } from "../../_lib/auth.js";

function getTimestamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
}

async function parseBody(request) {
  const ct = (request.headers.get("Content-Type") || "").toLowerCase();
  if (ct.includes("application/json")) return await request.json();
  const params = new URLSearchParams(await request.text());
  return Object.fromEntries(params.entries());
}

export async function onRequestPost({ request, env }) {
  const va = env.IPAYMU_VA;
  const apiKey = env.IPAYMU_API_KEY;
  const baseUrl = (env.IPAYMU_BASE_URL || "https://sandbox.ipaymu.com").replace(/\/$/, "");
  if (!va || !apiKey) return json({ ok: false, error: "iPaymu env belum dikonfigurasi." }, 500);

  try {
    const payload = await parseBody(request);
    const trxId = String(payload.trx_id || "").trim();
    const referenceId = String(payload.reference_id || "").trim();
    if (!trxId || !referenceId) return json({ ok: false, error: "trx_id atau reference_id kosong." }, 400);

    const paymentRow = await env.DB.prepare("SELECT * FROM payments WHERE reference_id = ? LIMIT 1").bind(referenceId).first();
    if (!paymentRow) return json({ ok: false, error: "Transaksi tidak ditemukan." }, 404);
    if (paymentRow.status === "paid") return json({ ok: true, message: "Sudah diproses (idempoten)." });

    const checkBody = JSON.stringify({ transactionId: trxId });
    const bodyHash = (await sha256Hex(checkBody)).toLowerCase();
    const signature = await hmacSha256Hex(apiKey, `POST:${va}:${bodyHash}:${apiKey}`);

    const checkRes = await fetch(`${baseUrl}/api/v2/transaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", va, signature, timestamp: getTimestamp() },
      body: checkBody
    });

    const checkResult = await checkRes.json();
    const trxData = checkResult?.Data;
    if (!checkRes.ok || !trxData) return json({ ok: false, error: "Gagal verifikasi ke iPaymu." }, 502);

    if (Number(trxData.Status) !== 1) return json({ ok: false, message: "Belum lunas." }, 200);
    if (Number(trxData.Amount || 0) < 55000) return json({ ok: false, error: "Nominal kurang." }, 400);

    await env.DB.batch([
      env.DB.prepare("UPDATE payments SET status = 'paid', trx_id = ?, paid_at = datetime('now') WHERE reference_id = ?").bind(trxId, referenceId),
      env.DB.prepare(
        `UPDATE subscriptions
         SET plan_id = 'plan-premium', plan_type = 'premium', status = 'active', max_outlets = 5, price_idr = 55000,
             payment_method = ?, is_extendable = 1,
             expires_at = CASE WHEN expires_at > datetime('now') THEN datetime(expires_at, '+30 days') ELSE datetime('now', '+30 days') END
         WHERE owner_id = ?`
      ).bind(`ipaymu_paid:${referenceId}`, paymentRow.owner_id),
      env.DB.prepare(
        "INSERT INTO notifications (id, target_role, title, message) VALUES (?, 'superadmin', 'Pembayaran Premium Lunas', ?)"
      ).bind("ntf-" + crypto.randomUUID().slice(0, 8), `Owner ${paymentRow.owner_id} membayar Rp 55.000 (trx ${trxId}).`)
    ]);

    await writeAuditLog(env, {
      actor_user_id: paymentRow.owner_id,
      actor_role: "owner",
      action: "PAYMENT_PAID",
      target_table: "payments",
      target_id: paymentRow.id,
      ip_address: request.headers.get("CF-Connecting-IP"),
      detail: `iPaymu lunas: ${referenceId} (trx ${trxId})`
    });

    return json({ ok: true, message: "Premium aktif (+30 hari)." });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
