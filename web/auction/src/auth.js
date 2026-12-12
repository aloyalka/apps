// Who is calling?
// In production, Cloudflare Access sits in front of the app and signs every request
// with a JWT (Cf-Access-Jwt-Assertion). We verify it, then check the email against the
// app's own allowlist (users table). Admins manage that list from the Users screen.
// For local development only, DEV_EMAIL in .dev.vars stands in for the login.
import { fail, now } from './http.js';

let certCache = { at: 0, keys: null };

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function accessKeys(team) {
  if (certCache.keys && Date.now() - certCache.at < 3600_000) return certCache.keys;
  const res = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
  if (!res.ok) fail(503, 'Could not reach Cloudflare Access');
  const { keys } = await res.json();
  certCache = { at: Date.now(), keys };
  return keys;
}

async function verifyAccessJwt(token, env) {
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  const keys = await accessKeys(env.ACCESS_TEAM);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.exp && payload.exp * 1000 < Date.now()) return null;
  return payload.email ? String(payload.email).toLowerCase() : null;
}

async function callerEmail(req, env) {
  if (env.ACCESS_TEAM && env.ACCESS_AUD) {
    const token = req.headers.get('Cf-Access-Jwt-Assertion') ||
      (req.headers.get('Cookie') || '').match(/CF_Authorization=([^;]+)/)?.[1];
    if (!token) return null;
    return verifyAccessJwt(token, env);
  }
  if (env.DEV_EMAIL) return String(env.DEV_EMAIL).toLowerCase();
  return null;
}

export async function identify(req, env) {
  const email = await callerEmail(req, env);
  if (!email) {
    if (!env.ACCESS_TEAM || !env.ACCESS_AUD) fail(503, 'Login is not set up yet. Turn on Cloudflare Access and set ACCESS_TEAM and ACCESS_AUD.');
    fail(401, 'Please sign in');
  }
  const admins = String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  let user = await env.DB.prepare('SELECT email, name, role FROM users WHERE email = ?').bind(email).first();
  if (!user && admins.includes(email)) {
    await env.DB.prepare('INSERT OR IGNORE INTO users (email, role, added_by, added_at) VALUES (?, ?, ?, ?)')
      .bind(email, 'admin', 'setup', now()).run();
    user = { email, name: null, role: 'admin' };
  }
  if (!user) fail(403, `${email} doesn't have access yet. Ask the admin to add you.`);
  return user;
}

export const isAdmin = (user) => user.role === 'admin';
export function requireAdmin(user) { if (!isAdmin(user)) fail(403, 'Only admins can do this'); }
