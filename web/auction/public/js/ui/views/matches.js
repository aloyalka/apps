import { api } from '../../core/api.js';
import { dateTime, ago, pts } from '../../core/logic.js';
import { h, icon, btn, iconBtn, badge, dialog, field, input, select, spinner, empty, snack, fill } from '../m3.js';
import { act } from './common.js';

export function matchesTab(body, store, ctx, ui) {
  const snap = store.state.snap;
  const ev = snap.event;
  const admin = snap.me.admin;
  if (!ui.data || ui.stamp !== snap.event.updated_at || ui.pointsStamp !== store.state.points?.lastSync) {
    ui.stamp = snap.event.updated_at; ui.pointsStamp = store.state.points?.lastSync;
    if (!ui.loading) {
      ui.loading = true;
      api.matches(ev.id).then((d) => { ui.data = d; }).catch((e) => snack(e.message)).finally(() => { ui.loading = false; store.rerender(); });
    }
  }
  if (!ui.data) { fill(body, spinner()); return; }
  const { matches, adjustments } = ui.data;
  const now = Date.now();
  const upcoming = matches.filter((m) => !m.final && m.start_at > now);
  const shown = ui.all ? matches : matches.filter((m) => m.final || m.start_at <= now || upcoming.indexOf(m) < 5);

  const statusBadge = (m) => m.status === 'live' ? badge('LIVE', 'live') : m.final ? badge('Final', 'primary') : m.start_at <= now ? badge('Waiting for scores', 'warning') : badge('Upcoming');

  function adjustDialog() {
    const players = snap.players.filter((p) => p.status === 'sold').sort((a, b) => a.name.localeCompare(b.name));
    const played = matches.filter((m) => m.start_at <= now);
    const mSel = select(played.map((m) => [m.id, `${m.name}`]), played[played.length - 1]?.id);
    const pSel = select(players.map((p) => [p.id, p.name]), players[0]?.id);
    const ptsIn = input({ type: 'number', step: 1, placeholder: 'e.g. 8 or -4' });
    const note = input({ placeholder: 'Why (optional)' });
    dialog({
      title: 'Adjust points', ic: 'tune',
      body: h('div.stack16', h('p.body-m', 'Adds or removes points for one player in one match, on top of the scorecard. Use it to fix a mistake in the data.'),
        field('Match', mSel), field('Player', pSel), field('Points (+ or −)', ptsIn), field('Note', note)),
      actions: [{ label: 'Cancel' }, { label: 'Save', variant: 'filled', onclick: async () => { await api.adjust(ev.id, { match_id: Number(mSel.value), player_id: Number(pSel.value), pts: Number(ptsIn.value), note: note.value }); ui.data = null; snack('Adjustment saved'); } }],
    });
  }

  fill(body, h('div.container',
    h('div.row-between.mb16',
      h('div', h('div.title-l', 'Matches'), h('div.body-s.muted', ev.series_name ? `${ev.series_name} · scores fetched every 10 minutes while a match is on` : 'No tournament linked')),
      admin && ev.series_id ? h('div.row-actions', btn('Adjust points', { variant: 'outlined', ic: 'tune', onclick: adjustDialog }),
        btn('Fetch now', { variant: 'tonal', ic: 'sync', onclick: async () => { const r = await act(() => api.sync(ev.id)); if (r) snack(r.errors?.length ? r.errors[0] : `Updated ${r.scorecards} match(es)`); ui.data = null; store.loadPoints(); } })) : null),
    !matches.length ? empty('event', ev.series_id ? 'No fixtures loaded yet. Tap “Fetch now”.' : (admin ? 'Link a tournament in Settings to load fixtures.' : 'No fixtures yet.')) :
      h('div.card.outlined.flush', h('div.list', shown.map((m, i) => [i ? h('hr.divider') : null, h('div.list-item',
        h('div.lead.match-date', h('div.label-s.muted', new Date(m.start_at).toLocaleDateString(undefined, { month: 'short' }).toUpperCase()), h('div.title-l', new Date(m.start_at).getDate())),
        h('div.content', h('div.headline', m.name), h('div.supporting', m.result || `${dateTime(m.start_at)}${m.last_sync ? ' · updated ' + ago(m.last_sync) : ''}`)),
        h('div.trail', statusBadge(m), admin && m.start_at <= now ? iconBtn('refresh', { cls: 'sm', title: 'Fetch this scorecard again', onclick: async () => { await act(() => api.resyncMatch(ev.id, m.id), 'Scorecard fetched'); ui.data = null; store.loadPoints(); } }) : null))]))),
    matches.length > shown.length ? h('div.center.mt12', btn(`Show all ${matches.length} matches`, { variant: 'text', onclick: () => { ui.all = true; store.rerender(); } })) : null,
    adjustments.length ? h('div.mt24', h('div.title-m.mb8', 'Manual adjustments'), h('div.card.outlined.flush', h('div.list', adjustments.map((a) => h('div.list-item.compact',
      icon('tune', 's20 muted'), h('div.content', h('div.body-m', `${a.player}: ${a.pts > 0 ? '+' : ''}${pts(a.pts)}`), h('div.body-s.muted', [matches.find((m) => m.id === a.match_id)?.name, a.note].filter(Boolean).join(' · '))),
      admin ? iconBtn('delete', { cls: 'sm', title: 'Remove', onclick: async () => { await act(() => api.removeAdjustment(ev.id, a.id), 'Removed'); ui.data = null; store.rerender(); } }) : null))))) : null));
}
