import { getSession, writeAuditLog, json } from "../../_lib/auth.js";

export async function onRequestPatch({ request, env, params }) {
  const session = await getSession(request, env);
  if (!session || !session.outlet_id) return json({ ok: false, error: "Unauthorized" }, 401);

  try {
    const id = params.id;
    const body = await request.json();
    const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND outlet_id = ?").bind(id, session.outlet_id).first();
    if (!order) return json({ ok: false, error: "Order tidak ditemukan." }, 404);

    const newStatus = body.status || order.status;
    const newPayment = body.payment_status || order.payment_status;
    const paidAt = (newPayment === "Lunas" && !order.paid_at) ? new Date().toISOString() : order.paid_at;

    await env.DB.prepare("UPDATE orders SET status = ?, payment_status = ?, paid_at = ? WHERE id = ? AND outlet_id = ?")
      .bind(newStatus, newPayment, paidAt, id, session.outlet_id).run();

    await writeAuditLog(env, {
      actor_user_id: session.uid,
      actor_role: session.role,
      action: "UPDATE_ORDER",
      target_table: "orders",
      target_id: id,
      ip_address: request.headers.get("CF-Connecting-IP"),
      detail: `Update ${order.order_code}: status=${newStatus}, bayar=${newPayment}`
    });

    return json({ ok: true, id, status: newStatus, payment_status: newPayment });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
