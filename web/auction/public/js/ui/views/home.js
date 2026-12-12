import { api } from '../../core/api.js';
import { ago } from '../../core/logic.js';
import { h, icon, btn, badge, empty, spinner, fill } from '../m3.js';
import { topBar, themeToggle, accountMenu } from './common.js';

export async function homeView(mount, ctx) {
  mount.append(topBar({ title: 'Cricket Auction', actions: [themeToggle(), accountMenu(ctx)] }));
  const body = h('main.container', spinner());
  mount.append(body);
  const events = await api.events();

  const live = events.filter((e) => e.status !== 'done');
  const done = events.filter((e) => e.status === 'done');
  const card = (e) => h('a.card.elevated.clickable.ripple.event-card', { href: `#/e/${e.id}` },
    h('div.ec-top',
      h('div.ec-icon', icon(e.kind === 'draft' ? 'list' : 'gavel')),
      h('div.ec-main',
        h('div.title-m', e.name),
        h('div.body-m.muted', `${e.teams} teams · ${e.sold}/${e.players} players picked`)),
      icon('chevron_right', 'muted')),
    h('div.chip-row',
      badge(e.kind === 'draft' ? 'Draft' : 'Auction', 'primary'),
      badge(e.format.toUpperCase()),
      e.series_name ? badge(e.series_name, 'tertiary') : badge('No tournament linked'),
      h('span.body-s.muted', { style: { marginLeft: 'auto' } }, `Updated ${ago(e.updated_at)}`)));

  fill(body, 
    h('div.hero',
      h('div.headline-s', `Hi${ctx.me.name ? ' ' + ctx.me.name : ''} 👋`),
      h('div.body-l.muted', 'Run an auction or draft, then follow every team\'s fantasy points through the season.')),
    events.length ? null : empty('sports_cricket', 'No events yet', ctx.admin && btn('Create your first event', { ic: 'add', onclick: () => (location.hash = '#/new') })),
    live.length ? h('section', h('h2.section-title', 'Active'), h('div.grid-cards', live.map(card))) : null,
    done.length ? h('section', h('h2.section-title', 'Completed'), h('div.grid-cards', done.map(card))) : null,
  );
  if (ctx.admin) mount.append(h('button.fab.ripple', { onclick: () => (location.hash = '#/new') }, icon('add'), 'New event'));
}
