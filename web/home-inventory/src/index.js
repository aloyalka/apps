// Home Inventory — Cloudflare Worker.
// Serves the app page (public/index.html) and a small JSON API backed by D1.
// Everything under /api/ except /api/login needs the family login cookie.

const COOKIE = 'hi_session';
const SESSION_DAYS = 365;
const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MAX_IMAGE_BYTES = 1900000;

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}

async function settings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map(r => [r.key, r.value]));
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', fromB64(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(msg))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function checkPassword(pw, s) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(s.pw_salt), iterations: Number(s.pw_iter || 100000) }, key, 256);
  return timingSafeEqual(b64(bits), s.pw_hash);
}

async function makeSession(s) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  return `${exp}.${await hmac(s.session_secret, 'session:' + exp)}`;
}

async function validSession(req, s) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return timingSafeEqual(sig, await hmac(s.session_secret, 'session:' + exp));
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

async function api(req, env, url) {
  const path = url.pathname.slice(5); // after "/api/"
  const method = req.method;
  const s = await settings(env);

  if (path === 'login' && method === 'POST') {
    const { password } = await req.json().catch(() => ({}));
    if (typeof password !== 'string' || !(await checkPassword(password, s))) {
      await new Promise(r => setTimeout(r, 800));
      return json({ error: 'Wrong password' }, 401);
    }
    return json({ ok: true }, 200, { 'set-cookie': cookieHeader(await makeSession(s), SESSION_DAYS * 86400) });
  }
  if (path === 'logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookieHeader('', 0) });

  if (!(await validSession(req, s))) return json({ error: 'Not logged in' }, 401);

  if (path === 'state' && method === 'GET') {
    const [locs, items] = await env.DB.batch([
      env.DB.prepare('SELECT id, name, photos, sort, updated_at FROM locations ORDER BY sort, updated_at'),
      env.DB.prepare('SELECT id, location_id, data, updated_at FROM items'),
    ]);
    return json({
      locations: locs.results.map(r => ({ id: r.id, name: r.name, photos: JSON.parse(r.photos), sort: r.sort, updatedAt: r.updated_at })),
      items: items.results.map(r => ({ ...JSON.parse(r.data), id: r.id, locationId: r.location_id, updatedAt: r.updated_at })),
    });
  }

  const m = path.match(/^(locations|items|img)\/([^/]+)$/);
  if (!m || !ID_RE.test(m[2])) return json({ error: 'Not found' }, 404);
  const [, kind, id] = m;
  const now = Date.now();

  if (kind === 'locations') {
    if (method === 'PUT') {
      const b = await req.json();
      if (typeof b.name !== 'string' || !b.name.trim() || !Array.isArray(b.photos)) return json({ error: 'Bad location' }, 400);
      await env.DB.prepare('INSERT OR REPLACE INTO locations (id, name, photos, sort, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(id, b.name.slice(0, 200), JSON.stringify(b.photos), Number(b.sort) || 0, now).run();
      return json({ ok: true, updatedAt: now });
    }
    if (method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM locations WHERE id = ?').bind(id),
        env.DB.prepare('DELETE FROM items WHERE location_id = ?').bind(id),
      ]);
      return json({ ok: true });
    }
  }

  if (kind === 'items') {
    if (method === 'PUT') {
      const b = await req.json();
      if (typeof b.name !== 'string' || !b.name.trim() || typeof b.locationId !== 'string') return json({ error: 'Bad item' }, 400);
      const data = { name: b.name.slice(0, 300), desc: String(b.desc || '').slice(0, 5000), images: Array.isArray(b.images) ? b.images : [], dot: b.dot || null, archived: !!b.archived };
      await env.DB.prepare('INSERT OR REPLACE INTO items (id, location_id, data, updated_at) VALUES (?, ?, ?, ?)')
        .bind(id, b.locationId, JSON.stringify(data), now).run();
      return json({ ok: true, updatedAt: now });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM items WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }

  if (kind === 'img') {
    if (method === 'GET') {
      const r = await env.DB.prepare('SELECT mime, bytes FROM images WHERE id = ?').bind(id).first();
      if (!r) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(r.bytes), { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=31536000, immutable' } });
    }
    if (method === 'PUT') {
      const mime = (req.headers.get('content-type') || '').split(';')[0];
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) return json({ error: 'Bad image type' }, 400);
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > MAX_IMAGE_BYTES) return json({ error: 'Image too large' }, 413);
      await env.DB.prepare('INSERT OR IGNORE INTO images (id, mime, bytes, created_at) VALUES (?, ?, ?, ?)').bind(id, mime, bytes, now).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM images WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
  }
  return json({ error: 'Method not allowed' }, 405);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); }
    catch (e) { return json({ error: String((e && e.message) || e) }, 500); }
  },
};
