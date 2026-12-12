# Cricket Auction (web)

Auction or draft for a cricket tournament, then season-long fantasy points for every team. Rebuilt from the old Lovable app.

## How it's put together
- `src/` is the Cloudflare Worker (API, logic, data). `public/` is the UI. They only talk through `/api/*`.
  - `src/scoring/engine.js` scores one player's match from raw stats plus the event's rules (pure, tested in `test/`).
  - `src/scoring/presets.js` holds the Dream11 T20 / ODI / Test / Classic starting rule sets.
  - `src/providers/cricketdata.js` is the only file that knows about CricketData.org. To switch provider, write another file with the same four functions.
  - `src/sync.js` runs every 10 minutes (cron). It fetches the fixture list every 6 hours, and scorecards only for matches that have started and aren't final. A daily cap (`API_DAILY_LIMIT`) stops it overspending the plan.
  - `src/room.js` is a Durable Object per event that pushes live updates to every open screen.
  - Points are never stored. They're worked out from raw stats on every read, so changing a rule re-scores the whole season.
- UI: `public/css/m3.css` (Material 3 tokens + components) and `public/js/ui/` (screens) handle the look. `public/js/core/` (API client, store, pure helpers) has no DOM code. To restyle or rebuild the UI, replace `css/` and `ui/` and keep `core/`.

## Injury replacements
Each player's time on a team is a *stint* (start, end). Reporting an injury at time T ends the injured player's stint at T and starts the replacement's at T. A match counts for whoever held the slot when it **started**. Changing T moves both ends together. Undoing a replacement restores the original player.

## Data
D1 database `auction` (tables are created automatically on first request): users, events, teams, players, stints, injuries, matches, perf (raw per-player stats per match), adjustments, activity, meta (API key, daily API counter, cached squads).

## One-time setup
1. **Deploy**: Cloudflare dashboard → Workers & Pages → Create → Import a repository → `aloyalka/apps`. Worker name `auction`, root directory `web/auction`, deploy command `npx wrangler deploy`. After that, every push to `main` that touches this folder deploys it.
2. **Login (Cloudflare Access)**: Worker `auction` → Settings → Domains & Routes → workers.dev → *Enable Cloudflare Access*. In Zero Trust → Access → Applications → the new app:
   - Policy: *Allow*, Include *Everyone* (the app's own Users list decides who gets in), with login method *One-time PIN*.
   - Copy the *Application Audience (AUD) Tag*.
   - Then Worker → Settings → Variables: add `ACCESS_TEAM` (your team name, the part before `.cloudflareaccess.com`) and `ACCESS_AUD` (the tag).
   The app refuses all requests until both are set.
3. **Cricket data**: sign up at cricketdata.org, then in the app open ⋮ → Cricket data settings and paste the API key (or add it as the secret `CRICKETDATA_KEY`). On a paid plan, raise `API_DAILY_LIMIT`.

`ADMIN_EMAILS` (in `wrangler.toml`) become admins on first sign-in; they add everyone else from Users & access.

## Local development
`echo 'DEV_EMAIL="you@example.com"' > .dev.vars && npm install && npx wrangler dev`, then open http://localhost:8787. `npm test` runs the scoring tests.
