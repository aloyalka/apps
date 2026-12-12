import { json, body, fail, str, now } from '../http.js';
import { all, run, first } from '../db.js';
import { requireAdmin, isAdmin } from '../auth.js';

export function userRoutes(r) {
  r.add('GET', '/api/me', async ({ user }) => json({ user, admin: isAdmin(user) }));

  r.add('GET', '/api/users', async ({ env, user }) => {
    requireAdmin(user);
    return json(await all(env, 'SELECT email, name, role, added_by, added_at FROM users ORDER BY role, email'));
  });

  r.add('POST', '/api/users', async ({ env, user, req }) => {
    requireAdmin(user);
    const b = await body(req);
    const emails = String(b.emails || b.email || '').toLowerCase().split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
    if (!emails.length) fail(400, 'Enter at least one email');
    const bad = emails.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad.length) fail(400, `Not a valid email: ${bad.join(', ')}`);
    const role = b.role === 'admin' ? 'admin' : 'member';
    for (const e of emails) {
      await run(env, `INSERT INTO users (email, name, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET role = excluded.role, name = COALESCE(excluded.name, users.name)`,
      e, str(b.name, 'name', { optional: true }), role, user.email, now());
    }
    return json({ ok: true, added: emails.length });
  });

  r.add('PATCH', '/api/users/:email', async ({ env, user, req, params }) => {
    requireAdmin(user);
    const b = await body(req);
    const email = params.email.toLowerCase();
    if (b.role) {
      if (email === user.email && b.role !== 'admin') fail(400, "You can't remove your own admin role");
      await run(env, 'UPDATE users SET role = ? WHERE email = ?', b.role === 'admin' ? 'admin' : 'member', email);
    }
    if (b.name !== undefined) await run(env, 'UPDATE users SET name = ? WHERE email = ?', str(b.name, 'name', { optional: true }), email);
    return json({ ok: true });
  });

  r.add('DELETE', '/api/users/:email', async ({ env, user, params }) => {
    requireAdmin(user);
    const email = params.email.toLowerCase();
    if (email === user.email) fail(400, "You can't remove yourself");
    const admins = await first(env, "SELECT COUNT(*) c FROM users WHERE role = 'admin' AND email != ?", email);
    if (!admins.c) fail(400, 'Keep at least one admin');
    await run(env, 'DELETE FROM users WHERE email = ?', email);
    return json({ ok: true });
  });
}
