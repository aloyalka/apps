// Data layer: every call to the server goes through here. No UI code in this folder.

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function req(method, path, data) {
  const res = await fetch(path, {
    method,
    headers: data !== undefined ? { 'content-type': 'application/json' } : {},
    body: data !== undefined ? JSON.stringify(data) : undefined,
    credentials: 'same-origin',
  });
  let out = null;
  try { out = await res.json(); } catch { /* not json */ }
  if (!res.ok) throw new ApiError(res.status, (out && out.error) || `Request failed (${res.status})`);
  return out;
}

const e = (id) => `/api/events/${encodeURIComponent(id)}`;

export const api = {
  me: () => req('GET', '/api/me'),

  users: () => req('GET', '/api/users'),
  addUsers: (emails, role) => req('POST', '/api/users', { emails, role }),
  setUserRole: (email, role) => req('PATCH', `/api/users/${encodeURIComponent(email)}`, { role }),
  removeUser: (email) => req('DELETE', `/api/users/${encodeURIComponent(email)}`),

  events: () => req('GET', '/api/events'),
  createEvent: (data) => req('POST', '/api/events', data),
  event: (id) => req('GET', e(id)),
  updateEvent: (id, data) => req('PATCH', e(id), data),
  deleteEvent: (id) => req('DELETE', e(id)),
  updateTeam: (id, teamId, data) => req('PATCH', `${e(id)}/teams/${teamId}`, data),
  addPlayers: (id, players) => req('POST', `${e(id)}/players`, { players }),
  updatePlayer: (id, pid, data) => req('PATCH', `${e(id)}/players/${pid}`, data),
  deletePlayer: (id, pid) => req('DELETE', `${e(id)}/players/${pid}`),

  auction: (id, action, data = {}) => req('POST', `${e(id)}/auction`, { action, ...data }),

  reportInjury: (id, data) => req('POST', `${e(id)}/injuries`, data),
  moveInjury: (id, iid, at) => req('PATCH', `${e(id)}/injuries/${iid}`, { at }),
  undoInjury: (id, iid) => req('DELETE', `${e(id)}/injuries/${iid}`),

  points: (id) => req('GET', `${e(id)}/points`),
  playerPoints: (id, pid) => req('GET', `${e(id)}/players/${pid}/points`),
  presets: () => req('GET', '/api/presets'),
  adjust: (id, data) => req('POST', `${e(id)}/adjustments`, data),
  removeAdjustment: (id, aid) => req('DELETE', `${e(id)}/adjustments/${aid}`),

  settings: () => req('GET', '/api/settings'),
  saveSettings: (data) => req('POST', '/api/settings', data),
  searchSeries: (q) => req('GET', `/api/provider/series?q=${encodeURIComponent(q)}`),
  linkSeries: (id, series_id, series_name) => req('POST', `${e(id)}/series`, { series_id, series_name }),
  squad: (id, refresh = false) => req('GET', `${e(id)}/squad${refresh ? '?refresh=1' : ''}`),
  autolink: (id) => req('POST', `${e(id)}/autolink`),
  matches: (id) => req('GET', `${e(id)}/matches`),
  sync: (id) => req('POST', `${e(id)}/sync`),
  resyncMatch: (id, mid) => req('POST', `${e(id)}/matches/${mid}/resync`),
};

// Live updates: calls onMessage whenever the server says this event changed.
// Reconnects automatically; also polls as a fallback in case WebSockets are blocked.
export function liveConnect(eventId, onMessage) {
  let ws, stopped = false, retry = 1000, pingTimer, pollTimer;
  const open = () => {
    if (stopped) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}${e(eventId)}/live`);
    ws.onopen = () => { retry = 1000; pingTimer = setInterval(() => ws.readyState === 1 && ws.send('ping'), 30000); };
    ws.onmessage = (m) => { if (m.data === 'pong') return; try { onMessage(JSON.parse(m.data)); } catch { onMessage({ what: 'event' }); } };
    ws.onclose = () => { clearInterval(pingTimer); if (!stopped) setTimeout(open, retry = Math.min(retry * 2, 30000)); };
  };
  open();
  pollTimer = setInterval(() => { if (!ws || ws.readyState !== 1) onMessage({ what: 'poll' }); }, 20000);
  return () => { stopped = true; clearInterval(pollTimer); clearInterval(pingTimer); try { ws && ws.close(); } catch {} };
}
