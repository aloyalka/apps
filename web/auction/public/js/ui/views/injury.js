// Report an injury and pick a replacement; change the injury time; undo.
import { api } from '../../core/api.js';
import { teamSummaries, normRole, toLocalInput, fromLocalInput, dateTime } from '../../core/logic.js';
import { h, icon, chip, dialog, input, field, snack, confirmDialog, badge, fill } from '../m3.js';
import { playerChip } from './shared.js';

const HELP = 'Matches that start before this time count for the injured player. Matches from this time on count for the replacement.';

export function reportInjuryDialog(snap, { teamId } = {}) {
  const me = snap.me;
  const sums = teamSummaries(snap).filter((s) => me.admin || me.ownTeams.includes(s.team.id));
  if (!sums.length) return snack('Only an admin or a team owner can report an injury');
  const st = { team: teamId || (sums.length === 1 ? sums[0].team.id : null), out: null, inId: null, newName: '', q: '', at: toLocalInput(Date.now()) };
  const wrap = h('div.stack16.injury-form');

  const pool = snap.players.filter((p) => p.status !== 'sold');

  function draw() {
    const s = sums.find((x) => x.team.id === st.team);
    const q = st.q.toLowerCase();
    const matches = pool.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.team_label || '').toLowerCase().includes(q)).slice(0, 40);
    fill(wrap, 
      h('div', h('div.step-label', h('span.step-num', '1'), 'Team'),
        h('div.chip-set', sums.map((x) => chip(x.team.name, { dot: x.team.color, selected: st.team === x.team.id, onclick: () => { st.team = x.team.id; st.out = null; draw(); } })))),
      s ? h('div', h('div.step-label', h('span.step-num', '2'), 'Injured player'),
        h('div.chip-set', s.players.map((p) => chip(p.name, { selected: st.out === p.id, onclick: () => { st.out = p.id; draw(); } })))) : null,
      s && st.out ? h('div', h('div.step-label', h('span.step-num', '3'), 'Replacement'),
        h('div.search', icon('search'), h('input', { placeholder: 'Search unsold players', value: st.q, 'data-keep': 'inj-q', oninput: (e) => { st.q = e.target.value; st.inId = null; draw(); const el = wrap.querySelector('[data-keep="inj-q"]'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); } })),
        h('div.pick-list', matches.length ? matches.map((p) => h(`div.pick-item.ripple${st.inId === p.id ? '.selected' : ''}`, { onclick: () => { st.inId = p.id; st.newName = ''; draw(); } },
          st.inId === p.id ? icon('check_circle', 's20') : icon('radio_button_checked', 's20 faint'),
          playerChip(p), h('span.body-s.muted', [p.team_label, normRole(p.role)].filter(Boolean).join(' · '))))
          : h('div.body-s.muted.pad8', 'No unsold player matches. Add a new one below.')),
        h('div.mt12', field('Or add a player who isn\'t in the pool', input({ placeholder: 'Full name, e.g. Mayank Yadav', value: st.newName, oninput: (e) => { st.newName = e.target.value; if (st.newName) st.inId = null; wrap.querySelectorAll('.pick-item.selected').forEach((el) => el.classList.remove('selected')); } }),
          'Link him to the cricket data later in Settings → Players, so his points are counted.'))) : null,
      s && st.out ? h('div', h('div.step-label', h('span.step-num', '4'), 'When was the injury reported?'),
        field('Date and time', input({ type: 'datetime-local', value: st.at, oninput: (e) => (st.at = e.target.value) }), HELP)) : null,
    );
  }
  draw();
  dialog({
    title: 'Report injury', ic: 'personal_injury', body: wrap, full: true,
    actions: [{ label: 'Cancel' }, {
      label: 'Replace player', variant: 'filled', ic: 'swap_horiz', onclick: async () => {
        if (!st.team || !st.out) throw new Error('Pick the team and the injured player');
        if (!st.inId && !st.newName.trim()) throw new Error('Pick or add a replacement');
        await api.reportInjury(snap.event.id, { team_id: st.team, out_player_id: st.out, in_player_id: st.inId || undefined, new_player: st.inId ? undefined : { name: st.newName.trim() }, at: fromLocalInput(st.at) });
        snack('Replacement saved');
      },
    }],
  });
}

export function moveInjuryDialog(snap, row) {
  const inj = snap.injuries.find((i) => i.id === row.injury_id);
  if (!inj) return;
  const outName = row.name, inName = row.replaced_by;
  const inp = input({ type: 'datetime-local', value: toLocalInput(inj.at) });
  dialog({
    title: 'Change injury time', ic: 'schedule',
    body: h('div.stack16',
      h('p.body-m', `${outName}'s points stop and ${inName}'s points start at this time. Currently ${dateTime(inj.at)}.`),
      field('Date and time', inp, HELP)),
    actions: [{ label: 'Cancel' }, { label: 'Save', variant: 'filled', onclick: async () => { await api.moveInjury(snap.event.id, inj.id, fromLocalInput(inp.value)); snack('Injury time updated, points recalculated'); } }],
  });
}

export async function undoInjury(snap, row) {
  const inj = snap.injuries.find((i) => i.id === row.injury_id);
  if (!inj) return;
  if (!(await confirmDialog('Undo this replacement?', `${row.name} goes back into the team for the whole season and ${row.replaced_by} returns to the unsold list.`, { ok: 'Undo replacement', danger: true }))) return;
  try { await api.undoInjury(snap.event.id, inj.id); snack('Replacement undone'); } catch (e) { snack(e.message); }
}

export const injuryBadge = (row) => row.end_at ? badge(`Injured · until ${dateTime(row.end_at)}`, 'error')
  : row.replaces ? badge(`Replaced ${row.replaces} · from ${dateTime(row.start_at)}`, 'tertiary') : null;
