// Event settings (admins): details, teams, cricket data + player linking, points rules, players.
import { api } from '../../core/api.js';
import { parsePlayerTable, normRole } from '../../core/logic.js';
import { h, icon, btn, iconBtn, field, input, select, segmented, switchEl, dialog, snack, badge, confirmDialog, chip, fill } from '../m3.js';
import { act } from './common.js';
import { rulesEditor } from './rules-editor.js';

export function settingsTab(body, store, ctx, ui) {
  const snap = store.state.snap;
  const ev = snap.event;
  ui.section = ui.section || 'data';
  const sections = [['data', 'Cricket data', 'cloud_sync'], ['rules', 'Points rules', 'tune'], ['players', 'Players', 'person'], ['teams', 'Teams', 'groups'], ['details', 'Event', 'settings']];
  const nav = h('div.chip-set.settings-nav', sections.map(([k, l, ic]) => chip(l, { ic, selected: ui.section === k, onclick: () => { ui.section = k; store.rerender(); } })));
  const content = { data: dataSection, rules: rulesSection, players: playersSection, teams: teamsSection, details: detailsSection }[ui.section](snap, store, ui);
  fill(body, h('div.container', nav, content));
}

// ---------- Event details ----------
function detailsSection(snap) {
  const ev = snap.event;
  const s = { name: ev.name, budget: ev.budget, max_players: ev.max_players, format: ev.format, draft_snake: !!ev.draft_snake };
  return h('section.card.outlined.form-card',
    h('div.card-title', icon('settings'), 'Event'),
    field('Tournament name', input({ value: s.name, oninput: (e) => (s.name = e.target.value) })),
    h('div.form-row',
      ev.kind === 'auction' ? field('Budget per team (₹ crore)', input({ type: 'number', value: s.budget, oninput: (e) => (s.budget = e.target.value) })) : null,
      field('Max players per team', input({ type: 'number', value: s.max_players, oninput: (e) => (s.max_players = e.target.value) }))),
    h('div', h('div.label-m.muted.mb8', 'Format'), segmented([['t20', 'T20'], ['odi', 'ODI'], ['test', 'Test']], s.format, (v) => { s.format = v; snack('Format changes the default rules only; load a preset in Points rules to apply it'); })),
    ev.kind === 'draft' ? switchEl('Snake draft', s.draft_snake, (v) => (s.draft_snake = v)) : null,
    h('div.bottom-actions', btn('Save', { ic: 'check', onclick: () => act(() => api.updateEvent(ev.id, { ...s, budget: Number(s.budget), max_players: Number(s.max_players) }), 'Saved') })));
}

// ---------- Teams ----------
function teamsSection(snap) {
  const ev = snap.event;
  return h('section.card.outlined.form-card',
    h('div.card-title', icon('groups'), 'Teams'),
    h('p.body-m.muted', 'Owners can report injuries for their own team. Add their email on the Users screen too.'),
    snap.teams.map((t) => {
      const s = { name: t.name, color: t.color, owner_email: t.owner_email || '' };
      return h('div.team-row',
        h('label.color-swatch', { style: { background: s.color } }, h('input', { type: 'color', value: s.color, oninput: (e) => { s.color = e.target.value; e.target.parentNode.style.background = s.color; } })),
        h('div.field.dense.grow', input({ value: s.name, oninput: (e) => (s.name = e.target.value) })),
        h('div.field.dense.grow', input({ type: 'email', value: s.owner_email, placeholder: 'Owner email', oninput: (e) => (s.owner_email = e.target.value) })),
        iconBtn('check', { title: 'Save', variant: 'tonal', onclick: () => act(() => api.updateTeam(ev.id, t.id, s), 'Team saved') }));
    }));
}

// ---------- Cricket data: tournament + player links ----------
function dataSection(snap, store, ui) {
  const ev = snap.event;
  const linked = snap.players.filter((p) => p.ext_id).length;
  const onTeams = snap.players.filter((p) => p.status === 'sold');
  const unlinkedOnTeams = onTeams.filter((p) => !p.ext_id);

  function seriesDialog() {
    const results = h('div.list');
    const q = input({ placeholder: 'e.g. Indian Premier League 2027', value: ui.seriesQ || '' });
    const search = async () => {
      ui.seriesQ = q.value;
      fill(results, h('div.progress'));
      try {
        const list = await api.searchSeries(q.value);
        fill(results, ...(list.length ? list.map((s) => h('div.list-item.ripple.clickable', { onclick: async () => {
          d.close();
          const r = await act(() => api.linkSeries(ev.id, s.id, s.name));
          if (r) snack(`Linked. ${r.matches} matches loaded.`);
        } }, icon('trophy', 'muted'), h('div.content', h('div.headline', s.name), h('div.supporting', [s.startDate, s.endDate].filter(Boolean).join(' → ') + (s.matches ? ` · ${s.matches} matches` : ''))))) : [h('div.body-m.muted.pad8', 'No tournaments found. Try a shorter name.')]));
      } catch (e) { fill(results, h('div.error-text.pad8', e.message)); }
    };
    q.addEventListener('keydown', (e) => e.key === 'Enter' && search());
    const d = dialog({ title: 'Link a tournament', ic: 'trophy', wide: true, body: h('div.stack16', h('div.row', h('div.field.grow', h('label', 'Search'), q), btn('Search', { variant: 'tonal', ic: 'search', onclick: search })), results), actions: [{ label: 'Close' }] });
    if (q.value) search();
  }

  async function linkDialog(p) {
    const content = h('div', h('div.progress'));
    const d = dialog({ title: `Link ${p.name}`, ic: 'link', wide: true, body: content, actions: [p.ext_id ? { label: 'Unlink', variant: 'danger-text', onclick: () => api.updatePlayer(ev.id, p.id, { ext_id: null, ext_name: null }) } : null, { label: 'Close' }].filter(Boolean) });
    try {
      const squad = await api.squad(ev.id);
      const taken = new Set(snap.players.filter((x) => x.ext_id && x.id !== p.id).map((x) => String(x.ext_id)));
      let q = p.name.split(' ').slice(-1)[0];
      const list = h('div.list.pick-scroll');
      const draw = () => fill(list, ...squad.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60).map((s) => h(`div.list-item.compact.ripple.clickable${String(s.extId) === String(p.ext_id) ? '.selected' : ''}`, {
        onclick: async () => { if (taken.has(String(s.extId))) return snack('Already linked to another player'); d.close(); await act(() => api.updatePlayer(ev.id, p.id, { ext_id: s.extId, ext_name: s.name }), `Linked to ${s.name}`); },
      }, icon(String(s.extId) === String(p.ext_id) ? 'check_circle' : 'person', 's20 muted'), h('div.content', h('div.body-l', s.name), h('div.body-s.muted', [s.team, s.role].filter(Boolean).join(' · '))), taken.has(String(s.extId)) ? badge('taken') : null)));
      const qi = input({ value: q, placeholder: 'Search the tournament squads', oninput: (e) => { q = e.target.value; draw(); } });
      draw();
      fill(content, h('div.stack12', h('div.search', icon('search'), qi), list));
    } catch (e) { fill(content, h('div.error-text', e.message)); }
  }

  const filter = ui.linkFilter || 'teams';
  const rows = (filter === 'teams' ? onTeams : filter === 'unlinked' ? snap.players.filter((p) => !p.ext_id) : snap.players).slice().sort((a, b) => (!!a.ext_id - !!b.ext_id) || a.name.localeCompare(b.name));

  return h('div.stack16',
    h('section.card.outlined.form-card',
      h('div.card-title', icon('trophy'), 'Tournament'),
      ev.series_id ? h('div.list-item.compact', icon('check_circle', 'ok'), h('div.content', h('div.headline', ev.series_name), h('div.supporting', 'Fixtures and scorecards come from CricketData.org')),
        btn('Change', { variant: 'text', onclick: seriesDialog }))
        : h('div.stack12', h('p.body-m.muted', 'Link the real tournament (IPL, a World Cup, any series) to load its fixtures and track points. You\'ll need a CricketData API key first: menu ⋮ → Cricket data settings.'),
          btn('Link a tournament', { ic: 'link', onclick: seriesDialog }))),
    h('section.card.outlined.form-card',
      h('div.card-title', icon('link'), 'Player links', badge(`${linked}/${snap.players.length} linked`, linked === snap.players.length ? 'primary' : '')),
      h('p.body-m.muted', 'Each player in your pool must be linked to the same player in the tournament data, or his points can\'t be counted. Auto-link matches by name; fix the rest by hand.'),
      unlinkedOnTeams.length ? h('div.banner.warn', icon('warning'), `${unlinkedOnTeams.length} player${unlinkedOnTeams.length > 1 ? 's' : ''} on teams not linked yet`) : null,
      h('div.row-actions',
        btn('Auto-link by name', { variant: 'tonal', ic: 'bolt', disabled: !ev.series_id, onclick: async () => { const r = await act(() => api.autolink(ev.id)); if (r) snack(`Linked ${r.linked}. ${r.unmatched} still need a manual link.`); } }),
        btn('Refresh squads', { variant: 'text', ic: 'refresh', disabled: !ev.series_id, onclick: () => act(() => api.squad(ev.id, true), 'Squads refreshed') })),
      h('div.chip-set', [['teams', `On teams (${onTeams.length})`], ['unlinked', 'Not linked'], ['all', 'All players']].map(([k, l]) => chip(l, { selected: filter === k, onclick: () => { ui.linkFilter = k; store.rerender(); } }))),
      h('div.table-wrap', h('table.table', h('thead', h('tr', h('th', 'Player'), h('th', 'Linked to'), h('th', ''))),
        h('tbody', rows.map((p) => h('tr', h('td', p.name, h('div.body-s.muted', [p.team_label, normRole(p.role)].filter(Boolean).join(' · '))),
          h('td', p.ext_id ? h('span.linked', icon('link', 's16'), ' ', p.ext_name || p.ext_id) : h('span.warn-text', icon('link_off', 's16'), ' Not linked')),
          h('td.num', btn(p.ext_id ? 'Change' : 'Link', { variant: 'text', disabled: !ev.series_id, onclick: () => linkDialog(p) })))))))));
}

// ---------- Points rules ----------
function rulesSection(snap, store, ui) {
  const ev = snap.event;
  if (!ui.rules || ui.rulesFor !== ev.updated_at) { ui.rules = JSON.parse(JSON.stringify(ev.scoring)); ui.rulesFor = ev.updated_at; }
  if (!ui.presets) { api.presets().then((p) => { ui.presets = p; store.rerender(); }); }
  const presetSel = select(Object.entries(ui.presets || {}).map(([k, v]) => [k, v.label]), ev.scoring_preset || 'dream11_t20');
  return h('div.stack16',
    h('section.card.outlined.form-card',
      h('div.card-title', icon('tune'), 'Points rules'),
      h('p.body-m.muted', 'Every number below can be changed. Saving re-scores the whole season instantly, past matches included.'),
      h('div.row', h('div.field.grow', h('label', 'Start from a preset'), presetSel),
        btn('Load preset', { variant: 'tonal', onclick: async () => {
          if (!(await confirmDialog('Load preset?', 'This replaces the numbers below (not saved until you tap Save).', { ok: 'Load' }))) return;
          ui.rules = JSON.parse(JSON.stringify(ui.presets[presetSel.value].rules)); ui.preset = presetSel.value; store.rerender();
        } }))),
    rulesEditor(ui.rules, () => store.rerender()),
    h('div.bottom-actions.sticky-actions',
      btn('Discard changes', { variant: 'text', onclick: () => { ui.rules = null; store.rerender(); } }),
      btn('Save rules', { ic: 'check', onclick: () => act(() => api.updateEvent(ev.id, { scoring: ui.rules, scoring_preset: ui.preset || ev.scoring_preset }), 'Rules saved. Points recalculated.') })));
}

// ---------- Players ----------
function playersSection(snap, store, ui) {
  const ev = snap.event;
  const ta = h('textarea', { placeholder: 'Name\tTeam\tRole\tOrigin\tCategory', value: ui.addText || '', oninput: (e) => (ui.addText = e.target.value) });
  const q = (ui.pq || '').toLowerCase();
  const rows = snap.players.filter((p) => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));

  function edit(p) {
    const s = { name: p.name, team_label: p.team_label || '', role: p.role || '', origin: p.origin || '', category: p.category || '' };
    dialog({
      title: 'Edit player', ic: 'edit',
      body: h('div.stack16', ...[['name', 'Name'], ['team_label', 'Team'], ['role', 'Role'], ['origin', 'Origin (Capped / Uncapped / Overseas)'], ['category', 'Category / set']].map(([k, l]) => field(l, input({ value: s[k], oninput: (e) => (s[k] = e.target.value) })))),
      actions: [
        p.status !== 'sold' ? { label: 'Delete', variant: 'danger-text', onclick: async () => { if (!(await confirmDialog(`Delete ${p.name}?`, 'He will be removed from the pool.', { ok: 'Delete', danger: true }))) return false; await api.deletePlayer(ev.id, p.id); } } : null,
        { label: 'Cancel' }, { label: 'Save', variant: 'filled', onclick: () => api.updatePlayer(ev.id, p.id, s) }].filter(Boolean),
    });
  }

  return h('div.stack16',
    h('section.card.outlined.form-card',
      h('div.card-title', icon('person_add'), 'Add players'),
      h('p.body-m.muted', 'Paste rows from a spreadsheet: Name, Team, Role, Origin, Category.'),
      field('Players', ta),
      h('div.row-actions', btn('Add to pool', { ic: 'add', onclick: async () => {
        const list = parsePlayerTable(ui.addText);
        if (!list.length) return snack('Nothing to add');
        const r = await act(() => api.addPlayers(ev.id, list));
        if (r) { ui.addText = ''; snack(`Added ${r.count} players`); }
      } }))),
    h('section.card.outlined.form-card',
      h('div.card-title', icon('person'), `Pool (${snap.players.length})`),
      h('div.search', icon('search'), h('input', { placeholder: 'Search', value: ui.pq || '', 'data-keep': 'pq', oninput: (e) => { ui.pq = e.target.value; store.rerender(); } })),
      h('div.table-wrap', h('table.table', h('thead', h('tr', ['Player', 'Team', 'Role', 'Origin', 'Category', 'Status'].map((x) => h('th', x)))),
        h('tbody', rows.map((p) => h('tr.clickable', { onclick: () => edit(p) }, h('td', p.name), h('td', p.team_label || ''), h('td', normRole(p.role)), h('td', p.origin || ''), h('td', p.category || ''),
          h('td', p.status === 'sold' ? badge(snap.teams.find((t) => t.id === p.team_id)?.name || 'Sold', 'primary') : p.status === 'unsold' ? badge('Unsold', 'warning') : badge('Available')))))))));
}
