// Auction room: player on the block, price + team, sold/unsold/undo, live team boards.
import { api } from '../../core/api.js';
import { teamSummaries, money, pools, teamColor, normRole } from '../../core/logic.js';
import { h, icon, btn, iconBtn, chip, badge, snack, input, empty, fill } from '../m3.js';
import { teamColumns, rulesMatrix, saleDialog, poolDialog, activityList, editRulesDialog } from './shared.js';
import { act } from './common.js';

export function auctionTab(body, store, ctx, ui) {
  const snap = store.state.snap;
  const ev = snap.event;
  const admin = snap.me.admin;
  const sums = teamSummaries(snap);
  const cur = snap.players.find((p) => p.id === ev.current_player_id && p.status !== 'sold') || null;
  if (ui.forPlayer !== (cur && cur.id)) { ui.forPlayer = cur && cur.id; ui.price = ''; ui.team = null; }
  const pool = ev.current_pool || 'all';
  const left = snap.players.filter((p) => (pool === 'unsold' ? p.status === 'unsold' : p.status === 'available') && (pool === 'all' || pool === 'unsold' || (p.category || '').toLowerCase() === pool.toLowerCase())).length;
  const counts = { available: 0, unsold: 0, sold: 0 };
  snap.players.forEach((p) => (counts[p.status] = (counts[p.status] || 0) + 1));

  const run = (action, data) => act(() => api.auction(ev.id, action, data));

  // ----- Player on the block -----
  function block() {
    const poolChips = admin ? h('div.chip-set.pool-chips',
      chip('All players', { selected: pool === 'all', onclick: () => run('next', { pool: 'all' }) }),
      pools(snap.players).map((c) => chip(c, { selected: pool.toLowerCase() === c.toLowerCase(), onclick: () => run('next', { pool: c }) })),
      chip(`Unsold (${counts.unsold})`, { selected: pool === 'unsold', onclick: () => run('next', { pool: 'unsold' }) })) : null;

    if (!cur) {
      return h('div.card.filled.block',
        h('div.block-empty',
          icon('gavel', 'big'),
          h('div.title-l', counts.available + counts.unsold === 0 ? 'Every player has been picked' : 'Nobody on the block'),
          h('div.body-m.muted', admin ? `${counts.available} players not yet up · ${counts.unsold} unsold` : 'Waiting for the auctioneer…'),
          admin && counts.available + counts.unsold > 0 ? btn(left ? 'Bring up next player' : 'Next from all players', { ic: 'play_arrow', cls: 'lg', onclick: () => run('next', { pool: left ? pool : (counts.available ? 'all' : 'unsold') }) }) : null),
        poolChips);
    }

    const c = teamColor(cur.team_label);
    const priceIn = input({ type: 'number', min: 0, step: 0.05, inputmode: 'decimal', placeholder: '0.0', value: ui.price, 'data-keep': 'block-price',
      oninput: (e) => { ui.price = e.target.value; validate(); }, onkeydown: (e) => { if (e.key === 'Enter') sell(); } });
    const errEl = h('div.body-s.error-text.err-line');
    const teamChips = h('div.chip-set');
    const drawTeams = () => fill(teamChips, ...sums.map((s) => chip(s.team.name, {
      dot: s.team.color, selected: ui.team === s.team.id, cls: s.full ? 'full' : '',
      onclick: () => { ui.team = s.team.id; drawTeams(); validate(); },
    })));
    function validate() {
      const s = sums.find((x) => x.team.id === ui.team);
      const price = Number(ui.price || 0);
      let msg = '';
      if (s && s.full) msg = `${s.team.name} already has ${ev.max_players} players`;
      else if (s && ev.budget !== null && price > s.remaining + 1e-9) msg = `${s.team.name} only has ${money(s.remaining)} left`;
      errEl.textContent = msg;
      if (sellBtn) sellBtn.disabled = !s || !!msg || ui.price === '';
    }
    async function sell() {
      if (sellBtn.disabled) return;
      const s = sums.find((x) => x.team.id === ui.team);
      const r = await act(() => api.auction(ev.id, 'sell', { player_id: cur.id, team_id: ui.team, price: Number(ui.price) }));
      if (r) snack(`${cur.name} sold to ${s.team.name} for ${money(ui.price)}`, { label: 'Undo', onclick: () => run('undo') });
    }
    const bump = (d) => { ui.price = String(Math.round((Number(ui.price || 0) + d) * 100) / 100); priceIn.value = ui.price; validate(); };
    let sellBtn = null;
    drawTeams();

    const node = h('div.card.filled.block',
      h('div.on-block', { style: c ? { background: c[0], color: c[1] } : {} },
        h('div.label-m.ob-label', 'On the block'),
        h('div.ob-name', cur.name),
        h('div.ob-meta', [cur.team_label, normRole(cur.role), cur.origin].filter(Boolean).join(' · ')),
        cur.category ? h('div.ob-cat', cur.category) : null),
      h('div.body-s.muted.center.mt8', `${left - 1 > 0 ? left - 1 : 0} more in ${pool === 'all' ? 'the pool' : pool === 'unsold' ? 'unsold' : pool}`),
      admin ? h('div.sale-form',
        h('div.price-row',
          h('div.field.has-prefix.grow', h('label', 'Price (₹ crore)'), h('span.prefix', '₹'), priceIn),
          h('div.bumps', [0.25, 0.5, 1, 2].map((d) => h('button.chip.ripple', { type: 'button', onclick: () => bump(d) }, `+${d}`)))),
        h('div.label-m.muted', 'Sold to'),
        teamChips,
        errEl,
        h('div.sale-actions',
          iconBtn('undo', { title: 'Undo last', onclick: () => run('undo') }),
          btn('Unsold', { variant: 'outlined', ic: 'block', onclick: () => run('pass', { player_id: cur.id }) }),
          sellBtn = btn('Sold', { ic: 'gavel', cls: 'grow', onclick: sell }))) : null,
      poolChips);
    validate();
    return node;
  }

  const side = h('div.auction-side', block(),
    admin ? h('div.row-actions.mt16',
      btn(`Unsold & remaining (${counts.available + counts.unsold})`, { variant: 'tonal', ic: 'list', onclick: () => poolDialog(snap, { onPick: admin ? (p) => saleDialog(snap, p) : null }) }),
      btn('Squad rules', { variant: 'text', ic: 'rule', onclick: () => editRulesDialog(snap) })) : null,
    activityList(snap));

  const mainCol = h('div.auction-main',
    h('div.row-between.mb12',
      h('div.title-m', 'Teams'),
      h('div.body-s.muted', `${counts.sold} sold · ${counts.unsold} unsold · ${counts.available} not yet up`)),
    teamColumns(snap, { onPlayer: admin ? (p) => (p.stint && p.stint.kind === 'replacement' ? snack('Replacements are managed on the Points tab') : saleDialog(snap, p, { mode: 'edit' })) : null, highlight: ui.team }),
    rulesMatrix(snap));

  fill(body, snap.players.length ? h('div.auction-layout', side, mainCol)
    : empty('person_add', 'No players in the pool yet', admin && btn('Add players in Settings', { variant: 'tonal', onclick: () => document.querySelectorAll('.tab')[4]?.click() })));
}
