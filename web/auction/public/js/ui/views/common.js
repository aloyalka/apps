import { h, icon, iconBtn, menu, snack } from '../m3.js';

export function topBar({ title, subtitle, back, actions = [] }) {
  return h('header.top-bar',
    back ? iconBtn('arrow_back', { title: 'Back', onclick: () => (location.hash = back) }) : h('div.brand', icon('sports_cricket')),
    h('div.title', title, subtitle && h('small', subtitle)),
    actions);
}

export function themeToggle() {
  const dark = document.documentElement.dataset.theme === 'dark';
  return iconBtn(dark ? 'light_mode' : 'dark_mode', {
    title: dark ? 'Light theme' : 'Dark theme',
    onclick: (e) => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next === 'dark' ? 'dark' : '';
      localStorage.setItem('theme', next);
      e.currentTarget.replaceWith(themeToggle());
    },
  });
}

export function accountMenu(ctx) {
  return iconBtn('more_vert', {
    title: 'More',
    onclick: (e) => menu(e.currentTarget, [
      { label: ctx.me.email, ic: 'person', onclick: () => {} },
      ctx.admin && { label: 'Users & access', ic: 'admin_panel_settings', onclick: () => (location.hash = '#/users') },
      ctx.admin && { label: 'Cricket data settings', ic: 'key', onclick: () => (location.hash = '#/settings') },
      { label: 'Sign out', ic: 'block', onclick: () => (location.href = '/cdn-cgi/access/logout') },
    ]),
  });
}

// Runs an async action with error snackbars; returns its result.
export async function act(fn, okMessage) {
  try { const r = await fn(); if (okMessage) snack(okMessage); return r; }
  catch (e) { snack(e.message); return undefined; }
}

export const teamDot = (color, size = 12) => h('span.team-dot', { style: { background: color, width: size + 'px', height: size + 'px' } });
