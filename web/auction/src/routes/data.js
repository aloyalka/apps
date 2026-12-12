// Cricket data: API key, tournament linking, player linking, matches and manual sync.
import { json, body, fail, str } from '../http.js';
import { all, first, run, log, setMeta, notify } from '../db.js';
import { requireAdmin } from '../auth.js';
import { loadEvent } from './events.js';
import * as provider from '../providers/cricketdata.js';
import { apiKey, hitsToday, refreshSchedule, getSquad, syncAll, syncMatch } from '../sync.js';
import { autoLink } from '../names.js';

const needKey = async (env) => (await apiKey(env)) || fail(400, 'Add your CricketData API key in Settings first');
const wrap = async (fn) => { try { return await fn(); } catch (e) { if (e.status) throw e; fail(502, e.message); } };

export function dataRoutes(r) {
  r.add('GET', '/api/settings', async ({ env, user }) => {
    requireAdmin(user);
    return json({
      hasKey: !!(await apiKey(env)), keyFromEnv: !!env.CRICKETDATA_KEY,
      hitsToday: await hitsToday(env), limit: Number(env.API_DAILY_LIMIT || 95),
      accessOn: !!(env.ACCESS_TEAM && env.ACCESS_AUD),
    });
  });

  r.add('POST', '/api/settings', async ({ env, user, req }) => {
    requireAdmin(user);
    const b = await body(req);
    if (b.cricketdata_key !== undefined) await setMeta(env, 'cricketdata_key', String(b.cricketdata_key || '').trim());
    return json({ ok: true });
  });

  r.add('GET', '/api/provider/series', async ({ env, user, url }) => {
    requireAdmin(user);
    const key = await needKey(env);
    const q = url.searchParams.get('q') || '';
    return json(await wrap(() => provider.searchSeries(key, q)));
  });

  r.add('POST', '/api/events/:id/series', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    const b = await body(req);
    const sid = str(b.series_id, 'Tournament');
    if (ev.series_id && ev.series_id !== sid) {
      await run(env, 'DELETE FROM perf WHERE event_id = ?', ev.id);
      await run(env, 'DELETE FROM adjustments WHERE event_id = ?', ev.id);
      await run(env, 'DELETE FROM matches WHERE event_id = ?', ev.id);
    }
    await run(env, 'UPDATE events SET series_id = ?, series_name = ? WHERE id = ?', sid, str(b.series_name, 'name', { optional: true }), ev.id);
    const count = await wrap(() => refreshSchedule(env, sid));
    await log(env, ev.id, user.email, 'tournament linked', { series: b.series_name, matches: count });
    notify(env, ctx, ev.id, 'points');
    return json({ ok: true, matches: count });
  });

  r.add('GET', '/api/events/:id/squad', async ({ env, user, params, url }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    if (!ev.series_id) fail(400, 'Link a tournament first');
    return json(await wrap(() => getSquad(env, ev.series_id, url.searchParams.get('refresh') === '1')));
  });

  r.add('POST', '/api/events/:id/autolink', async ({ env, ctx, user, params }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    if (!ev.series_id) fail(400, 'Link a tournament first');
    const squad = await wrap(() => getSquad(env, ev.series_id));
    const pool = await all(env, 'SELECT id, name, team_label FROM players WHERE event_id = ? AND ext_id IS NULL', ev.id);
    const taken = new Set((await all(env, 'SELECT ext_id FROM players WHERE event_id = ? AND ext_id IS NOT NULL', ev.id)).map((x) => String(x.ext_id)));
    const links = autoLink(pool, squad.filter((s) => !taken.has(String(s.extId))));
    if (links.length) await env.DB.batch(links.map((l) => env.DB.prepare('UPDATE players SET ext_id = ?, ext_name = ? WHERE id = ?').bind(l.ext_id, l.ext_name, l.player_id)));
    notify(env, ctx, ev.id, 'points');
    return json({ linked: links.length, unmatched: pool.length - links.length });
  });

  r.add('GET', '/api/events/:id/matches', async ({ env, params }) => {
    const rows = await all(env, `SELECT m.*, (SELECT COUNT(*) FROM perf p WHERE p.event_id = m.event_id AND p.match_id = m.id) AS players
      FROM matches m WHERE m.event_id = ? ORDER BY m.start_at`, params.id);
    const adj = await all(env, 'SELECT a.*, p.name AS player FROM adjustments a JOIN players p ON p.id = a.player_id WHERE a.event_id = ? ORDER BY a.id DESC', params.id);
    return json({ matches: rows, adjustments: adj });
  });

  r.add('POST', '/api/events/:id/sync', async ({ env, ctx, user, params }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    if (!ev.series_id) fail(400, 'Link a tournament first');
    const report = await syncAll(env, ctx, { eventId: ev.id, force: true });
    return json(report);
  });

  r.add('POST', '/api/events/:id/matches/:mid/resync', async ({ env, ctx, user, params }) => {
    requireAdmin(user);
    const m = await first(env, 'SELECT * FROM matches WHERE id = ? AND event_id = ?', params.mid, params.id);
    if (!m) fail(404, 'Match not found');
    const key = await needKey(env);
    await wrap(() => syncMatch(env, m.ext_id, [params.id], key));
    notify(env, ctx, params.id, 'points');
    return json({ ok: true });
  });
}
