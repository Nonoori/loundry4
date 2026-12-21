import { getSession, json } from "../../_lib/auth.js";

export async function onRequestPost({ request, env }) {
  const session = await getSession(request, env);
  if (!session) return json({ ok: false, error: "Unauthorized" }, 401);
  try {
    const { id } = await request.json();
    await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE id = ?").bind(id).run();
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
