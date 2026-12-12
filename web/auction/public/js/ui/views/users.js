import { api } from '../../core/api.js';
import { dateTime } from '../../core/logic.js';
import { h, icon, btn, iconBtn, field, input, segmented, badge, avatar, confirmDialog, menu, spinner, fill } from '../m3.js';
import { topBar, act } from './common.js';

export async function usersView(mount, ctx) {
  if (!ctx.admin) { location.hash = '#/'; return; }
  mount.append(topBar({ title: 'Users & access', back: '#/' }));
  const main = h('main.container.narrow', spinner());
  mount.append(main);
  let role = 'member';

  async function draw() {
    const users = await api.users();
    const emails = h('textarea', { placeholder: 'name@gmail.com, another@gmail.com', style: { minHeight: '72px', fontFamily: 'inherit', fontSize: '16px' } });
    fill(main, 
      h('section.card.outlined.form-card',
        h('div.card-title', icon('group_add'), 'Give access'),
        h('p.body-m.muted', 'Only these emails can open the app. They sign in with a one-time code sent to their email. Members can watch everything and report injuries for teams they own; admins can change anything.'),
        field('Emails (one or more)', emails),
        h('div.row-between', segmented([['member', 'Member', 'person'], ['admin', 'Admin', 'admin_panel_settings']], role, (v) => { role = v; draw(); }),
          btn('Add', { ic: 'add', onclick: async () => { const r = await act(() => api.addUsers(emails.value, role)); if (r) draw(); } }))),
      h('section.card.outlined.flush.mt16', h('div.list', users.map((u, i) => [i ? h('hr.divider') : null, h('div.list-item',
        avatar(u.email[0]),
        h('div.content', h('div.headline', u.email), h('div.supporting', u.added_at ? `Added ${dateTime(u.added_at)}${u.added_by && u.added_by !== 'setup' ? ' by ' + u.added_by : ''}` : '')),
        u.role === 'admin' ? badge('Admin', 'primary') : badge('Member'),
        u.email !== ctx.me.email ? iconBtn('more_vert', { title: 'Options', onclick: (e) => menu(e.currentTarget, [
          { label: u.role === 'admin' ? 'Make member' : 'Make admin', ic: 'admin_panel_settings', onclick: async () => { await act(() => api.setUserRole(u.email, u.role === 'admin' ? 'member' : 'admin')); draw(); } },
          { label: 'Remove access', ic: 'block', onclick: async () => { if (await confirmDialog(`Remove ${u.email}?`, 'They won\'t be able to open the app any more.', { ok: 'Remove', danger: true })) { await act(() => api.removeUser(u.email)); draw(); } } },
        ]) }) : h('span.body-s.muted', 'You'))]))));
  }
  await draw();
}
