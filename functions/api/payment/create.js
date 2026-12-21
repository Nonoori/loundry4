import { getSession, sha256Hex, hmacSha256Hex, json } from "../../_lib/auth.js";

function getTimestamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
}

export async function onRequestPost({ request, env }) {
  const session = await getSession(request, env);
  if (!session) return json({ ok: false, error: "Silakan login terlebih dahulu." }, 401);
  if (session.role !== "owner" && session.role !== "superadmin") {
    return json({ ok: false, error: "Hanya owner yang dapat melakukan upgrade paket." }, 403);
  }

  const va = env.IPAYMU_VA;
  const apiKey = env.IPAYMU_API_KEY;
  const baseUrl = (env.IPAYMU_BASE_URL || "https://sandbox.ipaymu.com").replace(/\/$/, "");
  if (!va || !apiKey) return json({ ok: false, error: "IPAYMU_VA / IPAYMU_API_KEY belum diisi." }, 500);

  try {
    const ownerId = session.owner_id || session.uid;
    const owner = await env.DB.prepare("SELECT id, name, email, phone FROM users WHERE id = ? LIMIT 1").bind(ownerId).first();
    if (!owner) return json({ ok: false, error: "Data owner tidak ditemukan." }, 404);

    const origin = new URL(request.url).origin;
    const price = 55000;
    const referenceId = `EDOBI-${ownerId}-${Date.now()}`;

    await env.DB.prepare(
      `INSERT INTO payments (id, reference_id, owner_id, plan_id, amount_idr, payment_method, status)
       VALUES (?, ?, ?, 'plan-premium', ?, 'ipaymu', 'pending')`
    ).bind("pay-" + crypto.randomUUID().slice(0, 8), referenceId, ownerId, price).run();

    const payload = {
      product: ["Paket Premium edobi (30 Hari - Maks 5 Outlet)"],
      qty: ["1"],
      price: [String(price)],
      returnUrl: `${origin}/app.html?payment=return&ref=${encodeURIComponent(referenceId)}`,
      cancelUrl: `${origin}/app.html?payment=cancel&ref=${encodeURIComponent(referenceId)}`,
      notifyUrl: `${origin}/api/webhook/ipaymu`,
      referenceId,
      buyerName: owner.name || "Owner Laundry",
      buyerEmail: owner.email || "owner@edobi.id",
      buyerPhone: owner.phone || "6281234567890"
    };

    const bodyString = JSON.stringify(payload);
    const bodyHash = (await sha256Hex(bodyString)).toLowerCase();
    const signature = await hmacSha256Hex(apiKey, `POST:${va}:${bodyHash}:${apiKey}`);

    const ipaymuRes = await fetch(`${baseUrl}/api/v2/payment`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        va,
        signature,
        timestamp: getTimestamp()
      },
      body: bodyString
    });

    const result = await ipaymuRes.json();
    if (!ipaymuRes.ok || result.Status !== 200 || !result.Data?.Url) {
      return json({ ok: false, error: result.Message || "Gagal membuat pembayaran iPaymu." }, 502);
    }

    return json({ ok: true, reference_id: referenceId, payment_url: result.Data.Url, amount: price });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
