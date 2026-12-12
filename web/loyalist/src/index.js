// Loyalist — backend (Cloudflare Worker).
//
// Every minute (cron) it:
//   1. refreshes the NBA schedule (twice a day) and standings,
//   2. sends "starting soon" alerts for teams and players people follow,
//   3. polls live games (and player box scores when someone needs them),
//   4. works out which moments happened and pushes alerts to each phone via Firebase.
//
// The Android app talks to /api/*. Admin pages live under /admin/* and need ?key=ADMIN_KEY.
//
// Secrets (Cloudflare dashboard → Worker → Settings → Variables and Secrets):
//   API_SPORTS_KEY       key from dashboard.api-football.com
//   FCM_SERVICE_ACCOUNT  the whole Firebase service-account JSON file
//   ADMIN_KEY            any password you choose
// Firebase app config (apiKey, appId, projectId, senderId) is kept in the D1 meta table.

const PLANS = {
  free: { poll: 300, hot: 120, pstats: 600 },
  pro: { poll: 60, hot: 60, pstats: 60 },
};
const API = (env) => env.API_BASE || 'https://v2.nba.api-sports.io';
const OAUTH = (env) => env.OAUTH_URL || 'https://oauth2.googleapis.com/token';
const FCM = (env) => env.FCM_BASE || 'https://fcm.googleapis.com';
const QUOTA_FLOOR = 3;
const MIN = 60_000;
const HOUR = 60 * MIN;

const CLOSE = { nailbiter: [3, 120], tight: [5, 180], competitive: [8, 300] };
const LEAGUE_CLUTCH = [5, 180];
const LEAGUE_BUZZER = [3, 30];

const plan = (env) => PLANS[env.PLAN] || PLANS.free;

// Most popular players, starred and listed first in the app. Order: the NBA's 2025-26
// top-selling jerseys (1-9, 12-15), then other top All-Star vote-getters and stars.
const POPULAR = ['Stephen Curry', 'Luka Doncic', 'Jalen Brunson', 'Victor Wembanyama', 'LeBron James', 'Anthony Edwards',
  'Jayson Tatum', 'Shai Gilgeous-Alexander', 'Cooper Flagg', 'Giannis Antetokounmpo', 'Nikola Jokic', 'Tyrese Maxey',
  'Devin Booker', 'Cade Cunningham', 'LaMelo Ball', 'Kevin Durant', 'Ja Morant', 'Jaylen Brown', 'Donovan Mitchell',
  'Kyrie Irving', 'Trae Young', 'Anthony Davis', 'Karl-Anthony Towns', 'Paolo Banchero', 'Jimmy Butler', 'Damian Lillard',
  'Alperen Sengun', 'Chet Holmgren', 'Zion Williamson', 'Klay Thompson'];
const normName = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const POP_RANK = new Map(POPULAR.map((n, i) => [normName(n), i + 1]));
const watch = (env, s) => (s && s.watch) || env.WATCH_INFO || 'NBA League Pass';
const utcDay = (ts) => new Date(ts).toISOString().slice(0, 10);
const season = (ts) => { const d = new Date(ts); return d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

// ───────────── meta helpers ─────────────
async function getMeta(env, k) {
  const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first();
  return r ? r.v : null;
}
async function setMeta(env, k, v) {
  await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run();
}

// ───────────── API-Sports ─────────────
let lastCallAt = 0;
// Time of the check before the one that spotted a moment (so the moment appeared in the feed between the two).
const PREV_CHECK = new Map();
async function api(env, path, now = Date.now(), retried = false) {
  const day = await getMeta(env, 'quota_day');
  const left = await getMeta(env, 'quota_left');
  if (day === utcDay(now) && left !== null && Number(left) <= QUOTA_FLOOR) throw new Error('daily API quota used up');
  // The free plan also allows only ~10 calls a minute: stay under it.
  const mk = 'minute_' + Math.floor(now / MIN);
  const used = Number((await getMeta(env, mk)) || 0);
  if (used >= (env.PLAN === 'pro' ? 250 : 8)) throw new Error('per-minute API limit reached, will retry next minute');
  await setMeta(env, mk, used + 1);
  // Paid plans also cap bursts at about 5 calls a second: space calls out a little.
  const wait = lastCallAt + 700 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();
  const res = await fetch(API(env) + path, { headers: { 'x-apisports-key': env.API_SPORTS_KEY } });
  const l = res.headers.get('x-ratelimit-requests-remaining');
  if (l !== null) { await setMeta(env, 'quota_left', l); await setMeta(env, 'quota_day', utcDay(now)); }
  const perMin = res.headers.get('x-ratelimit-limit');
  if (perMin !== null) await setMeta(env, 'rate_per_min', perMin);
  const ck = 'calls_' + utcDay(now);
  await setMeta(env, ck, Number((await getMeta(env, ck)) || 0) + 1);
  if (!res.ok) throw new Error(`API ${path}: HTTP ${res.status}`);
  let data = await res.json();
  if (data.errors && data.errors.rateLimit && !retried) {
    await new Promise((r) => setTimeout(r, 2500));
    return api(env, path, now, true);
  }
  const e = data.errors;
  if (e && (Array.isArray(e) ? e.length : Object.keys(e).length)) throw new Error(`API ${path}: ${JSON.stringify(e)}`);
  return data.response || [];
}

function normGame(g) {
  const t = g.teams || {}, sc = g.scores || {};
  const pts = (x) => (x && x.points != null ? Number(x.points) : null);
  return {
    id: g.id, league: g.league,
    start_ts: Date.parse(g.date && g.date.start),
    home_id: t.home && t.home.id, away_id: t.visitors && t.visitors.id,
    home_name: (t.home && (t.home.nickname || t.home.name)) || 'Home',
    away_name: (t.visitors && (t.visitors.nickname || t.visitors.name)) || 'Away',
    status: g.status ? Number(g.status.short) : 1,
    period: (g.periods && Number(g.periods.current)) || 0,
    clock: (g.status && g.status.clock) || null,
    home_pts: pts(sc.home), away_pts: pts(sc.visitors),
  };
}
const isNBA = (g) => !g.league || g.league === 'standard';

async function upsertGames(env, games, now) {
  if (!games.length) return;
  const st = env.DB.prepare(
    `INSERT INTO games (id, start_ts, home_id, away_id, home_name, away_name, status, period, clock, home_pts, away_pts, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET start_ts=excluded.start_ts, home_id=excluded.home_id, away_id=excluded.away_id,
       home_name=excluded.home_name, away_name=excluded.away_name, status=excluded.status, period=excluded.period,
       clock=excluded.clock, home_pts=excluded.home_pts, away_pts=excluded.away_pts, updated_at=excluded.updated_at,
       max_home_lead=MAX(games.max_home_lead, COALESCE(excluded.home_pts - excluded.away_pts, 0)),
       max_away_lead=MAX(games.max_away_lead, COALESCE(excluded.away_pts - excluded.home_pts, 0))`);
  await env.DB.batch(games.map((g) => st.bind(g.id, g.start_ts, g.home_id, g.away_id, g.home_name, g.away_name, g.status, g.period, g.clock, g.home_pts, g.away_pts, now)));
}

// ───────────── game maths ─────────────
function secsLeft(clock) {
  if (clock == null || clock === '') return null;
  const s = String(clock).trim();
  if (s.includes(':')) { const [m, x] = s.split(':'); const v = Number(m) * 60 + Number(x); return Number.isFinite(v) ? v : null; }
  const v = Number(s); return Number.isFinite(v) ? v : null;
}
const diff = (g) => (g.home_pts == null || g.away_pts == null ? null : Math.abs(g.home_pts - g.away_pts));
const plabel = (p) => (p <= 4 ? `Q${p}` : p === 5 ? 'OT' : `${p - 4}OT`);
const score = (g) => `${g.away_name} ${g.away_pts ?? 0}–${g.home_pts ?? 0} ${g.home_name}`;
function within(g, [pts, secs]) {
  if (g.status !== 2 || g.period < 4) return false;
  const s = secsLeft(g.clock), d = diff(g);
  if (s == null || d == null) return false;
  return s <= secs && d <= pts && (s > 0 || d === 0);
}
const realMins = (g) => Math.max(1, Math.round(((secsLeft(g.clock) || 0) / 60) * 4));

// ───────────── Firebase Cloud Messaging ─────────────
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = (s) => b64url(new TextEncoder().encode(s));

async function fcmAccess(env, now) {
  const cached = await getMeta(env, 'fcm_access');
  if (cached) { const c = JSON.parse(cached); if (c.exp > now + MIN) return c; }
  const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT);
  const iat = Math.floor(now / 1000);
  const unsigned = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64urlStr(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const res = await fetch(OAUTH(env), {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + unsigned + '.' + b64url(sig),
  });
  const t = await res.json();
  if (!t.access_token) throw new Error('FCM auth failed: ' + JSON.stringify(t));
  const c = { token: t.access_token, exp: now + (t.expires_in || 3600) * 1000, project: sa.project_id };
  await setMeta(env, 'fcm_access', JSON.stringify(c));
  return c;
}

async function push(env, dev, title, body, kind, now = Date.now(), extra = {}) {
  if (!dev.token) return { ok: false, error: 'no token' };
  const a = await fcmAccess(env, now);
  const res = await fetch(`${FCM(env)}/v1/projects/${a.project}/messages:send`, {
    method: 'POST', headers: { authorization: 'Bearer ' + a.token, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { token: dev.token, data: { title, body, kind: kind || '', key: extra.key || '', sent: String(now) }, android: { priority: 'HIGH', ttl: '900s' } } }),
  });
  if (res.ok) return { ok: true };
  const err = await res.text();
  if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT.*token/i.test(err)) {
    await env.DB.prepare('UPDATE devices SET token = NULL WHERE id = ?').bind(dev.id).run();
  }
  return { ok: false, error: `${res.status} ${err.slice(0, 200)}` };
}

// ───────────── quiet hours ─────────────
function localMinutes(tz, now) {
  try {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
    return Number(p.find((x) => x.type === 'hour').value) * 60 + Number(p.find((x) => x.type === 'minute').value);
  } catch { return null; }
}
const hm = (s) => { const [h, m] = String(s || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
function isQuiet(dev, now) {
  const q = dev.s.quiet;
  if (!q || !q.on) return false;
  const a = hm(q.start), b = hm(q.end), t = localMinutes(dev.tz, now);
  if (a == null || b == null || t == null || a === b) return false;
  return a < b ? t >= a && t < b : t >= a || t < b;
}

// One alert per (device, game, kind). Holds it for the morning digest during quiet hours
// unless its category is allowed to wake the user.
async function deliver(env, dev, gameId, kind, category, title, body, now, report) {
  const r = await env.DB.prepare('INSERT OR IGNORE INTO sent (device, game_id, kind) VALUES (?, ?, ?)').bind(dev.id, gameId, kind).run();
  if (!r.meta || !r.meta.changes) return;
  const q = dev.s.quiet || {};
  if (isQuiet(dev, now) && !(q.allow || []).includes(category)) {
    await env.DB.prepare('INSERT INTO held (device, title, body, created_at) VALUES (?, ?, ?, ?)').bind(dev.id, title, body, now).run();
    await env.DB.prepare('UPDATE sent SET at = ?, title = ?, result = ? WHERE device = ? AND game_id = ? AND kind = ?').bind(now, title, 'held for quiet hours', dev.id, gameId, kind).run();
    report.held = (report.held || 0) + 1;
    return;
  }
  let res;
  const t0 = Date.now();
  try { res = await push(env, dev, title, body, category, now, { key: `${gameId}|${kind}` }); } catch (e) { res = { ok: false, error: String(e.message || e) }; }
  const pushMs = Date.now() - t0;
  report.sent = (report.sent || 0) + (res.ok ? 1 : 0);
  if (res.ok) {
    await env.DB.prepare('UPDATE sent SET at = ?, title = ?, result = ?, prev_check = ?, push_ms = ? WHERE device = ? AND game_id = ? AND kind = ?').bind(now, title, 'delivered to Firebase', PREV_CHECK.get(gameId) || null, pushMs, dev.id, gameId, kind).run();
  } else {
    report.pushErrors = (report.pushErrors || []).concat(res.error).slice(-3);
    await setMeta(env, 'last_push_error', JSON.stringify({ at: new Date(now).toISOString(), title, error: res.error }));
    // Forget it so the next minute tries again (the moment may still be on).
    await env.DB.prepare('DELETE FROM sent WHERE device = ? AND game_id = ? AND kind = ?').bind(dev.id, gameId, kind).run();
  }
}

async function flushHeld(env, devs, now, report) {
  for (const dev of devs) {
    if (isQuiet(dev, now)) continue;
    const { results } = await env.DB.prepare('SELECT id, title FROM held WHERE device = ? ORDER BY id').bind(dev.id).all();
    if (!results.length) continue;
    const lines = results.slice(-6).map((h) => '• ' + h.title).join('\n');
    await push(env, dev, `While you slept: ${results.length} moment${results.length > 1 ? 's' : ''}`, lines, 'digest', now);
    await env.DB.prepare('DELETE FROM held WHERE device = ? AND id <= ?').bind(dev.id, results[results.length - 1].id).run();
    report.digests = (report.digests || 0) + 1;
  }
}

// ───────────── devices ─────────────
async function loadDevices(env) {
  const { results } = await env.DB.prepare('SELECT id, token, tz, settings FROM devices').all();
  return results.map((d) => { let s = {}; try { s = JSON.parse(d.settings || '{}'); } catch {} return { ...d, s }; });
}
const follows = (dev, type) => (dev.s.follows || []).filter((f) => f.type === type && (!f.sport || f.sport === 'nba'));
const on = (f, k) => !!(f && f.m && f.m[k]);
const league = (dev) => (dev.s.league && dev.s.league.on ? dev.s.league : null);

// ───────────── scheduled work ─────────────
async function refreshSchedule(env, now) {
  let n = 0;
  for (const d of [utcDay(now), utcDay(now + 24 * HOUR)]) {
    const games = (await api(env, `/games?date=${d}`, now)).filter(isNBA).map(normGame);
    await upsertGames(env, games, now); n += games.length;
  }
  await env.DB.prepare('DELETE FROM games WHERE start_ts < ?').bind(now - 3 * 24 * HOUR).run();
  await env.DB.prepare('DELETE FROM sent WHERE game_id NOT IN (SELECT id FROM games)').run();
  await env.DB.prepare('DELETE FROM pstats WHERE game_id NOT IN (SELECT id FROM games)').run();
  await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'pst_%'").run();
  await env.DB.prepare('DELETE FROM fresh WHERE at < ?').bind(now - 7 * 24 * HOUR).run();
  await setMeta(env, 'schedule_at', now);
  return n;
}

async function refreshStandings(env, now) {
  const rows = await api(env, `/standings?league=standard&season=${season(now)}`, now);
  const ranked = rows
    .map((r) => ({ id: r.team && r.team.id, pct: Number((r.win && r.win.percentage) || 0) }))
    .filter((r) => r.id).sort((a, b) => b.pct - a.pct);
  if (ranked.length) {
    const st = env.DB.prepare('INSERT INTO standings (team_id, rank) VALUES (?, ?) ON CONFLICT(team_id) DO UPDATE SET rank = excluded.rank');
    await env.DB.batch(ranked.map((r, i) => st.bind(r.id, i + 1)));
  }
  await setMeta(env, 'standings_at', now);
  return ranked.length;
}

async function refreshTeams(env, now) {
  const teams = (await api(env, '/teams?league=standard', now)).filter((t) => t.nbaFranchise && !t.allStar);
  const st = env.DB.prepare('INSERT INTO teams (id, name, nickname, code, city) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, nickname=excluded.nickname, code=excluded.code, city=excluded.city');
  if (teams.length) await env.DB.batch(teams.map((t) => st.bind(t.id, t.name, t.nickname, t.code, t.city)));
  return teams.length;
}

// Loads one team's roster per minute (the free plan allows ~10 calls a minute),
// and starts over once a week so trades are picked up.
async function rosterStep(env, now) {
  const { results: teams } = await env.DB.prepare('SELECT id FROM teams ORDER BY id').all();
  if (!teams.length) return undefined;
  let idx = Number((await getMeta(env, 'roster_idx')) || 0);
  if (idx >= teams.length) {
    if (now - Number((await getMeta(env, 'rosters_at')) || 0) < 7 * 24 * HOUR) return undefined;
    idx = 0;
  }
  if (now - Number((await getMeta(env, 'roster_paused_at')) || 0) < 24 * HOUR) return undefined;
  const st = env.DB.prepare('INSERT INTO players (id, name, team_id, pos) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, team_id=excluded.team_id, pos=excluded.pos');
  const perTick = env.PLAN === 'pro' ? 6 : 1;
  let loaded = 0;
  for (let n = 0; n < perTick && idx < teams.length; n++) {
    const t = teams[idx];
    let ps;
    try {
      ps = (await api(env, `/players?team=${t.id}&season=${season(now)}`, now))
        .filter((p) => !p.leagues || !p.leagues.standard || p.leagues.standard.active !== false);
    } catch (e) {
      // Free plans can't see the current season: try again tomorrow instead of every minute.
      if (/access to this season/i.test(String(e.message))) await setMeta(env, 'roster_paused_at', now);
      throw e;
    }
    if (ps.length) await env.DB.batch(ps.map((p) => st.bind(p.id, `${p.firstname || ''} ${p.lastname || ''}`.trim(), t.id, (p.leagues && p.leagues.standard && p.leagues.standard.pos) || null)));
    idx++;
    loaded += ps.length;
    await setMeta(env, 'roster_idx', idx);
    // Gentle pace, so live score checks always have room under the per-minute limit.
    if (n < perTick - 1 && idx < teams.length) await new Promise((r) => setTimeout(r, 8000));
  }
  if (idx >= teams.length) await setMeta(env, 'rosters_at', now);
  return `teams ${idx}/${teams.length}, +${loaded} players`;
}

async function pregame(env, devs, now, report) {
  const { results: games } = await env.DB.prepare('SELECT * FROM games WHERE status = 1 AND start_ts > ? AND start_ts <= ?').bind(now, now + 60 * MIN).all();
  for (const g of games) {
    const mins = Math.max(1, Math.round((g.start_ts - now) / MIN));
    for (const dev of devs) {
      const why = [];
      let remind = 0;
      const mins_ = (f) => (f.remind === undefined ? 15 : Number(f.remind) || 0);
      for (const f of follows(dev, 'team')) if ((f.id === g.home_id || f.id === g.away_id) && mins_(f) > 0) { why.push(f.short || f.name); remind = Math.max(remind, mins_(f)); }
      for (const f of follows(dev, 'player')) if ((f.team === g.home_id || f.team === g.away_id) && mins_(f) > 0) { why.push(f.name); remind = Math.max(remind, mins_(f)); }
      if (!why.length || g.start_ts - now > remind * MIN) continue;
      await deliver(env, dev, g.id, 'remind', 'tip', `${g.away_name} @ ${g.home_name} in ${mins} min`, `You follow ${why.join(', ')}. Watch on ${watch(env, dev.s)}.`, now, report);
    }
  }
}

async function fetchPstats(env, g, now) {
  const rows = await api(env, `/players/statistics?game=${g.id}`, now);
  const st = env.DB.prepare('INSERT INTO pstats (game_id, player_id, team_id, points, tpm, reb, ast, min, name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(game_id, player_id) DO UPDATE SET points=excluded.points, tpm=excluded.tpm, reb=excluded.reb, ast=excluded.ast, min=excluded.min, team_id=excluded.team_id, name=excluded.name');
  const items = rows.filter((r) => r.player && r.player.id).map((r) => ({
    pid: r.player.id, tid: r.team && r.team.id, pts: Number(r.points || 0), tpm: Number(r.tpm || 0),
    reb: Number(r.totReb || 0), ast: Number(r.assists || 0), min: r.min || null,
    name: `${r.player.firstname || ''} ${r.player.lastname || ''}`.trim(),
  }));
  if (items.length) await env.DB.batch(items.map((p) => st.bind(g.id, p.pid, p.tid, p.pts, p.tpm, p.reb, p.ast, p.min, p.name)));
  return items;
}

async function gameMoments(env, g, prev, devs, ranks, now, report) {
  const d = diff(g);
  const W = (dev) => watch(env, dev.s);
  for (const dev of devs) {
    const L = league(dev);
    const teamF = follows(dev, 'team').filter((f) => f.id === g.home_id || f.id === g.away_id);

    // Tip-off: the game has started (team or player follow)
    if (g.status === 2 && g.period <= 1 && (!prev || prev.status !== 2)) {
      const why = teamF.filter((f) => on(f, 'tip')).map((f) => f.short || f.name)
        .concat(follows(dev, 'player').filter((f) => (f.team === g.home_id || f.team === g.away_id) && on(f, 'tip')).map((f) => f.name));
      if (why.length) await deliver(env, dev, g.id, 'start', 'tip', `Tip-off: ${g.away_name} @ ${g.home_name}`, `Under way now. You follow ${why.join(', ')}. Watch on ${W(dev)}.`, now, report);
    }
    // Crunch time: last 2 minutes of the 4th (and of each overtime), any score — teams only
    if (g.status === 2 && g.period >= 4 && teamF.some((f) => on(f, 'crunch'))) {
      const sl = secsLeft(g.clock);
      if (sl != null && sl > 0 && sl <= 120) {
        await deliver(env, dev, g.id, 'crunch-p' + g.period, 'crunch', `Crunch time: ${score(g)}`,
          `${plabel(g.period)} ${g.clock} left, about ${realMins(g)} real minutes. Watch on ${W(dev)}.`, now, report);
      }
    }
    // Close finish: team preset, or league "clutch time"
    let closeHit = teamF.some((f) => on(f, 'close') && within(g, CLOSE[f.close] || CLOSE.tight));
    if (!closeHit && L && on(L, 'clutch') && within(g, LEAGUE_CLUTCH)) closeHit = true;
    if (closeHit) {
      await deliver(env, dev, g.id, 'close-p' + g.period, 'close', `Tight finish: ${score(g)}`,
        `${plabel(g.period)} ${g.clock} left, about ${realMins(g)} real minutes. Watch on ${W(dev)}.`, now, report);
    }
    // Buzzer-beater territory (league)
    if (L && on(L, 'buzzer') && within(g, LEAGUE_BUZZER)) {
      await deliver(env, dev, g.id, 'buzzer-p' + g.period, 'buzzer', `Buzzer-beater territory: ${score(g)}`,
        `${g.clock} left in ${plabel(g.period)}. Tune in now.`, now, report);
    }
    // Overtime
    if (g.status === 2 && g.period >= 5 && (teamF.some((f) => on(f, 'ot')) || (L && on(L, 'ot')))) {
      await deliver(env, dev, g.id, 'ot-p' + g.period, 'ot', g.period === 5 ? `Overtime! ${g.away_name} v ${g.home_name}` : `${plabel(g.period)}! ${g.away_name} v ${g.home_name}`,
        `${score(g)}. Watch on ${W(dev)}.`, now, report);
    }
    // Comebacks
    if (g.status === 2 && g.period >= 3 && d != null) {
      for (const f of teamF) {
        if (!on(f, 'comeback')) continue;
        const wasDown = f.id === g.home_id ? g.max_away_lead : g.max_home_lead;
        const behind = f.id === g.home_id ? g.away_pts - g.home_pts : g.home_pts - g.away_pts;
        if (wasDown >= 15 && behind <= 5) {
          await deliver(env, dev, g.id, 'cb-' + f.id, 'comeback', `${f.short || f.name} are back in it`,
            `Were down ${wasDown}, now ${score(g)}, ${plabel(g.period)} ${g.clock || ''}.`, now, report);
        }
      }
      if (L && on(L, 'comeback') && Math.max(g.max_home_lead, g.max_away_lead) >= 20 && d <= 2) {
        await deliver(env, dev, g.id, 'cb', 'comeback', `Comeback: a ${Math.max(g.max_home_lead, g.max_away_lead)}-point lead is gone`,
          `${score(g)}, ${plabel(g.period)} ${g.clock || ''}.`, now, report);
      }
    }
    // Upset alert: a bottom-5 team leads a top-5 team in the 4th
    if (L && on(L, 'upset') && g.status === 2 && g.period >= 4 && d) {
      const hr = ranks.get(g.home_id), ar = ranks.get(g.away_id);
      const homeLeads = g.home_pts > g.away_pts;
      const [ld, lr, tr] = homeLeads ? [g.home_name, hr, ar] : [g.away_name, ar, hr];
      if (lr >= 26 && tr && tr <= 5) {
        await deliver(env, dev, g.id, 'upset', 'upset', `Upset alert: ${ld} lead late`, `${score(g)}, ${plabel(g.period)} ${g.clock || ''}.`, now, report);
      }
    }
    // Final score (die-hard team setting)
    if (g.status === 3 && prev && prev.status === 2) {
      for (const f of teamF) if (on(f, 'final')) await deliver(env, dev, g.id, 'final', 'final', `Final: ${score(g)}`, 'Game over.', now, report);
    }
  }
}

async function playerMoments(env, g, stats, periodEnded, devs, now, report) {
  const byId = new Map(stats.map((p) => [p.pid, p]));
  const line = (p) => `${p.pts} pts, ${p.reb} reb, ${p.ast} ast`;
  for (const dev of devs) {
    for (const f of follows(dev, 'player')) {
      const p = byId.get(f.id);
      if (!p) continue;
      const ctx = `${plabel(g.period)} ${g.clock || ''}, ${score(g)}.`;
      const steps = [
        ['hist', p.pts >= 50, `Historic night: ${f.name} has ${p.pts}`],
        ['scorch', p.pts >= 40, `${f.name} is on a scorcher: ${p.pts} pts`],
        ['burn', p.pts >= 30, `${f.name} is on a burner: ${p.pts} pts`],
        ['heat', p.pts >= 20 && g.period <= 2, `${f.name} is heating up: ${p.pts} in the first half`],
      ];
      const hit = steps.find(([k, ok]) => ok && on(f, k));
      if (hit && g.status === 2) await deliver(env, dev, g.id, `p${f.id}-${hit[0]}`, 'milestone', hit[2], `${ctx} Watch on ${watch(env, dev.s)}.`, now, report);
      if (on(f, 'splash') && p.tpm >= 6 && g.status === 2) await deliver(env, dev, g.id, `p${f.id}-splash`, 'milestone', `Splash zone: ${f.name} has ${p.tpm} threes`, ctx, now, report);
      if (on(f, 'checkin') && periodEnded) await deliver(env, dev, g.id, `p${f.id}-q${periodEnded}`, 'checkin', `${f.name} after ${plabel(periodEnded)}: ${line(p)}`, score(g), now, report);
    }
    const L = league(dev);
    if (L && on(L, 'historic') && g.status === 2) {
      const best = stats.reduce((a, b) => (b.pts > (a ? a.pts : -1) ? b : a), null);
      if (best && best.pts >= 50) await deliver(env, dev, g.id, `hist-${best.pid}`, 'historic', `Historic night: ${best.name} has ${best.pts}`, `${score(g)}, ${plabel(g.period)} ${g.clock || ''}.`, now, report);
    }
  }
}

// Is this game in its last 5 minutes (4th quarter) or in overtime? Then everything speeds up.
function lateGame(g) {
  if (g.status !== 2) return false;
  if (g.period >= 5) return true;
  const s = secsLeft(g.clock);
  return g.period === 4 && s != null && s <= 300;
}

// Is a starred (popular) player that someone follows close to his next alert?
function starNearMilestone(g, devs, statsByPlayer) {
  for (const dev of devs) {
    for (const f of follows(dev, 'player')) {
      if (f.team !== g.home_id && f.team !== g.away_id) continue;
      if (!POP_RANK.get(normName(f.name))) continue;
      const p = statsByPlayer.get(f.id);
      if (!p) continue;
      const steps = [['heat', 20, g.period <= 2], ['burn', 30, true], ['scorch', 40, true], ['hist', 50, true]];
      const next = steps.filter(([k, t, ok]) => ok && on(f, k) && p.points < t).map(([, t]) => t)[0];
      if (next !== undefined && next - p.points <= 4) return true;
      if (on(f, 'splash') && p.tpm >= 4 && p.tpm < 6) return true;
    }
  }
  return false;
}

// Logs how often the feed actually changes, to tune check speeds.
async function logFresh(env, kind, gameId, now, changed) {
  await env.DB.prepare('INSERT INTO fresh (kind, game_id, at, changed) VALUES (?, ?, ?, ?)').bind(kind, gameId, now, changed ? 1 : 0).run();
}

// One check of live games. Returns true when any game is late (so the caller checks again in 15 s).
async function livePoll(env, devs, now, report, force = false) {
  const { results: active } = await env.DB.prepare('SELECT * FROM games WHERE status IN (1, 2, 5) AND start_ts <= ? AND start_ts >= ?').bind(now + MIN, now - 5 * HOUR).all();
  if (!active.length) { report.live = 'no games on'; return false; }
  const P = plan(env);
  const last = Number((await getMeta(env, 'live_at')) || 0);
  if (!force && now - last < P.poll * 1000 - 5000) { report.live = 'waiting'; return false; }
  await setMeta(env, 'live_at', now);

  const prevById = new Map(active.map((g) => [g.id, g]));
  const live = (await api(env, '/games?live=all', now)).filter(isNBA).map(normGame);
  await upsertGames(env, live, now);
  const liveIds = new Set(live.map((g) => g.id));
  for (const g of live) {
    const pv = prevById.get(g.id);
    if (pv && pv.status === 2) await logFresh(env, 'score', g.id, now, pv.home_pts !== g.home_pts || pv.away_pts !== g.away_pts || pv.clock !== g.clock);
  }

  // Games that dropped off the live list have finished: fetch their final score once.
  for (const g of active) {
    if (g.status === 2 && !liveIds.has(g.id) && g.start_ts < now - 90 * MIN) {
      try { const f = (await api(env, `/games?id=${g.id}`, now)).map(normGame); if (f.length) { f[0].status = 3; await upsertGames(env, f, now); } }
      catch { await env.DB.prepare('UPDATE games SET status = 3 WHERE id = ?').bind(g.id).run(); }
      liveIds.add(g.id);
    }
  }
  const { results: rk } = await env.DB.prepare('SELECT team_id, rank FROM standings').all();
  const ranks = new Map(rk.map((r) => [r.team_id, r.rank]));

  // Which games need player box scores?
  const wantTeams = new Set();
  let wantAll = false;
  for (const dev of devs) {
    for (const f of follows(dev, 'player')) if (Object.values(f.m || {}).some(Boolean)) wantTeams.add(f.team);
    const L = league(dev);
    if (L && on(L, 'historic') && env.PLAN === 'pro') wantAll = true;
  }

  let anyLate = false;
  const summary = [];
  for (const id of liveIds) {
    const g = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(id).first();
    if (!g) continue;
    if (lateGame(g)) anyLate = true;
    PREV_CHECK.set(id, last || null);
    await gameMoments(env, g, prevById.get(id), devs, ranks, now, report);
    const periodEnded = g.period > (g.seen_period || 0) && g.seen_period > 0 ? g.seen_period : 0;
    if (g.period !== g.seen_period) await env.DB.prepare('UPDATE games SET seen_period = ? WHERE id = ?').bind(g.period, id).run();

    if (!(wantAll || wantTeams.has(g.home_id) || wantTeams.has(g.away_id))) continue;
    // Player box scores: every 2 minutes, every 15 s when a followed star is close to an alert,
    // and right away when a quarter ends (for check-ins).
    const { results: cur } = await env.DB.prepare('SELECT player_id, points, tpm FROM pstats WHERE game_id = ?').bind(id).all();
    const byPlayer = new Map(cur.map((r) => [r.player_id, r]));
    const fast = env.PLAN === 'pro' && starNearMilestone(g, devs, byPlayer);
    const every = fast ? 15 : env.PLAN === 'pro' ? 120 : P.pstats;
    const lastG = Number((await getMeta(env, 'pst_' + id)) || 0);
    if (!periodEnded && g.status === 2 && now - lastG < every * 1000 - 3000) continue;
    await setMeta(env, 'pst_' + id, now);
    try {
      const stats = await fetchPstats(env, g, now);
      const sumBefore = cur.reduce((a, r) => a + r.points + r.tpm, 0);
      const sumAfter = stats.reduce((a, r) => a + r.pts + r.tpm, 0);
      if (cur.length) await logFresh(env, fast ? 'pstats-fast' : 'pstats', id, now, sumBefore !== sumAfter);
      PREV_CHECK.set(id, lastG || null);
      await playerMoments(env, g, stats, periodEnded, devs, now, report);
      summary.push(`${g.away_name}@${g.home_name}${fast ? ' (fast)' : ''}`);
    } catch (e) { report.pstatsError = String(e.message || e); }
  }
  report.live = { games: live.length, late: anyLate, boxScores: summary };
  return anyLate;
}

async function tick(env, now = Date.now()) {
  const report = {};
  await env.DB.prepare("DELETE FROM meta WHERE k LIKE 'minute_%' AND k != ?").bind('minute_' + Math.floor(now / MIN)).run();
  const devs = await loadDevices(env);
  const step = async (name, fn) => { try { const r = await fn(); if (r !== undefined) report[name] = r; } catch (e) { report[name + 'Error'] = String(e.message || e); } };
  if (now - Number((await getMeta(env, 'schedule_at')) || 0) > 12 * HOUR) await step('schedule', () => refreshSchedule(env, now));
  if (now - Number((await getMeta(env, 'standings_at')) || 0) > 24 * HOUR) {
    await setMeta(env, 'standings_at', now); // once a day, even if it fails
    await step('standings', () => refreshStandings(env, now));
  }
  await step('pregame', () => pregame(env, devs, now, report));
  // Normally one check a minute; in the last 5 minutes of any game (or overtime), every 15 seconds.
  let late = false;
  await step('livePoll', async () => { late = await livePoll(env, devs, now, report); });
  for (let i = 1; i < 4 && late && env.PLAN === 'pro'; i++) {
    const wait = now + i * 15000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (Date.now() - now > 50000) break;
    await step('livePoll' + i, async () => { late = await livePoll(env, devs, Date.now(), report, true); });
  }
  await step('digest', () => flushHeld(env, devs, now, report));
  if (!late) await step('rosters', () => rosterStep(env, now)); // never while a game is in its last minutes
  if (Object.keys(report).some((k) => k.endsWith('Error'))) await setMeta(env, 'last_error', JSON.stringify({ at: new Date(now).toISOString(), ...report }));
  return report;
}

// ───────────── HTTP ─────────────
const ID_RE = /^[A-Za-z0-9-]{16,64}$/;

async function apiRoutes(req, env, url) {
  const now = Date.now();
  if (url.pathname === '/api/config') {
    return json({ firebase: JSON.parse((await getMeta(env, 'firebase_client')) || 'null'), plan: env.PLAN || 'free', watch: env.WATCH_INFO || 'NBA League Pass' });
  }
  if (url.pathname === '/api/catalog') {
    const { results: teams } = await env.DB.prepare('SELECT id, name, nickname, code FROM teams ORDER BY name').all();
    const { results: players } = await env.DB.prepare('SELECT p.id, p.name, p.team_id AS team, t.nickname AS teamName FROM players p LEFT JOIN teams t ON t.id = p.team_id ORDER BY p.name').all();
    for (const p of players) p.pop = POP_RANK.get(normName(p.name)) || 0;
    players.sort((a, b) => (a.pop || 999) - (b.pop || 999) || a.name.localeCompare(b.name));
    return json({ teams, players });
  }
  if (url.pathname === '/api/games') {
    const { results } = await env.DB.prepare('SELECT id, start_ts, home_id, away_id, home_name, away_name, status, period, clock, home_pts, away_pts FROM games WHERE start_ts >= ? AND start_ts <= ? ORDER BY start_ts').bind(now - 6 * HOUR, now + 36 * HOUR).all();
    return json({ games: results });
  }
  if (url.pathname === '/api/device' && req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || !ID_RE.test(b.id || '')) return json({ error: 'bad id' }, 400);
    const settings = JSON.stringify(b.settings || {});
    if (settings.length > 30000) return json({ error: 'too big' }, 413);
    await env.DB.prepare(`INSERT INTO devices (id, token, tz, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET token = COALESCE(excluded.token, devices.token), tz = excluded.tz, settings = excluded.settings, updated_at = excluded.updated_at`)
      .bind(b.id, b.token || null, String(b.tz || 'Asia/Kolkata').slice(0, 64), settings, now, now).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/ack' && req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || !ID_RE.test(b.id || '') || !b.key) return json({ error: 'bad request' }, 400);
    const [gid, ...rest] = String(b.key).split('|');
    await env.DB.prepare('UPDATE sent SET received = ? WHERE device = ? AND game_id = ? AND kind = ? AND received IS NULL')
      .bind(Number(b.received) || now, b.id, Number(gid), rest.join('|')).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/test' && req.method === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || !ID_RE.test(b.id || '')) return json({ error: 'bad id' }, 400);
    const d = await env.DB.prepare('SELECT id, token FROM devices WHERE id = ?').bind(b.id).first();
    if (!d) return json({ error: 'device not registered yet' }, 404);
    try { return json(await push(env, d, 'Loyalist is ready', 'This is what an alert looks like. Game on!', 'test', now)); }
    catch (e) { return json({ ok: false, error: String(e.message || e) }, 500); }
  }
  return json({ error: 'not found' }, 404);
}

async function adminRoutes(req, env, url) {
  const want = String(env.ADMIN_KEY || '').trim();
  const got = String(url.searchParams.get('key') || '').trim();
  if (!want || got !== want) {
    // Names only, never values: helps spot a secret that isn't reaching the Worker.
    return json({ error: 'wrong or missing ?key=', admin_key_found: !!want, key_in_link: !!got,
      lengths_match: !!want && want.length === got.length, api_key_found: !!env.API_SPORTS_KEY, firebase_key_found: !!env.FCM_SERVICE_ACCOUNT }, 403);
  }
  const now = Date.now();
  if (url.pathname === '/admin/setup') {
    const out = {};
    try { await env.DB.prepare('ALTER TABLE pstats ADD COLUMN name TEXT').run(); } catch {}
    out.teams = await refreshTeams(env, now);
    await setMeta(env, 'roster_idx', 0);
    out.players = 'loading one team a minute in the background (about 30 minutes)';
    out.schedule = await refreshSchedule(env, now);
    out.standings = await refreshStandings(env, now);
    return json(out);
  }
  if (url.pathname === '/admin/run') return json(await tick(env, now));
  if (url.pathname === '/admin/fresh') {
    const { results } = await env.DB.prepare(
      `SELECT kind, COUNT(*) AS checks, SUM(changed) AS changed, ROUND(100.0 * SUM(changed) / COUNT(*)) AS pct_changed FROM fresh GROUP BY kind`).all();
    return json({ note: 'checks = times we asked; changed = times the data was different from the previous check', results });
  }
  if (url.pathname === '/admin/alerts') {
    const { results } = await env.DB.prepare(
      `SELECT s.kind, s.title, s.result, s.at, s.prev_check, s.push_ms, s.received, g.away_name || ' @ ' || g.home_name AS game FROM sent s LEFT JOIN games g ON g.id = s.game_id ORDER BY COALESCE(s.at, 0) DESC LIMIT 60`).all();
    const ist = (t) => (t ? new Date(t + 330 * MIN).toISOString().slice(11, 19) + ' IST' : null);
    return json({
      how_to_read: 'appeared_in_feed_between = the moment showed up in the API data somewhere in this window; sent_to_firebase = when we sent it; phone_received = when your phone got it',
      last_push_error: JSON.parse((await getMeta(env, 'last_push_error')) || 'null'),
      alerts: results.map((r) => ({
        game: r.game, alert: r.title, kind: r.kind, result: r.result,
        appeared_in_feed_between: r.prev_check && r.at ? `${ist(r.prev_check)} – ${ist(r.at)}` : null,
        sent_to_firebase: ist(r.at), firebase_reply_ms: r.push_ms,
        phone_received: ist(r.received),
        phone_seconds_after_send: r.received && r.at ? Math.round((r.received - r.at) / 1000) : null,
      })),
    });
  }
  if (url.pathname === '/admin/rosters') {
    // Start loading rosters again now (e.g. right after upgrading the API plan).
    await setMeta(env, 'roster_paused_at', 0);
    await setMeta(env, 'roster_idx', 0);
    await setMeta(env, 'standings_at', 0);
    return json({ ok: true, note: 'Rosters reload in the background over the next few minutes.' });
  }
  if (url.pathname === '/admin/player') {
    // Add players by name, e.g. /admin/player?key=…&search=wembanyama&team=SAS
    const q = (url.searchParams.get('search') || '').trim();
    if (q.length < 3) return json({ error: 'search needs 3+ letters' }, 400);
    const code = (url.searchParams.get('team') || '').toUpperCase();
    const team = code ? await env.DB.prepare('SELECT id FROM teams WHERE code = ? OR UPPER(nickname) = ?').bind(code, code).first() : null;
    const found = await api(env, `/players?search=${encodeURIComponent(q)}`, now);
    const st = env.DB.prepare('INSERT INTO players (id, name, team_id, pos) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, team_id=COALESCE(excluded.team_id, players.team_id)');
    const rows = found.map((p) => ({ id: p.id, name: `${p.firstname || ''} ${p.lastname || ''}`.trim(), pos: (p.leagues && p.leagues.standard && p.leagues.standard.pos) || null }));
    if (rows.length) await env.DB.batch(rows.map((r) => st.bind(r.id, r.name, team ? team.id : null, r.pos)));
    return json({ added: rows, team: team ? team.id : 'not set (add &team=SAS)' });
  }
  if (url.pathname === '/admin/status') {
    const counts = {};
    for (const t of ['devices', 'teams', 'players', 'games', 'sent', 'held']) counts[t] = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n;
    let account = null;
    try { account = (await (await fetch(API(env) + '/status', { headers: { 'x-apisports-key': env.API_SPORTS_KEY } })).json()).response; } catch (e) { account = String(e); }
    return json({
      plan: env.PLAN || 'free', counts, account,
      calls_today: Number((await getMeta(env, 'calls_' + utcDay(now))) || 0), quota_left: await getMeta(env, 'quota_left'),
      firebase_client: !!(await getMeta(env, 'firebase_client')), fcm_secret: !!env.FCM_SERVICE_ACCOUNT, api_key: !!env.API_SPORTS_KEY,
      last_error: JSON.parse((await getMeta(env, 'last_error')) || 'null'),
    });
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await apiRoutes(req, env, url);
      if (url.pathname.startsWith('/admin/')) return await adminRoutes(req, env, url);
    } catch (e) {
      return json({ error: String(e.message || e) }, 500);
    }
    return new Response('Loyalist is running.', { headers: { 'content-type': 'text/plain' } });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env).then((r) => console.log(JSON.stringify(r))));
  },
};
