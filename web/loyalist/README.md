# Loyalist (server)

Cloudflare Worker behind the Loyalist Android app (`apps/loyalist`).

- Cron every minute: refreshes the NBA schedule (API-Sports `v2.nba.api-sports.io`), polls live games and player box scores, decides which moments happened, and pushes alerts to phones with Firebase Cloud Messaging (HTTP v1, service-account JWT).
- D1 database `loyalist`: devices (settings JSON per phone), teams, players, games, pstats, standings, sent (one alert per device/game/kind), held (quiet-hours digest), meta.
- Secrets: `API_SPORTS_KEY`, `FCM_SERVICE_ACCOUNT` (whole service-account JSON), `ADMIN_KEY`. Var `PLAN` = `free` | `pro` sets polling speed.
- Firebase client config for the app is stored in D1 `meta` row `firebase_client`.
- Admin: `/admin/setup?key=…` (teams, rosters, schedule, standings), `/admin/status?key=…`, `/admin/run?key=…`.
- Cloudflare Workers Builds deploys this folder on push to `main` (root directory: `web/loyalist`).
