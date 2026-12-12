// Editor for a points rule set. Mutates the rules object in place; onChange re-renders.
import { h, icon, btn, iconBtn, input, chip, switchEl } from '../m3.js';

const num = (obj, key, label, opts = {}) => h('label.rule-num',
  h('span.rn-label', label),
  h('input', { type: 'number', step: opts.step || 1, value: obj[key] ?? 0, oninput: (e) => (obj[key] = e.target.value === '' ? 0 : Number(e.target.value)) }));

function milestones(obj, key, title, unit, onChange) {
  obj[key] = obj[key] || [];
  const list = obj[key];
  return h('div.rule-sub',
    h('div.label-l', title),
    h('div.ms-list', list.map((m, i) => h('div.ms-item',
      h('input', { type: 'number', value: m.at, oninput: (e) => (m.at = Number(e.target.value)), 'aria-label': unit }), h('span.body-s.muted', unit + ' →'),
      h('input', { type: 'number', value: m.pts, oninput: (e) => (m.pts = Number(e.target.value)), 'aria-label': 'points' }), h('span.body-s.muted', 'pts'),
      iconBtn('close', { cls: 'sm', title: 'Remove', onclick: () => { list.splice(i, 1); onChange(); } })))),
    btn('Add bonus', { variant: 'text', ic: 'add', onclick: () => { const last = list[list.length - 1]; list.push({ at: last ? last.at + (unit === 'runs' ? 25 : 1) : (unit === 'runs' ? 25 : 3), pts: last ? last.pts + 4 : 4 }); onChange(); } }));
}

function bands(section, unit, onChange) {
  section.bands = section.bands || [];
  return h('div.band-list',
    h('div.band-head.body-s.muted', h('span', `From (${unit})`), h('span', `To (${unit})`), h('span', 'Points'), h('span')),
    section.bands.map((b, i) => h('div.band-row',
      h('input', { type: 'number', step: 0.01, placeholder: 'any', value: b.min ?? '', oninput: (e) => (b.min = e.target.value === '' ? null : Number(e.target.value)) }),
      h('input', { type: 'number', step: 0.01, placeholder: 'any', value: b.max ?? '', oninput: (e) => (b.max = e.target.value === '' ? null : Number(e.target.value)) }),
      h('input', { type: 'number', value: b.pts, oninput: (e) => (b.pts = Number(e.target.value)) }),
      iconBtn('close', { cls: 'sm', title: 'Remove', onclick: () => { section.bands.splice(i, 1); onChange(); } }))),
    btn('Add range', { variant: 'text', ic: 'add', onclick: () => { section.bands.push({ min: null, max: null, pts: 0 }); onChange(); } }));
}

export function rulesEditor(r, onChange) {
  const roles = [['bat', 'Batters'], ['wk', 'Keepers'], ['ar', 'All-rounders'], ['bowl', 'Bowlers']];
  r.duck = r.duck || { pts: 0, roles: ['bat', 'wk', 'ar'] };

  const group = (ic, title, ...kids) => h('section.card.outlined.form-card.rules-group', h('div.card-title', icon(ic), title), ...kids);

  return h('div.stack16',
    group('groups', 'Playing',
      h('div.rule-grid', num(r, 'playingXI', 'In the playing XI'), num(r, 'substitute', 'Played as substitute / impact player'))),

    group('sports_cricket', 'Batting',
      h('div.rule-grid', num(r, 'perRun', 'Per run', { step: 0.5 }), num(r, 'perFour', 'Bonus per four', { step: 0.5 }), num(r, 'perSix', 'Bonus per six', { step: 0.5 }), num(r.duck, 'pts', 'Duck (out for 0)')),
      h('div.rule-sub', h('div.label-l', 'Duck applies to'), h('div.chip-set', roles.map(([k, l]) => chip(l, { selected: r.duck.roles.includes(k), onclick: () => { r.duck.roles = r.duck.roles.includes(k) ? r.duck.roles.filter((x) => x !== k) : [...r.duck.roles, k]; onChange(); } })))),
      milestones(r, 'runMilestones', 'Run milestone bonuses', 'runs', onChange),
      switchEl('Only the biggest milestone counts (a 100 gets the 100 bonus, not 25 + 50 + 75 + 100)', r.runMilestoneMode !== 'cumulative', (v) => { r.runMilestoneMode = v ? 'highest' : 'cumulative'; }),
      h('div.rule-sub',
        switchEl('Strike rate points', !!r.strikeRate, (v) => { r.strikeRate = v ? { minBalls: 10, excludeRoles: ['bowl'], bands: [] } : null; onChange(); }),
        r.strikeRate ? h('div.stack12.mt12',
          h('div.rule-grid', num(r.strikeRate, 'minBalls', 'Minimum balls faced')),
          switchEl('Don\'t apply to bowlers', (r.strikeRate.excludeRoles || []).includes('bowl'), (v) => { r.strikeRate.excludeRoles = v ? ['bowl'] : []; }),
          bands(r.strikeRate, 'SR', onChange)) : null)),

    group('sports_cricket', 'Bowling',
      h('div.rule-grid', num(r, 'perWicket', 'Per wicket (not run outs)'), num(r, 'lbwBowledBonus', 'Bonus per LBW / bowled'), num(r, 'perDot', 'Per dot ball', { step: 0.01 }), num(r, 'perMaiden', 'Per maiden over')),
      milestones(r, 'wicketMilestones', 'Wicket haul bonuses', 'wickets', onChange),
      switchEl('Only the biggest haul bonus counts', r.wicketMilestoneMode !== 'cumulative', (v) => { r.wicketMilestoneMode = v ? 'highest' : 'cumulative'; }),
      h('div.rule-sub',
        switchEl('Economy rate points', !!r.economy, (v) => { r.economy = v ? { minOvers: 2, bands: [] } : null; onChange(); }),
        r.economy ? h('div.stack12.mt12', h('div.rule-grid', num(r.economy, 'minOvers', 'Minimum overs bowled')), bands(r.economy, 'runs/over', onChange)) : null),
      h('p.body-s.muted', 'Dot balls are only counted when the scorecard provides them.')),

    group('sports_cricket', 'Fielding',
      h('div.rule-grid', num(r, 'perCatch', 'Per catch'), num(r, 'perStumping', 'Per stumping'), num(r, 'runOutDirect', 'Run out (direct hit)'), num(r, 'runOutIndirect', 'Run out (assisted)')),
      milestones(r, 'catchMilestones', 'Catch bonuses', 'catches', onChange),
      h('p.body-s.muted', 'CricketData doesn\'t say whether a run out was a direct hit, so run outs score as direct hits.')));
}
