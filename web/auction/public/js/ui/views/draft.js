// Draft room: order, whose turn it is, pick from the pool.
import { api } from '../../core/api.js';
import { draftTurn, filterPlayers, normRole, uniq } from '../../core/logic.js';
import { h, icon, btn, iconBtn, chip, badge, snack, dialog, multiPick, fill } from '../m3.js';
import { teamColumns, rulesMatrix, playerChip, saleDialog, activityList, editRulesDialog } from './shared.js';
import { act } from './common.js';

export function draftTab(body, store, ctx, ui) {
  const snap = store.state.snap;
  const ev = snap.event;
  const admin = snap.me.admin;
  const picks = snap.stints.filter((s) => s.kind === 'draft').length;
  const turn = draftTurn(snap.teams, picks, !!ev.draft_snake);
  const capacity = snap.teams.length * ev.max_players;
  const finished = picks >= capacity;
  ui.f = ui.f || { q: '', roles: [], teams: [], categories: [] };

  function orderDialog() {
    const order = [...snap.teams].sort((a, b) => (a.draft_pos ?? 99) - (b.draft_pos ?? 99));
    const list = h('div.list');
    const draw = () => fill(list, ...order.map((t, i) => h('div.list-item.compact',
      h('div.title-m', { style: { width: '24px' } }, i + 1), h('span.team-dot', { style: { background: t.color } }), h('div.content', t.name),
      iconBtn('arrow_upward', { cls: 'sm', disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(); } }),
      iconBtn('arrow_downward', { cls: 'sm', disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw(); } }))));
    draw();
    dialog({
      title: 'Draft order', ic: 'list', body: list,
      actions: [
        { label: 'Shuffle', onclick: () => { order.sort(() => Math.random() - 0.5); draw(); return false; } },
        { label: 'Cancel' },
        { label: 'Save', variant: 'filled', onclick: () => api.auction(ev.id, 'draft_order', { team_ids: order.map((t) => t.id) }) },
      ],
    });
  }

  const avail = snap.players.filter((p) => p.status !== 'sold');
  const rows = filterPlayers(avail, ui.f).sort((a, b) => a.name.localeCompare(b.name));
  const pick = (p) => act(async () => { await api.auction(ev.id, 'draft_pick', { player_id: p.id }); snack(`${turn.team.name} picked ${p.name}`, { label: 'Undo', onclick: () => act(() => api.auction(ev.id, 'undo')) }); });

  const turnCard = h('div.card.filled.block',
    finished ? h('div.block-empty', icon('done_all', 'big'), h('div.title-l', 'Draft complete'))
      : h('div.on-block', { style: { background: turn.team.color, color: '#fff' } },
        h('div.label-m.ob-label', `Round ${turn.round} · Pick ${turn.pick}`),
        h('div.ob-name', turn.team.name),
        h('div.ob-meta', 'is on the clock')),
    h('div.order-strip', turn.order.map((t) => h(`span.order-pill${!finished && t.id === turn.team.id ? '.now' : ''}`, { style: { borderColor: t.color } }, t.name))),
    admin ? h('div.sale-actions', iconBtn('undo', { title: 'Undo last pick', onclick: () => act(() => api.auction(ev.id, 'undo')) }),
      btn('Draft order', { variant: 'outlined', ic: 'swap_horiz', onclick: orderDialog }),
      btn('Squad rules', { variant: 'text', ic: 'rule', onclick: () => editRulesDialog(snap) })) : null);

  const filterChips = h('div.chip-set', [['roles', 'Role', 'role'], ['teams', 'Team', 'team_label'], ['categories', 'Category', 'category']].map(([k, label, key]) => {
    const opts = uniq(avail, key);
    return opts.length ? chip(ui.f[k].length ? `${label}: ${ui.f[k].length}` : label, { ic: 'filter_list', selected: ui.f[k].length > 0, onclick: () => multiPick(null, label, opts, ui.f[k], (v) => { ui.f[k] = v; store.rerender(); }) }) : null;
  }));
  const poolCard = h('div.card.outlined.mt16',
    h('div.row-between.mb12', h('div.title-m', `Available (${rows.length})`), filterChips),
    h('div.search.mb12', icon('search'), h('input', { placeholder: 'Search players', value: ui.f.q, 'data-keep': 'draft-q', oninput: (e) => { ui.f.q = e.target.value; store.rerender(); } })),
    h('div.list.pool-list', rows.slice(0, 200).map((p) => h('div.list-item.compact',
      playerChip(p), h('div.content.body-s.muted', [p.team_label, normRole(p.role), p.origin].filter(Boolean).join(' · ')),
      admin && !finished ? btn('Pick', { variant: 'tonal', onclick: () => pick(p) }) : null))));

  fill(body, h('div.auction-layout',
    h('div.auction-side', turnCard, poolCard, activityList(snap)),
    h('div.auction-main', h('div.title-m.mb12', 'Teams'),
      teamColumns(snap, { highlight: finished ? null : turn.team.id, onPlayer: admin ? (p) => saleDialog(snap, p, { mode: 'edit' }) : null }),
      rulesMatrix(snap))));
}
