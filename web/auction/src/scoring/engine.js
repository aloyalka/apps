// Fantasy points engine. Pure functions, no database or network:
// (one player's stats in one match) + (rule set) -> points with a line-by-line breakdown.
// Works for any tournament and format; the rule set decides everything.

export function normRole(role) {
  const r = String(role || '').toLowerCase();
  if (/keep|wk/.test(r)) return 'wk';
  if (/all|ar\b|rounder/.test(r)) return 'ar';
  if (/bowl|spin|fast|pace|seam/.test(r)) return 'bowl';
  if (/bat/.test(r)) return 'bat';
  return '';
}

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// Milestone bonuses: 'highest' gives only the biggest one reached (Dream11 style),
// 'cumulative' gives every one reached.
function milestones(value, list = [], mode = 'highest') {
  const hit = list.filter((m) => value >= m.at).sort((a, b) => a.at - b.at);
  if (!hit.length) return [];
  return mode === 'cumulative' ? hit : [hit[hit.length - 1]];
}

function band(value, bands = []) {
  return bands.find((b) => (b.min === null || b.min === undefined || value >= b.min) && (b.max === null || b.max === undefined || value <= b.max));
}

export function scorePlayer(stats, rules, ctx = {}) {
  const s = stats || {};
  const r = rules || {};
  const role = normRole(ctx.role);
  const lines = [];
  const add = (label, pts) => { if (pts) lines.push({ label, pts: Math.round(pts * 100) / 100 }); };

  if (n(s.played)) add('In playing XI', n(r.playingXI));
  if (n(s.substitute)) add('Played as substitute', n(r.substitute));

  // Batting
  const runs = n(s.runs), balls = n(s.balls);
  add(`Runs (${runs})`, runs * n(r.perRun));
  add(`Fours (${n(s.fours)})`, n(s.fours) * n(r.perFour));
  add(`Sixes (${n(s.sixes)})`, n(s.sixes) * n(r.perSix));
  for (const m of milestones(runs, r.runMilestones, r.runMilestoneMode)) add(`${m.at}+ runs bonus`, m.pts);
  if (n(s.out) && runs === 0 && r.duck && (r.duck.roles || []).includes(role || 'bat')) add('Duck', n(r.duck.pts));
  const sr = r.strikeRate;
  if (sr && balls >= n(sr.minBalls) && !(sr.excludeRoles || []).includes(role)) {
    const rate = (runs / balls) * 100;
    const b = band(rate, sr.bands);
    if (b) add(`Strike rate ${rate.toFixed(1)}`, n(b.pts));
  }

  // Bowling
  const wk = n(s.wickets);
  add(`Wickets (${wk})`, wk * n(r.perWicket));
  add(`LBW / bowled (${n(s.lbwBowled)})`, n(s.lbwBowled) * n(r.lbwBowledBonus));
  for (const m of milestones(wk, r.wicketMilestones, r.wicketMilestoneMode)) add(`${m.at}+ wickets bonus`, m.pts);
  add(`Dot balls (${n(s.dots)})`, n(s.dots) * n(r.perDot));
  add(`Maidens (${n(s.maidens)})`, n(s.maidens) * n(r.perMaiden));
  const eco = r.economy;
  const ballsBowled = n(s.ballsBowled);
  if (eco && ballsBowled > 0 && ballsBowled >= n(eco.minOvers) * 6) {
    const rate = n(s.runsConceded) / (ballsBowled / 6);
    const b = band(rate, eco.bands);
    if (b) add(`Economy ${rate.toFixed(2)}`, n(b.pts));
  }

  // Fielding
  add(`Catches (${n(s.catches)})`, n(s.catches) * n(r.perCatch));
  for (const m of milestones(n(s.catches), r.catchMilestones, 'highest')) add(`${m.at}+ catches bonus`, m.pts);
  add(`Stumpings (${n(s.stumpings)})`, n(s.stumpings) * n(r.perStumping));
  add(`Run outs, direct (${n(s.runOutDirect)})`, n(s.runOutDirect) * n(r.runOutDirect));
  add(`Run outs, assisted (${n(s.runOutIndirect)})`, n(s.runOutIndirect) * n(r.runOutIndirect));

  const total = Math.round(lines.reduce((a, l) => a + l.pts, 0) * 100) / 100;
  return { total, lines };
}

// Which matches count for a player on a team? Those that START inside the stint:
// start_at >= stint.start_at and (no end, or start_at < stint.end_at).
export function matchInStint(matchStart, stint) {
  const t = n(matchStart);
  return t >= n(stint.start_at) && (stint.end_at === null || stint.end_at === undefined || t < n(stint.end_at));
}
