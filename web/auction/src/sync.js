// Live score sync. Runs from the cron every 10 minutes, or when an admin taps "Sync now".
// Saves raw per-player stats only; points are worked out from them at read time.
import * as provider from './providers/cricketdata.js';
import { all, first, run, getMeta, setMeta, notify } from './db.js';

const DAY = 86400_000;
const today = () => new Date().toISOString().slice(0, 10);

export async function apiKey(env) {
  return env.CRICKETDATA_KEY || (await getMeta(env, 'cricketdata_key')) || null;
}

export async function hitsToday(env) {
  return Number((await getMeta(env, `hits:${today()}`)) || 0);
}

// Wraps a provider call with the daily budget check.
async function budgeted(env, fn) {
  const limit = Number(env.API_DAILY_LIMIT || 95);
  const used = await hitsToday(env);
  if (used >= limit) throw new Error(`Daily cricket API limit reached (${limit}). It resets at midnight UTC.`);
  await setMeta(env, `hits:${today()}`, used + 1);
  return fn();
}

export async function refreshSchedule(env, seriesId) {
  const key = await apiKey(env);
  if (!key) throw new Error('Add your CricketData API key in Settings first');
  const list = await budgeted(env, () => provider.seriesMatches(key, seriesId));
  const events = await all(env, 'SELECT id FROM events WHERE series_id = ?', seriesId);
  const stmts = [];
  for (const ev of events) for (const m of list) {
    stmts.push(env.DB.prepare(`INSERT INTO matches (event_id, ext_id, name, start_at, status, result) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(event_id, ext_id) DO UPDATE SET name = excluded.name, start_at = excluded.start_at,
        status = CASE WHEN matches.final = 1 THEN matches.status ELSE excluded.status END, result = excluded.result`)
      .bind(ev.id, m.extId, m.name, m.startAt, m.ended ? 'complete' : m.started ? 'live' : 'upcoming', m.status));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await setMeta(env, `sched:${seriesId}`, Date.now());
  return list.length;
}

export async function getSquad(env, seriesId, refresh = false) {
  const cached = await getMeta(env, `squad:${seriesId}`);
  if (cached && !refresh) return JSON.parse(cached);
  const key = await apiKey(env);
  if (!key) throw new Error('Add your CricketData API key in Settings first');
  const squad = await budgeted(env, () => provider.seriesSquads(key, seriesId));
  await setMeta(env, `squad:${seriesId}`, JSON.stringify(squad));
  return squad;
}

export async function syncMatch(env, extId, eventIds, key) {
  const card = await budgeted(env, () => provider.matchScorecard(key, extId));
  const t = Date.now();
  for (const eid of eventIds) {
    const m = await first(env, 'SELECT id FROM matches WHERE event_id = ? AND ext_id = ?', eid, extId);
    if (!m) continue;
    const stmts = [env.DB.prepare('DELETE FROM perf WHERE event_id = ? AND match_id = ?').bind(eid, m.id)];
    for (const p of card.players) {
      stmts.push(env.DB.prepare('INSERT INTO perf (event_id, match_id, ext_player_id, name, stats) VALUES (?, ?, ?, ?, ?)').bind(eid, m.id, p.extId, p.name, JSON.stringify(p.stats)));
    }
    stmts.push(env.DB.prepare('UPDATE matches SET status = ?, result = ?, last_sync = ?, final = ? WHERE id = ?')
      .bind(card.ended ? 'complete' : card.started ? 'live' : 'upcoming', card.status, t, card.ended ? 1 : 0, m.id));
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  }
  return card;
}

// The cron job. Only spends API calls when there is something to fetch.
export async function syncAll(env, ctx, { eventId = null, force = false } = {}) {
  const key = await apiKey(env);
  if (!key) return { skipped: 'No CricketData API key yet' };
  const events = eventId
    ? await all(env, "SELECT id, series_id FROM events WHERE id = ? AND series_id IS NOT NULL", eventId)
    : await all(env, "SELECT id, series_id FROM events WHERE status = 'live' AND series_id IS NOT NULL");
  const report = { schedules: 0, scorecards: 0, errors: [] };
  if (!events.length) return report;

  // 1) Fixture list: refresh every 6 hours (or on demand).
  for (const sid of new Set(events.map((e) => e.series_id))) {
    const last = Number((await getMeta(env, `sched:${sid}`)) || 0);
    if (force || Date.now() - last > 6 * 3600_000) {
      try { await refreshSchedule(env, sid); report.schedules += 1; } catch (e) { report.errors.push(e.message); }
    }
  }

  // 2) Scorecards for matches that have started and aren't final yet (last 4 days).
  const ids = events.map((e) => e.id);
  const rows = await all(env, `SELECT ext_id, event_id FROM matches WHERE final = 0 AND start_at <= ? AND start_at > ? AND event_id IN (${ids.map(() => '?').join(',')})`,
    Date.now(), Date.now() - 4 * DAY, ...ids);
  const byExt = new Map();
  for (const r of rows) { if (!byExt.has(r.ext_id)) byExt.set(r.ext_id, []); byExt.get(r.ext_id).push(r.event_id); }
  for (const [extId, eids] of byExt) {
    try { await syncMatch(env, extId, eids, key); report.scorecards += 1; } catch (e) { report.errors.push(e.message); break; }
  }
  if (report.scorecards || report.schedules) for (const id of ids) notify(env, ctx, id, 'points');
  return report;
}
