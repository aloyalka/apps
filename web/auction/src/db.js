import { SCHEMA } from './schema.js';
import { now } from './http.js';

let schemaReady = false;
export async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.exec(SCHEMA.replace(/\n\s*/g, ' ').replace(/;\s*/g, ';\n'));
  schemaReady = true;
}

export const all = async (env, sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results || [];
export const first = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).first();
export const run = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run();

export async function getMeta(env, k) {
  const r = await first(env, 'SELECT v FROM meta WHERE k = ?', k);
  return r ? r.v : null;
}
export const setMeta = (env, k, v) => run(env, 'INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v));

export const log = (env, eventId, email, action, details = {}) =>
  run(env, 'INSERT INTO activity (event_id, at, email, action, details) VALUES (?, ?, ?, ?, ?)', eventId, now(), email, action, JSON.stringify(details));

export const touch = (env, eventId) => run(env, 'UPDATE events SET updated_at = ? WHERE id = ?', now(), eventId);

// Tell everyone watching this event to refresh (Durable Object fan-out).
export function notify(env, ctx, eventId, what = 'event') {
  if (!env.ROOM) return;
  const stub = env.ROOM.get(env.ROOM.idFromName(eventId));
  const p = stub.fetch('https://room/broadcast', { method: 'POST', body: JSON.stringify({ what, at: now() }) }).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(p);
}
