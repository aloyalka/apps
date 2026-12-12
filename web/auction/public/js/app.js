// App shell: who am I, and which screen to show for the current #/route.
import { api } from './core/api.js';
import { h, icon, btn, spinner, watchScroll, fill } from './ui/m3.js';
import { homeView } from './ui/views/home.js';
import { setupView } from './ui/views/setup.js';
import { eventView } from './ui/views/event.js';
import { usersView } from './ui/views/users.js';
import { appSettingsView } from './ui/views/app-settings.js';

const root = document.getElementById('app');
const ctx = { me: null, admin: false };
let cleanup = null;

function parse() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return parts;
}

async function render() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  window.scrollTo(0, 0);
  const [a, b, c] = parse();
  const mount = h('div.page');
  fill(root, mount);
  try {
    if (!a) cleanup = await homeView(mount, ctx);
    else if (a === 'new') cleanup = await setupView(mount, ctx);
    else if (a === 'e' && b) cleanup = await eventView(mount, ctx, b, c);
    else if (a === 'users') cleanup = await usersView(mount, ctx);
    else if (a === 'settings') cleanup = await appSettingsView(mount, ctx);
    else location.hash = '#/';
  } catch (e) {
    fill(mount, errorScreen(e));
  }
}

function errorScreen(e) {
  return h('div.center-screen',
    icon(e.status === 403 ? 'block' : 'warning', 'big'),
    h('div.headline-s', e.status === 403 ? 'No access yet' : e.status === 401 ? 'Please sign in' : 'Something went wrong'),
    h('p.body-l.muted', e.message),
    e.status === 401 ? btn('Sign in', { onclick: () => location.reload() }) : btn('Try again', { variant: 'tonal', ic: 'refresh', onclick: render }));
}

async function boot() {
  fill(root, spinner());
  try {
    const me = await api.me();
    ctx.me = me.user; ctx.admin = me.admin;
  } catch (e) {
    fill(root, errorScreen(e));
    return;
  }
  watchScroll();
  addEventListener('hashchange', render);
  render();
}

export const navigate = (hash) => { location.hash = hash; };
boot();
