// Fantasy points: leaderboard, each team's points sheet, injuries, player breakdowns.
import { api } from '../../core/api.js';
import { pts, ago, dateTime, pointsCsv, normRole } from '../../core/logic.js';
import { h, icon, btn, iconBtn, badge, dialog, menu, spinner, empty, download, snack, fill } from '../m3.js';
import { act } from './common.js';
import { reportInjuryDialog, moveInjuryDialog, undoInjury, injuryBadge } from './injury.js';

export function pointsTab(body, store, ctx, ui) {
  const { snap, points } = store.state;
  if (!points) {
    if (!ui.loading) { ui.loading = true; store.loadPoints().finally(() => (ui.loading = false)); }
    fill(body, spinner());
    return;
  }
  // Points refresh every minute while this tab is open (the server fetches scores every 10).
  const timer = setInterval(() => store.loadPoints(), 60000);
  const ev = snap.event;
  const me = snap.me;
  ui.open = ui.open || new Set(points.teams.slice(0, 1).map((t) => t.id));
  const canInjure = me.admin || me.ownTeams.length > 0;
  const leader = points.teams[0];

  const status = h('div.card.filled.points-status',
    h('div.ps-main',
      points.live ? badge(`${points.live} LIVE`, 'live') : null,
      h('div',
        h('div.title-s', ev.series_name || 'No tournament linked yet'),
        h('div.body-s.muted', ev.series_name
          ? `${points.matches.done}/${points.matches.total} matches done · scores updated ${ago(points.lastSync)}`
          : me.admin ? 'Link a tournament in Settings to start tracking points.' : 'The admin hasn\'t linked a tournament yet.'))),
    h('div.row-actions',
      canInjure ? btn('Report injury', { variant: 'tonal', ic: 'personal_injury', onclick: () => reportInjuryDialog(snap) }) : null,
      me.admin && ev.series_id ? iconBtn('sync', { title: 'Fetch scores now', onclick: async (e) => {
        e.currentTarget.disabled = true;
        const r = await act(() => api.sync(ev.id));
        if (r) snack(r.errors?.length ? r.errors[0] : `Updated ${r.scorecards} match${r.scorecards === 1 ? '' : 'es'}`);
        store.loadPoints();
      } }) : null,
      iconBtn('download', { title: 'Export CSV', onclick: () => download(`${ev.name} points.csv`, pointsCsv(points)) })));

  const podium = points.teams.length && leader.total > 0 ? h('div.podium', points.teams.slice(0, 3).map((t, i) => h(`div.pod.p${i + 1}`,
    h('div.pod-medal', icon(i === 0 ? 'trophy' : 'military_tech')),
    h('div.pod-name', t.name), h('div.pod-pts', pts(t.total)), h('div.pod-bar', { style: { background: t.color } })))) : null;

  const teamBlock = (t) => {
    const open = ui.open.has(t.id);
    const active = t.rows.filter((r) => r.end_at === null);
    return h('div.card.outlined.lb-team',
      h('div.lb-head.ripple', { onclick: () => { open ? ui.open.delete(t.id) : ui.open.add(t.id); store.rerender(); } },
        h('div.lb-rank', t.rank),
        h('span.team-dot.lg', { style: { background: t.color } }),
        h('div.grow', h('div.title-m', t.name), h('div.body-s.muted', `${active.length} players${t.rows.length > active.length ? ` · ${t.rows.length - active.length} injured` : ''}`)),
        h('div.lb-total', pts(t.total), h('span.body-s.muted', ' pts')),
        icon(open ? 'keyboard_arrow_up' : 'keyboard_arrow_down', 'muted')),
      open ? h('div.table-wrap.flush', h('table.table.points-sheet',
        h('thead', h('tr', h('th', 'Player'), h('th.hide-sm', 'Role'), h('th.num', 'Matches'), h('th.num', 'Points'), h('th', ''))),
        h('tbody', t.rows.map((r) => h(`tr.clickable${r.end_at ? '.injured' : ''}`, { onclick: () => playerDialog(snap, r) },
          h('td', h('div.pname-cell', h('span.pn', r.name), !r.linked && ev.series_id ? h('span', { title: 'Not linked to cricket data yet: no points will be counted' }, icon('link_off', 's16 warn')) : null),
            injuryBadge(r)),
          h('td.hide-sm.body-s.muted', normRole(r.role)),
          h('td.num', r.matches),
          h('td.num.title-s', pts(r.pts)),
          h('td.num', (r.injury_id || r.replacement_injury_id) && (me.admin || me.ownTeams.includes(t.id)) ? iconBtn('more_vert', { cls: 'sm', title: 'Injury options', onclick: (e) => {
            e.stopPropagation();
            const row = r.injury_id ? r : t.rows.find((x) => x.injury_id === r.replacement_injury_id);
            if (!row) return;
            menu(e.currentTarget, [
              { label: 'Change injury time', ic: 'schedule', onclick: () => moveInjuryDialog(snap, row) },
              { label: 'Undo replacement', ic: 'undo', onclick: () => undoInjury(snap, row) },
            ]);
          } }) : null)))),
        h('tfoot', h('tr', h('td', { colspan: 3 }, h('span.title-s', 'Team total')), h('td.num.title-m', pts(t.total)), h('td'))))) : null);
  };

  fill(body, h('div.container',
    status,
    points.teams.every((t) => !t.rows.length) ? empty('leaderboard', 'Points appear here once players are on teams.') : h('div', podium, h('div.stack12', points.teams.map(teamBlock))),
    h('p.body-s.muted.mt16', 'Points are worked out from each match\'s scorecard using this event\'s rules (Settings → Points rules). Struck-out players were injured: their points up to the injury still count.')));
  return () => clearInterval(timer);
}

async function playerDialog(snap, row) {
  const content = h('div', spinner());
  dialog({ title: row.name, wide: true, body: content, actions: [{ label: 'Close' }] });
  try {
    const d = await api.playerPoints(snap.event.id, row.player_id);
    fill(content, 
      h('div.chip-row.mb12', row.team_label && badge(row.team_label), row.role && badge(normRole(row.role)), injuryBadge(row), badge(`${pts(d.total)} pts in all matches`, 'primary')),
      d.matches.length ? h('div.stack12', d.matches.map((m) => h('details.match-detail',
        h('summary', h('div.grow', h('div.title-s', m.name), h('div.body-s.muted', `${dateTime(m.start_at)} · ${m.counts_for ? 'counts for ' + m.counts_for : 'not counted (not on a team then)'}`)), h('div.title-m', pts(m.total))),
        h('table.table.compact', h('tbody', m.lines.map((l) => h('tr', h('td', l.label), h('td.num', (l.pts > 0 ? '+' : '') + pts(l.pts))))))))) :
        h('div.body-m.muted', row.linked ? 'No matches played yet.' : 'This player isn\'t linked to the cricket data yet, so no points can be counted. An admin can link him in Settings → Players.'));
  } catch (e) { fill(content, h('div.error-text', e.message)); }
}
