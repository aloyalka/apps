// Pieces shared by the Auction, Draft and Squads tabs.
import { api } from '../../core/api.js';
import { teamSummaries, ruleCount, ruleOk, money, teamColor, onColor, filterPlayers, uniq, RULE_KINDS, normRole } from '../../core/logic.js';
import { h, icon, btn, iconBtn, field, input, select, chip, dialog, multiPick, badge, snack, confirmDialog, fill } from '../m3.js';
import { act } from './common.js';

export function playerChip(p, { price, onclick, struck, tag } = {}) {
  const c = teamColor(p.team_label);
  return h(`div.pchip${onclick ? '.ripple.clickable' : ''}${struck ? '.struck' : ''}`, {
    style: c ? { background: c[0], color: c[1] } : {}, onclick, title: [p.name, p.team_label, p.role].filter(Boolean).join(' · '),
  }, h('span.pname', p.name), tag ? h('span.pprice', tag) : price !== undefined && price !== null ? h('span.pprice', money(price)) : null);
}

export function budgetClass(pct) { return pct > 0.6 ? 'ok' : pct > 0.2 ? 'mid' : 'low'; }

export function teamColumns(snap, { onPlayer, highlight } = {}) {
  const sums = teamSummaries(snap);
  return h('div.team-cols', sums.map((s) => h(`div.card.outlined.team-col${highlight === s.team.id ? '.hl' : ''}`,
    h('div.tc-head',
      h('span.team-dot', { style: { background: s.team.color } }),
      h('div.title-s.grow.ellipsis', s.team.name),
      badge(`${s.size}/${snap.event.max_players}`, s.full ? 'primary' : '')),
    snap.event.kind === 'auction' ? h(`div.budget.${budgetClass(s.pct)}`, h('span', money(s.remaining)), h('span.body-s', 'left')) : null,
    h('div.tc-list', s.players.length ? s.players.map((p) => playerChip(p, { price: snap.event.kind === 'auction' ? p.price : undefined, tag: p.stint && p.stint.kind === 'replacement' ? 'Repl.' : null, onclick: onPlayer ? () => onPlayer(p) : null }))
      : h('div.body-s.muted.pad8', 'No players yet')),
  )));
}

export function rulesMatrix(snap) {
  const rules = snap.event.squad_rules || [];
  if (!rules.length) return null;
  const sums = teamSummaries(snap);
  return h('div.table-wrap.mt16', h('table.table.rules',
    h('thead', h('tr', h('th', 'Squad rule'), sums.map((s) => h('th.num', h('span.team-dot', { style: { background: s.team.color } }), ' ', s.team.name)))),
    h('tbody', rules.map((r) => h('tr', h('td', `${r.type} ${r.count} ${r.kind}`), sums.map((s) => {
      const c = ruleCount(r.kind, s.players);
      return h(`td.num.rule-${ruleOk(r, c) ? 'ok' : 'bad'}`, c);
    })))),
  ));
}

export function editRulesDialog(snap) {
  const rules = [...(snap.event.squad_rules || [])];
  const list = h('div');
  const type = select(['Min', 'Max'], 'Min');
  const count = input({ type: 'number', min: 0, value: 1, style: { width: '72px' } });
  const kind = select(RULE_KINDS, RULE_KINDS[0]);
  const draw = () => fill(list, rules.length ? h('div.chip-set', rules.map((r, i) => h('span.chip.input-chip', `${r.type} ${r.count} ${r.kind}`, iconBtn('close', { cls: 'sm', onclick: () => { rules.splice(i, 1); draw(); } })))) : h('div.body-m.muted', 'No rules yet.'));
  draw();
  dialog({
    title: 'Squad rules', ic: 'rule',
    body: h('div', list, h('div.rule-add.mt16', h('div.field.dense', type), h('div.field.dense', count), h('div.field.dense.grow', kind),
      btn('Add', { variant: 'tonal', onclick: () => { rules.push({ type: type.value, count: Number(count.value) || 0, kind: kind.value }); draw(); } }))),
    actions: [{ label: 'Cancel' }, { label: 'Save', variant: 'filled', onclick: () => api.updateEvent(snap.event.id, { squad_rules: rules }) }],
  });
}

// Sell / edit a player: price (auction only) + team.
export function saleDialog(snap, player, { mode = 'sell', defaultTeam } = {}) {
  const ev = snap.event;
  const sums = teamSummaries(snap);
  let teamId = mode === 'edit' ? player.team_id : defaultTeam || null;
  const price = input({ type: 'number', min: 0, step: 0.05, value: mode === 'edit' ? player.price : '', placeholder: '0.0', 'data-keep': 'sale-price' });
  const chips = h('div.chip-set');
  const drawChips = () => fill(chips, ...sums.map((s) => chip(`${s.team.name}${ev.kind === 'auction' ? ' · ' + money(s.remaining) : ''}`, {
    dot: s.team.color, selected: s.team.id === teamId, onclick: () => { teamId = s.team.id; drawChips(); },
  })));
  drawChips();
  const actions = [];
  if (mode === 'edit') actions.push({ label: 'Release', variant: 'danger-text', onclick: async () => {
    if (!(await confirmDialog(`Release ${player.name}?`, 'He goes back to the unsold list and his price is refunded to the team.', { ok: 'Release', danger: true }))) return false;
    await api.auction(ev.id, 'release', { player_id: player.id });
  } });
  actions.push({ label: 'Cancel' }, {
    label: mode === 'edit' ? 'Save' : (ev.kind === 'auction' ? 'Sell' : 'Pick'), variant: 'filled', ic: 'sell',
    onclick: async () => {
      if (!teamId) throw new Error('Pick a team');
      await api.auction(ev.id, mode === 'edit' ? 'edit' : 'sell', { player_id: player.id, team_id: teamId, price: Number(price.value || 0) });
      snack(mode === 'edit' ? 'Saved' : `${player.name} → ${sums.find((s) => s.team.id === teamId).team.name}`);
    },
  });
  dialog({
    title: player.name,
    body: h('div.stack16',
      h('div.chip-row', player.team_label && badge(player.team_label), player.role && badge(normRole(player.role)), player.origin && badge(player.origin), player.category && badge(player.category, 'tertiary')),
      ev.kind === 'auction' ? field('Price (₹ crore)', price) : null,
      h('div', h('div.label-m.muted.mb8', 'Team'), chips)),
    actions,
  });
}

// Unsold / remaining players with filters (the original "Show unsold players" screen).
export function poolDialog(snap, { title = 'Players not on a team', onPick, statuses = ['available', 'unsold'] } = {}) {
  const all = snap.players.filter((p) => statuses.includes(p.status));
  const f = { q: '', teams: [], roles: [], categories: [], origins: [] };
  const tbody = h('tbody');
  const filters = h('div.chip-set');
  const countEl = h('span.body-s.muted');
  const drawFilters = () => fill(filters, 
    ...[['teams', 'Team', 'team_label'], ['roles', 'Role', 'role'], ['categories', 'Category', 'category'], ['origins', 'Origin', 'origin']].map(([k, label, key]) => {
      const opts = uniq(all, key);
      if (!opts.length) return null;
      return chip(f[k].length ? `${label}: ${f[k].length}` : label, { selected: f[k].length > 0, ic: 'filter_list', onclick: () => multiPick(null, label, opts, f[k], (v) => { f[k] = v; drawFilters(); drawRows(); }) });
    }));
  const drawRows = () => {
    const rows = filterPlayers(all, f).sort((a, b) => (a.team_label || '').localeCompare(b.team_label || '') || a.name.localeCompare(b.name));
    countEl.textContent = `${rows.length} of ${all.length}`;
    fill(tbody, ...rows.map((p) => h(`tr${onPick ? '.clickable' : ''}`, { onclick: onPick ? () => { d.close(); onPick(p); } : null },
      h('td', playerChip(p)), h('td', p.team_label || ''), h('td', normRole(p.role) || ''), h('td', p.category || ''), h('td', p.origin || ''),
      h('td', p.status === 'unsold' ? badge('Unsold', 'warning') : badge('Not yet up')))));
  };
  const search = h('div.search', icon('search'), h('input', { placeholder: 'Search players', oninput: (e) => { f.q = e.target.value; drawRows(); } }));
  drawFilters(); drawRows();
  const d = dialog({
    title, wide: true, full: true,
    body: h('div.stack12', search, h('div.row-between', filters, countEl),
      h('div.table-wrap', h('table.table', h('thead', h('tr', ['Player', 'Team', 'Role', 'Category', 'Origin', ''].map((x) => h('th', x)))), tbody))),
    actions: [{ label: 'Close' }],
  });
  return d;
}

export function activityList(snap, limit = 8) {
  const items = snap.activity.filter((a) => /^(sold|unsold|injury|undo|released|edited)/.test(a.action)).slice(0, limit);
  if (!items.length) return null;
  const text = (a) => {
    const d = a.details || {};
    const k = a.action.replace(' (undone)', '');
    if (k === 'sold') return `${d.player} → ${d.team}${d.price ? ' · ' + money(d.price) : ''}`;
    if (k === 'unsold') return `${d.player} unsold`;
    if (a.action === 'injury') return `${d.out} injured, replaced by ${d.in} (${d.team})`;
    if (a.action === 'undo') return `Undo: ${d.player}`;
    if (a.action === 'released') return `${d.player} released`;
    if (a.action === 'edited') return `${d.player} changed: ${d.team} ${money(d.price)}`;
    return `${a.action}`;
  };
  return h('div.card.outlined.mt16', h('div.title-s.mb8', 'Recent'), h('div.list.dense', items.map((a) => h('div.list-item.compact',
    icon(a.action.startsWith('sold') ? 'sell' : a.action === 'injury' ? 'personal_injury' : a.action.startsWith('unsold') ? 'block' : 'history', 's20 muted'),
    h('div.content', h('div.body-m', { style: a.action.includes('undone') ? { textDecoration: 'line-through', opacity: .6 } : {} }, text(a))),
    h('div.body-s.muted', new Date(a.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))))));
}
