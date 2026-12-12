// Matches auction pool names to the cricket API's player list.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

export function nameScore(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const xt = x.split(' '), yt = y.split(' ');
  const xl = xt[xt.length - 1], yl = yt[yt.length - 1];
  if (xl === yl && xt[0][0] === yt[0][0]) return 0.85;
  const xs = new Set(xt), ys = new Set(yt);
  const common = [...xs].filter((t) => ys.has(t) && t.length > 1).length;
  if (common && (common === xs.size || common === ys.size)) return 0.75;
  if (xl === yl) return 0.5;
  return 0;
}

// pool: [{id, name, team_label}], squad: [{extId, name, team}]
export function autoLink(pool, squad) {
  const used = new Set();
  const out = [];
  for (const p of pool) {
    let best = null, bestScore = 0;
    for (const s of squad) {
      if (used.has(s.extId)) continue;
      let sc = nameScore(p.name, s.name);
      if (sc && p.team_label && s.team && norm(p.team_label) === norm(s.team)) sc += 0.1;
      if (sc > bestScore) { best = s; bestScore = sc; }
    }
    if (best && bestScore >= 0.75) { used.add(best.extId); out.push({ player_id: p.id, ext_id: best.extId, ext_name: best.name, score: bestScore }); }
  }
  return out;
}
