import { json, body, fail, str, num, now } from '../http.js';
import { all, first, run, log, touch, notify } from '../db.js';
import { requireAdmin, isAdmin } from '../auth.js';
import { defaultPresetFor, presetRules } from '../scoring/presets.js';

const COLORS = ['#1E88E5', '#E53935', '#FDD835', '#43A047', '#8E24AA', '#FB8C00', '#00ACC1', '#6D4C41', '#3949AB', '#D81B60', '#7CB342', '#546E7A'];
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

export async function loadEvent(env, id) {
  const ev = await first(env, 'SELECT * FROM events WHERE id = ?', id);
  if (!ev) fail(404, 'Event not found');
  ev.squad_rules = JSON.parse(ev.squad_rules || '[]');
  ev.scoring = ev.scoring ? JSON.parse(ev.scoring) : presetRules(defaultPresetFor(ev.format));
  return ev;
}

export async function snapshot(env, id, user) {
  const event = await loadEvent(env, id);
  const [teams, players, stints, injuries, activity] = await Promise.all([
    all(env, 'SELECT * FROM teams WHERE event_id = ? ORDER BY id', id),
    all(env, 'SELECT * FROM players WHERE event_id = ? ORDER BY id', id),
    all(env, 'SELECT * FROM stints WHERE event_id = ? ORDER BY id', id),
    all(env, 'SELECT * FROM injuries WHERE event_id = ? ORDER BY at', id),
    all(env, 'SELECT id, at, email, action, details FROM activity WHERE event_id = ? ORDER BY id DESC LIMIT 40', id),
  ]);
  activity.forEach((a) => (a.details = JSON.parse(a.details || '{}')));
  const admin = isAdmin(user);
  const ownTeams = teams.filter((t) => t.owner_email && t.owner_email.toLowerCase() === user.email).map((t) => t.id);
  return { event, teams, players, stints, injuries, activity, me: { email: user.email, admin, ownTeams } };
}

function cleanPlayer(p) {
  return {
    name: str(p.name, 'Player name', { max: 80 }),
    team_label: str(p.team_label ?? p.team, 'team', { optional: true, max: 40 }),
    origin: str(p.origin ?? p.classification, 'origin', { optional: true, max: 30 }),
    category: str(p.category, 'category', { optional: true, max: 40 }),
    role: str(p.role ?? p.position, 'role', { optional: true, max: 30 }),
  };
}

async function insertPlayers(env, eventId, list, addedLater = 0) {
  const stmts = list.filter((p) => p && String(p.name || '').trim()).map((p) => {
    const c = cleanPlayer(p);
    return env.DB.prepare('INSERT INTO players (event_id, name, team_label, origin, category, role, ext_id, ext_name, status, added_later) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(eventId, c.name, c.team_label, c.origin, c.category, c.role, p.ext_id || null, p.ext_name || null, addedLater ? 'unsold' : 'available', addedLater);
  });
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return stmts.length;
}

export function eventRoutes(r) {
  r.add('GET', '/api/events', async ({ env }) => {
    const rows = await all(env, `SELECT e.id, e.name, e.kind, e.status, e.format, e.budget, e.max_players, e.series_name, e.created_at, e.updated_at,
      (SELECT COUNT(*) FROM teams t WHERE t.event_id = e.id) AS teams,
      (SELECT COUNT(*) FROM players p WHERE p.event_id = e.id) AS players,
      (SELECT COUNT(*) FROM players p WHERE p.event_id = e.id AND p.status = 'sold') AS sold
      FROM events e ORDER BY e.updated_at DESC`);
    return json(rows);
  });

  r.add('POST', '/api/events', async ({ env, user, req }) => {
    requireAdmin(user);
    const b = await body(req);
    const kind = b.kind === 'draft' ? 'draft' : 'auction';
    const format = ['t20', 'odi', 'test'].includes(b.format) ? b.format : 't20';
    const teams = Array.isArray(b.teams) ? b.teams : [];
    if (teams.length < 2) fail(400, 'Add at least 2 teams');
    if (teams.some((t) => !String(t.name || '').trim())) fail(400, 'Every team needs a name');
    const id = newId();
    const preset = defaultPresetFor(format);
    await run(env, `INSERT INTO events (id, name, kind, budget, max_players, status, squad_rules, scoring, scoring_preset, format, draft_snake, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, str(b.name, 'Tournament name', { max: 80 }), kind,
    kind === 'auction' ? num(b.budget, 'Budget per team', { min: 0 }) : null,
    num(b.max_players, 'Max players per team', { min: 1, max: 60 }),
    JSON.stringify(Array.isArray(b.squad_rules) ? b.squad_rules : []),
    JSON.stringify(presetRules(preset)), preset, format, b.draft_snake === false ? 0 : 1, user.email, now(), now());
    const tStmts = teams.map((t, i) => env.DB.prepare('INSERT INTO teams (event_id, name, color, owner_email, draft_pos) VALUES (?, ?, ?, ?, ?)')
      .bind(id, str(t.name, 'Team name', { max: 40 }), /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : COLORS[i % COLORS.length],
        t.owner_email ? String(t.owner_email).toLowerCase().trim() : null, i + 1));
    await env.DB.batch(tStmts);
    const count = await insertPlayers(env, id, Array.isArray(b.players) ? b.players : []);
    await log(env, id, user.email, 'created', { teams: teams.length, players: count });
    return json({ id });
  });

  r.add('GET', '/api/events/:id', async ({ env, user, params }) => json(await snapshot(env, params.id, user)));

  r.add('PATCH', '/api/events/:id', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    const b = await body(req);
    const set = {};
    if (b.name !== undefined) set.name = str(b.name, 'Tournament name', { max: 80 });
    if (b.budget !== undefined && ev.kind === 'auction') set.budget = num(b.budget, 'Budget', { min: 0 });
    if (b.max_players !== undefined) set.max_players = num(b.max_players, 'Max players', { min: 1, max: 60 });
    if (b.status !== undefined) set.status = b.status === 'done' ? 'done' : 'live';
    if (b.format !== undefined && ['t20', 'odi', 'test'].includes(b.format)) set.format = b.format;
    if (b.squad_rules !== undefined) set.squad_rules = JSON.stringify(Array.isArray(b.squad_rules) ? b.squad_rules : []);
    if (b.scoring !== undefined) set.scoring = JSON.stringify(b.scoring);
    if (b.scoring_preset !== undefined) set.scoring_preset = str(b.scoring_preset, 'preset', { optional: true });
    if (b.draft_snake !== undefined) set.draft_snake = b.draft_snake ? 1 : 0;
    const keys = Object.keys(set);
    if (keys.length) {
      await run(env, `UPDATE events SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => set[k]), now(), params.id);
      await log(env, params.id, user.email, 'settings', { changed: keys });
      notify(env, ctx, params.id, keys.includes('scoring') ? 'points' : 'event');
    }
    return json({ ok: true });
  });

  r.add('DELETE', '/api/events/:id', async ({ env, user, params }) => {
    requireAdmin(user);
    const id = params.id;
    await env.DB.batch(['events:id', 'teams', 'players', 'stints', 'injuries', 'matches', 'perf', 'adjustments', 'activity'].map((t) => {
      const [table, col] = t.includes(':') ? t.split(':') : [t, 'event_id'];
      return env.DB.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).bind(id);
    }));
    return json({ ok: true });
  });

  r.add('PATCH', '/api/events/:id/teams/:tid', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const b = await body(req);
    const t = await first(env, 'SELECT * FROM teams WHERE id = ? AND event_id = ?', params.tid, params.id);
    if (!t) fail(404, 'Team not found');
    await run(env, 'UPDATE teams SET name = ?, color = ?, owner_email = ? WHERE id = ?',
      b.name !== undefined ? str(b.name, 'Team name', { max: 40 }) : t.name,
      /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : t.color,
      b.owner_email !== undefined ? (String(b.owner_email || '').toLowerCase().trim() || null) : t.owner_email, t.id);
    await touch(env, params.id);
    notify(env, ctx, params.id);
    return json({ ok: true });
  });

  r.add('POST', '/api/events/:id/players', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    await loadEvent(env, params.id);
    const b = await body(req);
    const count = await insertPlayers(env, params.id, Array.isArray(b.players) ? b.players : [b], 0);
    await log(env, params.id, user.email, 'players added', { count });
    notify(env, ctx, params.id);
    return json({ ok: true, count });
  });

  r.add('PATCH', '/api/events/:id/players/:pid', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const p = await first(env, 'SELECT * FROM players WHERE id = ? AND event_id = ?', params.pid, params.id);
    if (!p) fail(404, 'Player not found');
    const b = await body(req);
    const c = cleanPlayer({ ...p, ...b });
    await run(env, 'UPDATE players SET name = ?, team_label = ?, origin = ?, category = ?, role = ?, ext_id = ?, ext_name = ? WHERE id = ?',
      c.name, c.team_label, c.origin, c.category, c.role,
      b.ext_id !== undefined ? (b.ext_id || null) : p.ext_id, b.ext_name !== undefined ? (b.ext_name || null) : p.ext_name, p.id);
    notify(env, ctx, params.id);
    return json({ ok: true });
  });

  r.add('DELETE', '/api/events/:id/players/:pid', async ({ env, ctx, user, params }) => {
    requireAdmin(user);
    const p = await first(env, 'SELECT * FROM players WHERE id = ? AND event_id = ?', params.pid, params.id);
    if (!p) fail(404, 'Player not found');
    if (p.status === 'sold') fail(400, 'Release this player from his team first');
    await run(env, 'DELETE FROM players WHERE id = ?', p.id);
    notify(env, ctx, params.id);
    return json({ ok: true });
  });
}
