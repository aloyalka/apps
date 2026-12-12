// Pure helpers used by the screens: budgets, squad rules, draft order, parsing, CSV, formatting.
// No DOM access here, so any new UI can reuse all of it.

export const money = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Math.round(Number(v) * 100) / 100;
  return `₹${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')} cr`;
};
export const pts = (v) => (Number(v) % 1 ? Number(v).toFixed(1) : String(Number(v || 0)));

export function dateTime(ms, opts = {}) {
  if (!ms) return '';
  return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...opts });
}
export function ago(ms) {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return dateTime(ms);
}
// <input type="datetime-local"> value <-> ms
export const toLocalInput = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const fromLocalInput = (s) => new Date(s).getTime();

export function normRole(role) {
  const r = String(role || '').toLowerCase();
  if (/keep|wk/.test(r)) return 'Wicket Keeper';
  if (/all|rounder|\bar\b/.test(r)) return 'All-Rounder';
  if (/spin/.test(r)) return 'Spinner';
  if (/fast|pace|seam|medium/.test(r)) return 'Fast Bowler';
  if (/bowl/.test(r)) return 'Bowler';
  if (/bat/.test(r)) return 'Batter';
  return role || '';
}
export function normOrigin(o) {
  const r = String(o || '').toLowerCase();
  if (/overseas|foreign|os\b/.test(r)) return 'Overseas';
  if (/uncap/.test(r)) return 'Uncapped';
  if (/cap/.test(r)) return 'Capped';
  return o || '';
}

export const RULE_KINDS = ['Wicket Keeper', 'Batter', 'All-Rounder', 'Bowler', 'Spinner', 'Fast Bowler', 'Overseas', 'Capped', 'Uncapped', 'Different Teams'];

export function ruleCount(kind, players) {
  if (kind === 'Different Teams') return new Set(players.map((p) => p.team_label).filter(Boolean)).size;
  if (['Overseas', 'Capped', 'Uncapped'].includes(kind)) return players.filter((p) => normOrigin(p.origin) === kind).length;
  if (kind === 'Bowler') return players.filter((p) => ['Bowler', 'Spinner', 'Fast Bowler'].includes(normRole(p.role))).length;
  return players.filter((p) => normRole(p.role) === kind).length;
}
export const ruleOk = (rule, count) => (rule.type === 'Min' ? count >= rule.count : count <= rule.count);

// Squads right now (open stints only, so injured players are not counted).
export function teamSummaries(snap) {
  const { event, teams, players, stints } = snap;
  const byId = new Map(players.map((p) => [p.id, p]));
  return teams.map((t) => {
    const current = stints.filter((s) => s.team_id === t.id && s.end_at === null).map((s) => ({ ...byId.get(s.player_id), stint: s }));
    const past = stints.filter((s) => s.team_id === t.id && s.end_at !== null).map((s) => ({ ...byId.get(s.player_id), stint: s }));
    const spent = players.filter((p) => p.team_id === t.id && p.status === 'sold').reduce((a, p) => a + (p.price || 0), 0);
    const remaining = event.budget !== null && event.budget !== undefined ? event.budget - spent : null;
    current.sort((a, b) => (a.pick_no || 0) - (b.pick_no || 0));
    return { team: t, players: current, past, size: current.length, spent, remaining, pct: event.budget ? remaining / event.budget : 1, full: current.length >= event.max_players };
  });
}

export function draftTurn(teams, picksMade, snake) {
  const order = [...teams].sort((a, b) => (a.draft_pos ?? 99) - (b.draft_pos ?? 99));
  if (!order.length) return null;
  const round = Math.floor(picksMade / order.length);
  const idx = picksMade % order.length;
  const list = snake && round % 2 === 1 ? [...order].reverse() : order;
  return { team: list[idx], round: round + 1, pick: picksMade + 1, order: list };
}

export const pools = (players) => [...new Set(players.map((p) => p.category).filter(Boolean))].sort();
export const uniq = (players, key) => [...new Set(players.map((p) => p[key]).filter(Boolean))].sort();

export function filterPlayers(list, f = {}) {
  const q = (f.q || '').toLowerCase();
  return list.filter((p) => (!q || p.name.toLowerCase().includes(q) || (p.team_label || '').toLowerCase().includes(q)) &&
    (!f.teams?.length || f.teams.includes(p.team_label)) &&
    (!f.roles?.length || f.roles.includes(p.role)) &&
    (!f.categories?.length || f.categories.includes(p.category)) &&
    (!f.origins?.length || f.origins.includes(p.origin)));
}

// Paste from Excel / Google Sheets (tabs) or CSV. First row may be a header.
const HEAD = { name: /name|player/, team_label: /team|country|franchise|ipl/, origin: /origin|class|capped|overseas/, category: /cat|set|pool|base/, role: /role|position|skill|type/ };
export function parsePlayerTable(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const split = (l) => (sep === ',' ? l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).slice(0, -1).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')) : l.split('\t')).map((c) => c.trim());
  let cols = ['name', 'team_label', 'role', 'origin', 'category'];
  const first = split(lines[0]).map((c) => c.toLowerCase());
  let start = 0;
  if (first.some((c) => HEAD.name.test(c))) {
    cols = first.map((c) => Object.keys(HEAD).find((k) => HEAD[k].test(c)) || null);
    start = 1;
  }
  return lines.slice(start).map(split).map((cells) => {
    const p = {};
    cols.forEach((k, i) => { if (k && cells[i]) p[k] = cells[i]; });
    return p;
  }).filter((p) => p.name);
}

export function csv(rows) {
  return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
}

export function rostersCsv(snap) {
  const rows = [['Team', 'Player', 'IPL/Country team', 'Role', 'Origin', 'Category', 'Price (cr)', 'Status']];
  for (const s of teamSummaries(snap)) {
    for (const p of s.players) rows.push([s.team.name, p.name, p.team_label, p.role, p.origin, p.category, p.price ?? '', p.stint.kind === 'replacement' ? 'Replacement' : '']);
    for (const p of s.past) rows.push([s.team.name, p.name, p.team_label, p.role, p.origin, p.category, p.price ?? '', 'Injured / replaced']);
  }
  return csv(rows);
}

export function pointsCsv(points) {
  const rows = [['Rank', 'Team', 'Player', 'Points', 'Matches', 'Status', 'From', 'Until']];
  for (const t of points.teams) for (const r of t.rows) rows.push([t.rank, t.name, r.name, r.pts, r.matches, r.end_at ? 'Injured' : r.replaces ? `Replacement for ${r.replaces}` : '', r.start_at ? new Date(r.start_at).toISOString() : '', r.end_at ? new Date(r.end_at).toISOString() : '']);
  return csv(rows);
}

// Franchise / national team colours for player chips (from the original app).
const TEAM_COLORS = {
  india: ['#35CAFE', '#000'], ind: ['#35CAFE', '#000'], australia: ['#FFCD00', '#000'], aus: ['#FFCD00', '#000'],
  england: ['#15295E', '#fff'], eng: ['#15295E', '#fff'], 'new zealand': ['#000', '#fff'], nz: ['#000', '#fff'],
  'south africa': ['#006747', '#fff'], sa: ['#006747', '#fff'], rsa: ['#006747', '#fff'], 'sri lanka': ['#0000C8', '#fff'], sl: ['#0000C8', '#fff'],
  'west indies': ['#800000', '#fff'], wi: ['#800000', '#fff'], pakistan: ['#006600', '#fff'], pak: ['#006600', '#fff'],
  bangladesh: ['#006A4D', '#fff'], ban: ['#006A4D', '#fff'], afghanistan: ['#1A5DA0', '#fff'], afg: ['#1A5DA0', '#fff'],
  'chennai super kings': ['#FFC300', '#000'], csk: ['#FFC300', '#000'], 'mumbai indians': ['#005DAA', '#fff'], mi: ['#005DAA', '#fff'],
  'royal challengers bengaluru': ['#DA1818', '#fff'], 'royal challengers bangalore': ['#DA1818', '#fff'], rcb: ['#DA1818', '#fff'],
  'kolkata knight riders': ['#3A225D', '#fff'], kkr: ['#3A225D', '#fff'], 'delhi capitals': ['#267DC0', '#fff'], dc: ['#267DC0', '#fff'],
  'sunrisers hyderabad': ['#FF8000', '#000'], srh: ['#FF8000', '#000'], 'rajasthan royals': ['#EA1C81', '#fff'], rr: ['#EA1C81', '#fff'],
  'punjab kings': ['#C8102E', '#fff'], pbks: ['#C8102E', '#fff'], 'lucknow super giants': ['#A7D8F0', '#000'], lsg: ['#A7D8F0', '#000'],
  'gujarat titans': ['#1B2133', '#fff'], gt: ['#1B2133', '#fff'],
};
export const teamColor = (label) => TEAM_COLORS[String(label || '').toLowerCase().trim()] || null;
export function onColor(hex) {
  const h = String(hex || '#888').replace('#', '');
  const [r, g, b] = (h.length === 3 ? h.split('').map((c) => c + c) : h.match(/../g)).map((x) => parseInt(x, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#000' : '#fff';
}
export const TEAM_PALETTE = ['#1E88E5', '#E53935', '#FDD835', '#43A047', '#8E24AA', '#FB8C00', '#00ACC1', '#6D4C41', '#3949AB', '#D81B60', '#7CB342', '#546E7A'];
