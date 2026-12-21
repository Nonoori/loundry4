import { verifyPassword, hashPassword, createSessionCookie, writeAuditLog, json } from "../../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  try {
    const { identifier, password } = await request.json();
    const idClean = (identifier || "").trim();
    const idLower = idClean.toLowerCase();
    const phoneClean = idClean.replace(/[^0-9]/g, "");

    if (!idClean || !password) {
      return json({ ok: false, error: "Login ID / Email / No. WA dan password wajib diisi." }, 400);
    }

    const user = await env.DB.prepare(
      "SELECT * FROM users WHERE LOWER(email) = ? OR phone = ? OR UPPER(login_id) = UPPER(?) LIMIT 1"
    ).bind(idLower, phoneClean || idClean, idClean).first();

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return json({ ok: false, error: "Kredensial tidak valid." }, 401);
    }

    if (user.password_hash.startsWith("plain:")) {
      const upgraded = await hashPassword(password);
      await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(upgraded, user.id).run();
    }

    await env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(user.id).run();

    let outletId = null;
    let ownerId = null;
    if (user.role === "owner") {
      ownerId = user.id;
      const out = await env.DB.prepare("SELECT id FROM outlets WHERE owner_id = ? LIMIT 1").bind(user.id).first();
      outletId = out ? out.id : null;
    } else if (user.role === "pegawai") {
      const emp = await env.DB.prepare("SELECT outlet_id FROM employees WHERE user_id = ? LIMIT 1").bind(user.id).first();
      if (emp) {
        outletId = emp.outlet_id;
        const out = await env.DB.prepare("SELECT owner_id FROM outlets WHERE id = ?").bind(outletId).first();
        ownerId = out ? out.owner_id : null;
      }
    }

    await writeAuditLog(env, {
      actor_user_id: user.id,
      actor_role: user.role,
      action: "LOGIN",
      target_table: "users",
      target_id: user.id,
      ip_address: request.headers.get("CF-Connecting-IP"),
      detail: `Login berhasil (${user.login_id || user.email || user.phone})`
    });

    const cookie = await createSessionCookie({ id: user.id, login_id: user.login_id, role: user.role, name: user.name, outlet_id: outletId, owner_id: ownerId }, env);
    return json({ ok: true, user: { id: user.id, login_id: user.login_id, name: user.name, role: user.role, outlet_id: outletId } }, 200, { "Set-Cookie": cookie });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
