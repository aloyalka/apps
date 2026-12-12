// CricketData.org (api.cricapi.com) adapter.
// Everything provider-specific lives here. To switch provider (e.g. Sportmonks), write
// another file with the same four functions and the same return shapes.
//
//   searchSeries(key, q)   -> [{ id, name, startDate, endDate, matches }]
//   seriesMatches(key, id) -> [{ extId, name, startAt, started, ended, status }]
//   seriesSquads(key, id)  -> [{ extId, name, role, team }]
//   matchScorecard(key, id)-> { started, ended, status, players: [{ extId, name, stats }] }

const BASE = 'https://api.cricapi.com/v1';

async function call(key, path, params = {}) {
  const url = new URL(`${BASE}/${path}`);
  url.searchParams.set('apikey', key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Cricket API error ${res.status}`);
  const data = await res.json();
  if (data.status && data.status !== 'success') throw new Error(`Cricket API: ${data.reason || data.status}`);
  return data.data;
}

const gmt = (s) => {
  if (!s) return null;
  const t = Date.parse(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
  return Number.isFinite(t) ? t : null;
};

export async function searchSeries(key, q) {
  const data = await call(key, 'series', { offset: 0, search: q });
  return (data || []).map((s) => ({ id: s.id, name: s.name, startDate: s.startDate, endDate: s.endDate, matches: s.matches }));
}

export async function seriesMatches(key, id) {
  const data = await call(key, 'series_info', { id });
  return (data?.matchList || []).map((m) => ({
    extId: m.id,
    name: m.name,
    startAt: gmt(m.dateTimeGMT) ?? gmt(m.date),
    started: !!m.matchStarted,
    ended: !!m.matchEnded,
    status: m.status || '',
  }));
}

export async function seriesSquads(key, id) {
  const data = await call(key, 'series_squad', { id });
  const out = [];
  for (const t of data || []) for (const p of t.players || []) out.push({ extId: p.id, name: p.name, role: p.role || '', team: t.shortname || t.teamName || '' });
  return out;
}

const blank = () => ({ played: 1, runs: 0, balls: 0, fours: 0, sixes: 0, out: 0, ballsBowled: 0, runsConceded: 0, wickets: 0, lbwBowled: 0, maidens: 0, dots: 0, catches: 0, stumpings: 0, runOutDirect: 0, runOutIndirect: 0 });
const oversToBalls = (o) => { const [w, b] = String(o ?? 0).split('.'); return (Number(w) || 0) * 6 + (Number(b) || 0); };

// Turns a scorecard into per-player stats. Each innings has batting, bowling and catching lists.
export function parseScorecard(data) {
  const players = new Map();
  const get = (who) => {
    if (!who || !who.id) return null;
    if (!players.has(who.id)) players.set(who.id, { extId: who.id, name: who.name, stats: blank() });
    return players.get(who.id).stats;
  };
  for (const inn of data?.scorecard || []) {
    for (const b of inn.batting || []) {
      const s = get(b.batsman); if (!s) continue;
      s.runs += Number(b.r) || 0;
      s.balls += Number(b.b) || 0;
      s.fours += Number(b['4s']) || 0;
      s.sixes += Number(b['6s']) || 0;
      const how = String(b.dismissal || b['dismissal-text'] || '').toLowerCase();
      if (how && !/not out|retired hurt|^$/.test(how)) s.out = 1;
      // LBW / bowled bonus goes to the bowler
      if (/^(lbw|bowled)$/.test(String(b.dismissal || '').toLowerCase()) || /^(lbw|b )/.test(String(b['dismissal-text'] || '').toLowerCase())) {
        const bw = get(b.bowler); if (bw) bw.lbwBowled += 1;
      }
    }
    for (const w of inn.bowling || []) {
      const s = get(w.bowler); if (!s) continue;
      s.ballsBowled += oversToBalls(w.o);
      s.runsConceded += Number(w.r) || 0;
      s.wickets += Number(w.w) || 0;
      s.maidens += Number(w.m) || 0;
      s.dots += Number(w['0s'] ?? w.dots ?? 0) || 0;
    }
    for (const c of inn.catching || []) {
      const s = get(c.catcher); if (!s) continue;
      s.catches += (Number(c.catch) || 0) + (Number(c.cb) || 0);
      s.stumpings += Number(c.stumped) || 0;
      // CricketData doesn't say whether a run out was a direct hit; count it as direct.
      s.runOutDirect += Number(c.runout) || 0;
    }
  }
  return [...players.values()];
}

export async function matchScorecard(key, id) {
  const data = await call(key, 'match_scorecard', { id });
  return { started: !!data?.matchStarted, ended: !!data?.matchEnded, status: data?.status || '', players: parseScorecard(data) };
}
