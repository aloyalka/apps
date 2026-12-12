// Cricket Auction — Cloudflare Worker entry.
// /api/*  -> JSON API (this file + routes/)
// else    -> static UI from public/ (single-page app)
import { Router, json, HttpError } from './http.js';
import { ensureSchema } from './db.js';
import { identify } from './auth.js';
import { userRoutes } from './routes/users.js';
import { eventRoutes } from './routes/events.js';
import { auctionRoutes } from './routes/auction.js';
import { injuryRoutes } from './routes/injuries.js';
import { pointsRoutes } from './routes/points.js';
import { dataRoutes } from './routes/data.js';
import { syncAll } from './sync.js';
export { EventRoom } from './room.js';

const router = new Router();
userRoutes(router);
eventRoutes(router);
auctionRoutes(router);
injuryRoutes(router);
pointsRoutes(router);
dataRoutes(router);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      await ensureSchema(env);
      const user = await identify(req, env);

      // Live updates: hand the WebSocket to this event's room.
      const live = url.pathname.match(/^\/api\/events\/([^/]+)\/live$/);
      if (live && req.headers.get('Upgrade') === 'websocket') {
        return env.ROOM.get(env.ROOM.idFromName(live[1])).fetch(req);
      }

      const m = router.match(req.method, url.pathname);
      if (!m) return json({ error: 'Not found' }, 404);
      return await m.handler({ req, env, ctx, url, user, params: m.params });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Something went wrong: ' + (e.message || e) }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    await ensureSchema(env);
    const report = await syncAll(env, ctx);
    console.log('sync', JSON.stringify(report));
  },
};
