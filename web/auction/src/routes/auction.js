// Auction and draft actions. Only admins run the room; everyone else watches live.
import { json, body, fail, num, now } from '../http.js';
import { all, first, run, log, touch, notify } from '../db.js';
import { requireAdmin } from '../auth.js';
import { loadEvent } from './events.js';

async function teamTotals(env, eventId) {
  const rows = await all(env, `SELECT t.id,
      (SELECT COUNT(*) FROM stints s WHERE s.team_id = t.id AND s.end_at IS NULL) AS size,
      (SELECT COALESCE(SUM(p.price), 0) FROM players p WHERE p.team_id = t.id AND p.status = 'sold') AS spent
    FROM teams t WHERE t.event_id = ?`, eventId);
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}

async function checkRoom(env, ev, teamId, price, ignorePlayer = null) {
  const team = await first(env, 'SELECT * FROM teams WHERE id = ? AND event_id = ?', teamId, ev.id);
  if (!team) fail(400, 'Pick a team');
  const totals = (await teamTotals(env, ev.id))[team.id];
  let size = totals.size, spent = totals.spent;
  if (ignorePlayer && ignorePlayer.team_id === team.id && ignorePlayer.status === 'sold') { size -= 1; spent -= ignorePlayer.price || 0; }
  if (size >= ev.max_players) fail(400, `${team.name} already has a full squad of ${ev.max_players}`);
  if (ev.kind === 'auction' && ev.budget !== null && spent + price > ev.budget + 1e-9) {
    fail(400, `${team.name} only has ${(ev.budget - spent).toFixed(2)} left`);
  }
  return team;
}

async function pickNext(env, ev, pool) {
  let sql = 'SELECT id FROM players WHERE event_id = ? AND status = ?';
  const args = [ev.id, pool === 'unsold' ? 'unsold' : 'available'];
  if (pool && pool !== 'all' && pool !== 'unsold') { sql += ' AND LOWER(category) = LOWER(?)'; args.push(pool); }
  const ids = await all(env, sql, ...args);
  const next = ids.length ? ids[Math.floor(Math.random() * ids.length)].id : null;
  await run(env, 'UPDATE events SET current_player_id = ?, current_pool = ?, updated_at = ? WHERE id = ?', next, pool || 'all', now(), ev.id);
  return next;
}

async function assign(env, ev, player, team, price, kind) {
  const pick = await first(env, "SELECT COUNT(*) c FROM players WHERE event_id = ? AND status = 'sold'", ev.id);
  await run(env, "UPDATE players SET status = 'sold', team_id = ?, price = ?, sold_at = ?, pick_no = ? WHERE id = ?", team.id, price, now(), pick.c + 1, player.id);
  await run(env, 'INSERT INTO stints (event_id, team_id, player_id, start_at, end_at, kind) VALUES (?, ?, ?, 0, NULL, ?)', ev.id, team.id, player.id, kind);
}

async function unassign(env, player, toStatus) {
  const injury = await first(env, 'SELECT id FROM injuries WHERE out_player_id = ? OR in_player_id = ?', player.id, player.id);
  if (injury) fail(400, 'This player is part of an injury replacement. Undo that first on the Points tab.');
  await run(env, 'DELETE FROM stints WHERE player_id = ?', player.id);
  await run(env, 'UPDATE players SET status = ?, team_id = NULL, price = NULL, sold_at = NULL, pick_no = NULL WHERE id = ?', toStatus, player.id);
}

async function getPlayer(env, ev, id) {
  const p = await first(env, 'SELECT * FROM players WHERE id = ? AND event_id = ?', id, ev.id);
  if (!p) fail(404, 'Player not found');
  return p;
}

// Current pick in a draft: order by draft_pos, reversed on odd rounds if snake.
export function draftTurn(teams, picksMade, snake) {
  const order = [...teams].sort((a, b) => (a.draft_pos ?? 99) - (b.draft_pos ?? 99));
  if (!order.length) return null;
  const round = Math.floor(picksMade / order.length);
  const idx = picksMade % order.length;
  const list = snake && round % 2 === 1 ? [...order].reverse() : order;
  return { team: list[idx], round: round + 1, pickInRound: idx + 1 };
}

export function auctionRoutes(r) {
  r.add('POST', '/api/events/:id/auction', async ({ env, ctx, user, req, params }) => {
    requireAdmin(user);
    const ev = await loadEvent(env, params.id);
    const b = await body(req);
    let result = {};

    switch (b.action) {
      case 'next': {
        result.current = await pickNext(env, ev, b.pool || ev.current_pool || 'all');
        break;
      }
      case 'sell': {
        const p = await getPlayer(env, ev, b.player_id);
        if (p.status === 'sold') fail(400, `${p.name} is already sold`);
        const price = ev.kind === 'auction' ? num(b.price, 'Price', { min: 0 }) : 0;
        const team = await checkRoom(env, ev, b.team_id, price);
        await assign(env, ev, p, team, price, ev.kind === 'draft' ? 'draft' : 'auction');
        await log(env, ev.id, user.email, 'sold', { player_id: p.id, player: p.name, team_id: team.id, team: team.name, price, prev: p.status });
        if (ev.current_player_id === p.id) result.current = await pickNext(env, ev, ev.current_pool);
        break;
      }
      case 'pass': {
        const p = await getPlayer(env, ev, b.player_id);
        if (p.status === 'sold') fail(400, `${p.name} is already sold`);
        await run(env, "UPDATE players SET status = 'unsold' WHERE id = ?", p.id);
        await log(env, ev.id, user.email, 'unsold', { player_id: p.id, player: p.name, prev: p.status });
        if (ev.current_player_id === p.id) result.current = await pickNext(env, ev, ev.current_pool);
        break;
      }
      case 'undo': {
        const last = await first(env, `SELECT * FROM activity WHERE event_id = ? AND action IN ('sold', 'unsold') ORDER BY id DESC LIMIT 1`, ev.id);
        if (!last) fail(400, 'Nothing to undo');
        const d = JSON.parse(last.details || '{}');
        const p = await getPlayer(env, ev, d.player_id);
        if (last.action === 'sold') await unassign(env, p, d.prev || 'available');
        else await run(env, 'UPDATE players SET status = ? WHERE id = ?', d.prev || 'available', p.id);
        await run(env, "UPDATE activity SET action = action || ' (undone)' WHERE id = ?", last.id);
        await run(env, 'UPDATE events SET current_player_id = ? WHERE id = ?', p.id, ev.id);
        await log(env, ev.id, user.email, 'undo', { player: p.name });
        result.current = p.id;
        break;
      }
      case 'edit': {
        const p = await getPlayer(env, ev, b.player_id);
        if (p.status !== 'sold') fail(400, 'Only sold players can be edited');
        const price = ev.kind === 'auction' ? num(b.price, 'Price', { min: 0 }) : 0;
        const team = await checkRoom(env, ev, b.team_id, price, p);
        await run(env, 'UPDATE players SET team_id = ?, price = ? WHERE id = ?', team.id, price, p.id);
        await run(env, 'UPDATE stints SET team_id = ? WHERE player_id = ? AND injury_id IS NULL', team.id, p.id);
        await log(env, ev.id, user.email, 'edited', { player: p.name, team: team.name, price });
        break;
      }
      case 'release': {
        const p = await getPlayer(env, ev, b.player_id);
        if (p.status !== 'sold') fail(400, 'Player is not on a team');
        await unassign(env, p, 'unsold');
        await log(env, ev.id, user.email, 'released', { player: p.name });
        break;
      }
      case 'draft_order': {
        const ids = Array.isArray(b.team_ids) ? b.team_ids : [];
        await env.DB.batch(ids.map((tid, i) => env.DB.prepare('UPDATE teams SET draft_pos = ? WHERE id = ? AND event_id = ?').bind(i + 1, tid, ev.id)));
        await log(env, ev.id, user.email, 'draft order', {});
        break;
      }
      case 'draft_pick': {
        if (ev.kind !== 'draft') fail(400, 'Not a draft');
        const p = await getPlayer(env, ev, b.player_id);
        if (p.status === 'sold') fail(400, `${p.name} is already picked`);
        const teams = await all(env, 'SELECT * FROM teams WHERE event_id = ?', ev.id);
        const picks = await first(env, "SELECT COUNT(*) c FROM stints WHERE event_id = ? AND kind = 'draft'", ev.id);
        const turn = draftTurn(teams, picks.c, !!ev.draft_snake);
        const team = await checkRoom(env, ev, b.team_id || turn.team.id, 0);
        await assign(env, ev, p, team, 0, 'draft');
        await log(env, ev.id, user.email, 'sold', { player_id: p.id, player: p.name, team_id: team.id, team: team.name, price: 0, prev: p.status, round: turn.round });
        break;
      }
      default: fail(400, 'Unknown action');
    }
    await touch(env, ev.id);
    notify(env, ctx, ev.id);
    return json({ ok: true, ...result });
  });
}
