import { teamSummaries, money, normRole, rostersCsv, ruleCount, ruleOk, dateTime } from '../../core/logic.js';
import { h, btn, badge, download, fill } from '../m3.js';
import { playerChip, budgetClass } from './shared.js';

export function squadsTab(body, store) {
  const snap = store.state.snap;
  const ev = snap.event;
  const sums = teamSummaries(snap);
  const auction = ev.kind === 'auction';

  const card = (s) => h('div.card.outlined.squad-card',
    h('div.tc-head', h('span.team-dot.lg', { style: { background: s.team.color } }),
      h('div.grow', h('div.title-m', s.team.name), s.team.owner_email ? h('div.body-s.muted', s.team.owner_email) : null),
      badge(`${s.size}/${ev.max_players}`, s.full ? 'primary' : '')),
    auction ? h('div.squad-money',
      h('div', h('div.label-s.muted', 'SPENT'), h('div.title-m', money(s.spent))),
      h('div', h('div.label-s.muted', 'LEFT'), h(`div.title-m.money-${budgetClass(s.pct)}`, money(s.remaining)))) : null,
    h('table.table.compact', h('tbody',
      s.players.map((p) => h('tr', h('td', playerChip(p)), h('td.body-s.muted', normRole(p.role)), h('td.body-s.muted', p.origin || ''),
        h('td.num', p.stint.kind === 'replacement' ? badge('Replacement', 'tertiary') : auction ? money(p.price) : `#${p.pick_no || ''}`))),
      s.past.map((p) => h('tr.struck-row', h('td', playerChip(p, { struck: true })), h('td.body-s.muted', normRole(p.role)), h('td.body-s.muted', 'Injured'),
        h('td.num.body-s', `until ${dateTime(p.stint.end_at)}`))))),
    (ev.squad_rules || []).length ? h('div.chip-set.mt12', ev.squad_rules.map((r) => {
      const c = ruleCount(r.kind, s.players);
      return badge(`${r.type} ${r.count} ${r.kind}: ${c}`, ruleOk(r, c) ? 'primary' : 'error');
    })) : null);

  fill(body, h('div.container.wide',
    h('div.row-between.mb16',
      h('div.title-l', 'Squads'),
      h('div.row-actions',
        btn('Export CSV', { variant: 'outlined', ic: 'download', onclick: () => download(`${ev.name} squads.csv`, rostersCsv(snap)) }),
        btn('Print / PDF', { variant: 'text', ic: 'download', onclick: () => print() }))),
    h('div.squad-grid', sums.map(card))));
}
