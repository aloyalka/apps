import { api } from '../../core/api.js';
import { parsePlayerTable, RULE_KINDS, TEAM_PALETTE } from '../../core/logic.js';
import { h, icon, btn, iconBtn, field, input, select, segmented, switchEl, snack, fill } from '../m3.js';
import { topBar } from './common.js';

const KEY = 'setup-draft-v2';
const SAMPLE = 'Name\tTeam\tRole\tOrigin\tCategory\nVirat Kohli\tRCB\tBatter\tCapped\tMarquee\nJasprit Bumrah\tMI\tBowler\tCapped\tMarquee\nRashid Khan\tGT\tAll-Rounder\tOverseas\tSet 1';

export async function setupView(mount, ctx) {
  if (!ctx.admin) { location.hash = '#/'; return; }
  const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
  const s = saved || {
    name: '', kind: 'auction', format: 't20', budget: 100, max_players: 18, draft_snake: true,
    teams: Array.from({ length: 4 }, (_, i) => ({ name: '', color: TEAM_PALETTE[i], owner_email: '' })),
    poolText: '', rules: [],
  };
  const save = () => localStorage.setItem(KEY, JSON.stringify(s));

  mount.append(topBar({ title: 'New event', back: '#/' }));
  const main = h('main.container.narrow');
  mount.append(main);

  function basics() {
    return h('section.card.outlined.form-card',
      h('div.card-title', icon('tune'), 'Basics'),
      field('Tournament name', input({ value: s.name, placeholder: 'e.g. IPL 2027 Family Auction', oninput: (e) => { s.name = e.target.value; save(); } })),
      h('div.form-row',
        h('div', h('div.label-m.muted.mb8', 'Type'), segmented([['auction', 'Auction', 'gavel'], ['draft', 'Draft', 'list']], s.kind, (v) => { s.kind = v; save(); draw(); })),
        h('div', h('div.label-m.muted.mb8', 'Format (for points)'), segmented([['t20', 'T20'], ['odi', 'ODI'], ['test', 'Test']], s.format, (v) => { s.format = v; save(); draw(); }))),
      h('div.form-row',
        s.kind === 'auction' ? field('Budget per team (₹ crore)', input({ type: 'number', min: 0, step: 0.5, value: s.budget, oninput: (e) => { s.budget = e.target.value; save(); } })) : null,
        field('Max players per team', input({ type: 'number', min: 1, value: s.max_players, oninput: (e) => { s.max_players = e.target.value; save(); } }))),
      s.kind === 'draft' ? switchEl('Snake draft (order reverses every round)', s.draft_snake, (v) => { s.draft_snake = v; save(); }) : null);
  }

  function teams() {
    const rows = s.teams.map((t, i) => h('div.team-row',
      h('label.color-swatch', { style: { background: t.color }, title: 'Team colour' },
        h('input', { type: 'color', value: t.color, oninput: (e) => { t.color = e.target.value; e.target.parentNode.style.background = t.color; save(); } })),
      h('div.field.dense.grow', input({ value: t.name, placeholder: `Team ${i + 1} name`, oninput: (e) => { t.name = e.target.value; save(); } })),
      h('div.field.dense.grow', input({ type: 'email', value: t.owner_email, placeholder: 'Owner email (optional)', oninput: (e) => { t.owner_email = e.target.value; save(); } })),
      iconBtn('delete', { title: 'Remove team', disabled: s.teams.length <= 2, onclick: () => { s.teams.splice(i, 1); save(); draw(); } })));
    return h('section.card.outlined.form-card',
      h('div.card-title', icon('groups'), `Teams (${s.teams.length})`),
      h('p.body-m.muted', 'Owners can report injuries for their own team. Make sure their email is also on the Users list.'),
      rows,
      btn('Add team', { variant: 'text', ic: 'add', onclick: () => { s.teams.push({ name: '', color: TEAM_PALETTE[s.teams.length % TEAM_PALETTE.length], owner_email: '' }); save(); draw(); } }));
  }

  function pool() {
    const parsed = parsePlayerTable(s.poolText);
    const ta = h('textarea', { placeholder: SAMPLE, value: s.poolText, oninput: (e) => { s.poolText = e.target.value; save(); preview(); } });
    const fileIn = h('input', { type: 'file', accept: '.csv,.tsv,.txt', hidden: true, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; s.poolText = await f.text(); save(); draw(); } });
    const prev = h('div');
    function preview() {
      const p = parsePlayerTable(s.poolText);
      fill(prev, p.length ? h('div.table-wrap.mt16', h('table.table',
        h('thead', h('tr', ['Player', 'Team', 'Role', 'Origin', 'Category'].map((x) => h('th', x)))),
        h('tbody', p.slice(0, 6).map((r) => h('tr', [r.name, r.team_label, r.role, r.origin, r.category].map((x) => h('td', x || '—'))))),
      ), p.length > 6 ? h('div.body-s.muted.pad8', `…and ${p.length - 6} more`) : null) : null);
      countEl.textContent = `${p.length} players`;
    }
    const countEl = h('span.badge.primary', `${parsed.length} players`);
    const out = h('section.card.outlined.form-card',
      h('div.card-title', icon('table_view'), 'Player pool', countEl),
      h('p.body-m.muted', 'Paste straight from Excel or Google Sheets, or upload a CSV. Columns: Name, Team, Role, Origin (Capped / Uncapped / Overseas), Category (auction set). A header row is optional. You can add more players later.'),
      field('Players', ta),
      h('div.row-actions', btn('Upload CSV', { variant: 'outlined', ic: 'upload', onclick: () => fileIn.click() }), fileIn,
        btn('Paste example', { variant: 'text', ic: 'content_paste', onclick: () => { s.poolText = SAMPLE; save(); draw(); } })),
      prev);
    preview();
    return out;
  }

  function rules() {
    const kind = select(RULE_KINDS, RULE_KINDS[0]);
    const type = select(['Min', 'Max'], 'Min');
    const count = input({ type: 'number', min: 0, value: 1, style: { width: '80px' } });
    return h('section.card.outlined.form-card',
      h('div.card-title', icon('rule'), 'Squad rules (optional)'),
      h('p.body-m.muted', 'Shown live during the auction, green when a team meets the rule. You can change them later.'),
      h('div.chip-set', s.rules.map((r, i) => h('span.chip.input-chip', `${r.type} ${r.count} ${r.kind}`, iconBtn('close', { cls: 'sm', title: 'Remove', onclick: () => { s.rules.splice(i, 1); save(); draw(); } })))),
      h('div.rule-add', h('div.field.dense', type), h('div.field.dense', count), h('div.field.dense.grow', kind),
        btn('Add', { variant: 'tonal', ic: 'add', onclick: () => { s.rules.push({ type: type.value, count: Number(count.value) || 0, kind: kind.value }); save(); draw(); } })));
  }

  async function create(e) {
    const players = parsePlayerTable(s.poolText);
    if (!s.name.trim()) return snack('Give the tournament a name');
    if (s.teams.some((t) => !t.name.trim())) return snack('Every team needs a name');
    e.currentTarget.disabled = true;
    try {
      const { id } = await api.createEvent({ name: s.name, kind: s.kind, format: s.format, budget: Number(s.budget), max_players: Number(s.max_players), draft_snake: s.draft_snake, teams: s.teams, players, squad_rules: s.rules });
      localStorage.removeItem(KEY);
      location.hash = `#/e/${id}`;
    } catch (err) { snack(err.message); e.currentTarget.disabled = false; }
  }

  function draw() {
    fill(main, basics(), teams(), pool(), rules(),
      h('div.bottom-actions', btn('Discard', { variant: 'text', onclick: () => { localStorage.removeItem(KEY); location.hash = '#/'; } }), btn('Create event', { ic: 'check', cls: 'lg', onclick: create })));
  }
  draw();
}
