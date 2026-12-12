import { api } from '../../core/api.js';
import { h, icon, btn, field, input, badge, spinner, fill } from '../m3.js';
import { topBar, act } from './common.js';

export async function appSettingsView(mount, ctx) {
  if (!ctx.admin) { location.hash = '#/'; return; }
  mount.append(topBar({ title: 'Cricket data settings', back: '#/' }));
  const main = h('main.container.narrow', spinner());
  mount.append(main);

  async function draw() {
    const s = await api.settings();
    const key = input({ type: 'password', placeholder: s.hasKey ? '•••••••• (saved)' : 'Paste your API key', autocomplete: 'off' });
    fill(main, 
      h('section.card.outlined.form-card',
        h('div.card-title', icon('key'), 'CricketData.org API key', s.hasKey ? badge('Saved', 'primary') : badge('Missing', 'error')),
        h('p.body-m.muted', 'Live scores and fixtures come from CricketData.org. Sign up there (free plan: 100 calls a day), copy the API key from your dashboard and paste it here.'),
        s.keyFromEnv ? h('p.body-m', 'The key is set as a Cloudflare secret (CRICKETDATA_KEY), which takes priority over this box.') : null,
        field('API key', key),
        h('div.row-actions', btn('Save key', { ic: 'check', onclick: async () => { if (await act(() => api.saveSettings({ cricketdata_key: key.value }), 'Key saved')) draw(); } }),
          h('a.btn.text.ripple', { href: 'https://cricketdata.org/', target: '_blank', rel: 'noopener' }, 'Open CricketData.org'))),
      h('section.card.outlined.form-card.mt16',
        h('div.card-title', icon('query_stats'), 'Usage today'),
        h('div.usage', h('div.headline-m', `${s.hitsToday}`), h('div.body-m.muted', `of ${s.limit} calls (resets at 05:30 IST)`)),
        h('div.meter', h('div', { style: { width: Math.min(100, (s.hitsToday / s.limit) * 100) + '%' } })),
        h('p.body-s.muted', 'The app checks for scores every 10 minutes, and only calls the API while a match is on: about 25 calls per match. Change the daily cap with the API_DAILY_LIMIT variable in Cloudflare if you upgrade your plan.')),
      h('section.card.outlined.form-card.mt16',
        h('div.card-title', icon('admin_panel_settings'), 'Login protection'),
        s.accessOn ? h('div.list-item.compact', icon('check_circle', 'ok'), h('div.content', 'Cloudflare Access is on. Only emails on the Users list can get in.'))
          : h('div.banner.warn', icon('warning'), 'Cloudflare Access is not set up. See the README for the 3-minute setup.')));
  }
  await draw();
}
