import { getSession, json } from "../_lib/auth.js";

export async function onRequestGet({ request, env }) {
  const session = await getSession(request, env);
  if (!session) return json({ ok: false, error: "Silakan login terlebih dahulu." }, 401);

  try {
    const appSettings = await env.DB.prepare("SELECT * FROM app_settings LIMIT 1").first();

    if (session.role === "superadmin") {
      const [outlets, users, plans, subscriptions, payments, orders, notifications, auditLogs] = await Promise.all([
        env.DB.prepare("SELECT * FROM outlets ORDER BY created_at DESC").all(),
        env.DB.prepare("SELECT id, login_id, name, email, phone, role, is_active, last_login_at, created_at FROM users ORDER BY created_at DESC").all(),
        env.DB.prepare("SELECT * FROM subscription_plans").all(),
        env.DB.prepare("SELECT * FROM subscriptions ORDER BY started_at DESC").all(),
        env.DB.prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT 100").all(),
        env.DB.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 100").all(),
        env.DB.prepare("SELECT * FROM notifications WHERE target_role IN ('all', 'superadmin') ORDER BY created_at DESC LIMIT 50").all(),
        env.DB.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100").all(),
      ]);
      return json({
        ok: true,
        role: "superadmin",
        user: session,
        data: {
          app_settings: appSettings,
          outlets: outlets.results,
          users: users.results,
          plans: plans.results,
          subscriptions: subscriptions.results,
          payments: payments.results,
          orders: orders.results,
          notifications: notifications.results,
          audit_logs: auditLogs.results
        }
      });
    }

    const outletId = session.outlet_id;
    if (!outletId) return json({ ok: false, error: "Outlet tidak ditemukan." }, 404);

    const [outlet, services, orders, expenses, employees, subscription, notifications] = await Promise.all([
      env.DB.prepare("SELECT * FROM outlets WHERE id = ?").bind(outletId).first(),
      env.DB.prepare("SELECT * FROM services WHERE outlet_id = ? AND is_active = 1").bind(outletId).all(),
      env.DB.prepare("SELECT * FROM orders WHERE outlet_id = ? ORDER BY created_at DESC LIMIT 200").bind(outletId).all(),
      env.DB.prepare("SELECT * FROM expenses WHERE outlet_id = ? ORDER BY created_at DESC LIMIT 100").bind(outletId).all(),
      env.DB.prepare("SELECT e.*, u.login_id, u.name, u.phone, u.email FROM employees e JOIN users u ON e.user_id = u.id WHERE e.outlet_id = ?").bind(outletId).all(),
      env.DB.prepare("SELECT * FROM subscriptions WHERE owner_id = ? ORDER BY started_at DESC LIMIT 1").bind(session.owner_id).first(),
      env.DB.prepare("SELECT * FROM notifications WHERE (outlet_id = ? OR target_role = 'all') ORDER BY created_at DESC LIMIT 30").bind(outletId).all(),
    ]);

    return json({
      ok: true,
      role: session.role,
      user: session,
      data: {
        app_settings: appSettings,
        outlet,
        services: services.results,
        orders: orders.results,
        expenses: expenses.results,
        employees: employees.results,
        subscription,
        notifications: notifications.results
      }
    });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}
