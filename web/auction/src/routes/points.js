import { json, body, fail, num, str, now } from '../http.js';
import { all, first, run, log, notify } from '../db.js';
import { requireAdmin } from '../auth.js';
import { loadEvent } from './events.js';
import { scorePlayer, matchInStint } from '../scoring/engine.js';
import { PRESETS } from '../scoring/presets.js';

// Builds the whole points picture for an event from raw stats + rules + stints.
// Nothing is stored pre-calculated, so changing a rule re-scores the season instantly.
export async function computePoints(env, eventId) {
  const ev = await loadEvent(env, eventId);
  const [teams, players, stints, injuries, matches, perf, adjustments] = await Promise.all([
    all(env, 'SELECT * FROM teams WHERE event_id = ? ORDER BY id', eventId),
    all(env, 'SELECT * FROM players WHERE event_id = ?', eventId),
    all(env, 'SELECT * FROM stints WHERE event_id = ?', eventId),
    all(env, 'SELECT * FROM injuries WHERE event_id = ?', eventId),
    all(env, 'SELECT * FROM matches WHERE event_id = ? ORDER BY start_at', eventId),
    all(env, 'SELECT match_id, ext_player_id, stats FROM perf WHERE event_id = ?', eventId),
    all(env, 'SELECT * FROM adjustments WHERE event_id = ?', eventId),
  ]);
  const byExt = new Map(players.filter((p) => p.ext_id).map((p) => [String(p.ext_id), p]));
  const matchById = new Map(matches.map((m) => [m.id, m]));

  // points[player_id][match_id] = { total, lines }
  const points = new Map();
  const put = (pid, mid, val) => {
    if (!points.has(pid)) points.set(pid, new Map());
    const m = points.get(pid);
    const cur = m.get(mid) || { total: 0, lines: [] };
    cur.total = Math.round((cur.total + val.total) * 100) / 100;
    cur.lines.push(...val.lines);
    m.set(mid, cur);
  };
  for (const row of perf) {
    const p = byExt.get(String(row.ext_player_id));
    if (!p) continue;
    put(p.id, row.match_id, scorePlayer(JSON.parse(row.stats), ev.scoring, { role: p.role }));
  }
  for (const a of adjustments) put(a.player_id, a.match_id, { total: a.pts, lines: [{ label: `Manual adjustment${a.note ? ': ' + a.note : ''}`, pts: a.pts }] });

  const playerById = new Map(players.map((p) => [p.id, p]));
  const injuryById = new Map(injuries.map((i) => [i.id, i]));
  const outInjury = new Map(injuries.map((i) => [`${i.out_player_id}:${i.team_id}:${i.at}`, i]));

  const teamOut = teams.map((t) => {
    const rows = stints.filter((s) => s.team_id === t.id).map((s) => {
      const p = playerById.get(s.player_id) || { name: '?' };
      let pts = 0, played = 0;
      for (const [mid, val] of points.get(s.player_id) || []) {
        const m = matchById.get(mid);
        if (m && matchInStint(m.start_at, s)) { pts += val.total; played += 1; }
      }
      const injuredBy = s.end_at !== null ? outInjury.get(`${s.player_id}:${t.id}:${s.end_at}`) : null;
      const replacementFor = s.injury_id ? injuryById.get(s.injury_id) : null;
      return {
        stint_id: s.id, player_id: s.player_id, name: p.name, role: p.role, team_label: p.team_label, origin: p.origin,
        price: p.price, linked: !!p.ext_id, start_at: s.start_at, end_at: s.end_at, kind: s.kind,
        injury_id: injuredBy ? injuredBy.id : null,
        replaces: replacementFor ? (playerById.get(replacementFor.out_player_id)?.name || null) : null,
        replaced_by: injuredBy ? (playerById.get(injuredBy.in_player_id)?.name || null) : null,
        replacement_injury_id: replacementFor ? replacementFor.id : null,
        pts: Math.round(pts * 100) / 100, matches: played,
      };
    });
    rows.sort((a, b) => (b.end_at === null) - (a.end_at === null) || b.pts - a.pts);
    const total = Math.round(rows.reduce((a, r) => a + r.pts, 0) * 100) / 100;
    return { id: t.id, name: t.name, color: t.color, owner_email: t.owner_email, total, rows };
  });
  teamOut.sort((a, b) => b.total - a.total);
  teamOut.forEach((t, i) => (t.rank = i > 0 && t.total === teamOut[i - 1].total ? teamOut[i - 1].rank : i + 1));

  const lastSync = matches.reduce((a, m) => Math.max(a, m.last_sync || 0), 0) || null;
  const live = matches.filter((m) => m.status === 'live').length;
  return { ev, teams: teamOut, points, matches, players, lastSync, live };
}

export function pointsRoutes(r) {
  r.add('GET', '/api/events/:id/points', async ({ env, params }) => {
    const { teams, matches, lastSync, live, ev } = await computePoints(env, params.id);
    return json({
      teams, lastSync, live, series: ev.series_name,
      matches: { total: matches.length, done: matches.filter((m) => m.final).length },
    });
  });

  // One player's match-by-match breakdown (and which team each match counted for).
  r.add('GET', '/api/events/:id/players/:pid/points', async ({ env, params }) => {
    const { points, matches, players, teams } = await computePoints(env, params.id);
    const pid = Number(params.pid);
    const p = players.find((x) => x.id === pid);
    if (!p) fail(404, 'Player not found');
    const stints = await all(env, 'SELECT * FROM stints WHERE player_id = ?', pid);
    const teamName = Object.fromEntries(teams.map((t) => [t.id, t.name]));
    const mine = points.get(pid) || new Map();
    const list = matches.filter((m) => mine.has(m.id)).map((m) => {
      const s = stints.find((st) => matchInStint(m.start_at, st));
      return { match_id: m.id, name: m.name, start_at: m.start_at, status: m.status, counts_for: s ? teamName[s.team_id] : null, ...mine.get(m.id) };
    });
    return json({ player: p, matches: list, total: Math.round(list.reduce((a, x) => a + x.total, 0) * 100) / 100 });
  });

  r.add('GET', '/api/presets', async () => json(Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, v]))));

  r.add('POST', '/api/events/:id/adjustments', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const b = await body(req);
    const m = await first(env, 'SELECT id FROM matches WHERE id = ? AND event_id = ?', b.match_id, params.id);
    const p = await first(env, 'SELECT id, name FROM players WHERE id = ? AND event_id = ?', b.player_id, params.id);
    if (!m || !p) fail(400, 'Pick a match and a player');
    await run(env, 'INSERT INTO adjustments (event_id, match_id, player_id, pts, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params.id, m.id, p.id, num(b.pts, 'Points'), str(b.note, 'note', { optional: true }), user.email, now());
    await log(env, params.id, user.email, 'points adjusted', { player: p.name, pts: Number(b.pts) });
    notify(env, ctx, params.id, 'points');
    return json({ ok: true });
  });

  r.add('DELETE', '/api/events/:id/adjustments/:aid', async ({ env, ctx, user, params }) => {
    requireAdmin(user);
    await run(env, 'DELETE FROM adjustments WHERE id = ? AND event_id = ?', params.aid, params.id);
    notify(env, ctx, params.id, 'points');
    return json({ ok: true });
  });
}
