// Event screen: top bar + tabs. Each tab is its own module and re-renders from the store.
import { createEventStore } from '../../core/store.js';
import { h, icon, badge, spinner, iconBtn, menu, confirmDialog, snack, fill } from '../m3.js';
import { topBar, themeToggle, act } from './common.js';
import { api } from '../../core/api.js';
import { auctionTab } from './auction.js';
import { draftTab } from './draft.js';
import { squadsTab } from './squads.js';
import { pointsTab } from './points.js';
import { matchesTab } from './matches.js';
import { settingsTab } from './settings.js';

export async function eventView(mount, ctx, id, initialTab) {
  const store = createEventStore(id);
  const tabState = {}; // per-tab UI state that survives re-renders (filters, inputs, expanded rows)
  let tab = initialTab || null;
  const bar = h('div.contents');
  const tabsEl = h('nav.tabs');
  const body = h('main.event-body', spinner());
  mount.append(bar, tabsEl, body);

  const TABS = (snap) => [
    snap.event.kind === 'draft' ? ['draft', 'Draft', 'list', draftTab] : ['auction', 'Auction', 'gavel', auctionTab],
    ['squads', 'Squads', 'groups', squadsTab],
    ['points', 'Points', 'leaderboard', pointsTab],
    ['matches', 'Matches', 'event', matchesTab],
    snap.me.admin ? ['settings', 'Settings', 'settings', settingsTab] : null,
  ].filter(Boolean);

  function drawChrome(snap) {
    const ev = snap.event;
    fill(bar, topBar({
      title: ev.name,
      subtitle: [ev.kind === 'draft' ? 'Draft' : 'Auction', ev.format.toUpperCase(), ev.series_name].filter(Boolean).join(' · '),
      back: '#/',
      actions: [
        ev.status === 'done' ? badge('Completed', 'primary') : null,
        themeToggle(),
        snap.me.admin ? iconBtn('more_vert', { title: 'More', onclick: (e) => menu(e.currentTarget, [
          ev.status === 'done'
            ? { label: 'Reopen event', ic: 'restart_alt', onclick: () => act(() => api.updateEvent(id, { status: 'live' }), 'Event reopened') }
            : { label: 'Mark as completed', ic: 'done_all', onclick: () => act(() => api.updateEvent(id, { status: 'done' }), 'Marked as completed') },
          { label: 'Delete event', ic: 'delete', onclick: async () => {
            if (await confirmDialog('Delete this event?', `${ev.name}, its teams, players and points will be deleted for everyone. This can't be undone.`, { ok: 'Delete', danger: true })) {
              await act(() => api.deleteEvent(id)); location.hash = '#/';
            }
          } },
        ]) }) : null,
      ],
    }));
    const tabs = TABS(snap);
    if (!tab || !tabs.find((t) => t[0] === tab)) tab = tabs[0][0];
    fill(tabsEl, ...tabs.map(([key, label, ic]) => h(`button.tab.ripple${key === tab ? '.active' : ''}`, {
      onclick: () => { if (tab === key) return; tab = key; history.replaceState(null, '', `#/e/${id}/${key}`); window.scrollTo(0, 0); draw(); },
    }, icon(ic), label)));
    return tabs.find((t) => t[0] === tab)[3];
  }

  let lastTab = null, tabCleanup = null;
  function draw() {
    const { snap, error } = store.state;
    if (!snap) { if (error) fill(body, h('div.empty', icon('warning'), h('div.body-l', error.message))); return; }
    const render = drawChrome(snap);
    if (tabCleanup) { tabCleanup(); tabCleanup = null; }
    if (lastTab !== tab) { lastTab = tab; tabState[tab] = tabState[tab] || {}; }
    // Remember focus so typing isn't interrupted by a live refresh.
    const focusId = document.activeElement && document.activeElement.dataset.keep;
    const caret = focusId ? document.activeElement.selectionStart : null;
    const r = render(body, store, ctx, tabState[tab]);
    if (typeof r === 'function') tabCleanup = r;
    if (focusId) {
      const el = body.querySelector(`[data-keep="${focusId}"]`);
      if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch {} }
    }
  }

  store.subscribe(draw);
  await store.start();
  if (store.state.error && store.state.error.status === 404) { snack('Event not found'); location.hash = '#/'; }
  return () => { store.stop(); tabCleanup && tabCleanup(); };
}
