# Home Inventory (web)

Shared family inventory of what's stored where at home (cupboards, attic…), with photos and tappable dots.

- Cloudflare Worker (`src/index.js`) serves `public/index.html` and a small API.
- Data lives in the Cloudflare D1 database `home-inventory` (locations, items, photos). The family password is stored only as a PBKDF2 hash in its `settings` table.
- Cloudflare Workers Builds deploys this folder automatically on every push to `main` (root directory: `web/home-inventory`).

Live at the Worker `home-inventory` (workers.dev).
