// Injury replacements.
// Reporting closes the injured player's stint at time T and opens a new stint for the
// replacement starting at T. Matches that start before T score for the injured player,
// matches that start at or after T score for the replacement. Moving T later or earlier
// moves both ends together.
import { json, body, fail, num, now, str } from '../http.js';
import { first, run, log, touch, notify } from '../db.js';
import { isAdmin } from '../auth.js';
import { loadEvent } from './events.js';

function canManage(user, team) {
  return isAdmin(user) || (team.owner_email && team.owner_email.toLowerCase() === user.email);
}

async function loadInjury(env, eventId, iid) {
  const inj = await first(env, 'SELECT * FROM injuries WHERE id = ? AND event_id = ?', iid, eventId);
  if (!inj) fail(404, 'Injury not found');
  return inj;
}

export function injuryRoutes(r) {
  r.add('POST', '/api/events/:id/injuries', async ({ env, ctx, user, req, params }) => {
    const ev = await loadEvent(env, params.id);
    const b = await body(req);
    const team = await first(env, 'SELECT * FROM teams WHERE id = ? AND event_id = ?', b.team_id, ev.id);
    if (!team) fail(400, 'Pick a team');
    if (!canManage(user, team)) fail(403, 'Only an admin or this team\'s owner can report an injury');
    const at = b.at ? num(b.at, 'Time', { min: 0 }) : now();

    const out = await first(env, 'SELECT * FROM players WHERE id = ? AND event_id = ?', b.out_player_id, ev.id);
    if (!out) fail(400, 'Pick the injured player');
    const stint = await first(env, 'SELECT * FROM stints WHERE player_id = ? AND team_id = ? AND end_at IS NULL', out.id, team.id);
    if (!stint) fail(400, `${out.name} is not currently on ${team.name}`);
    if (at <= stint.start_at) fail(400, 'The injury time must be after this player joined the team');

    // Replacement: an unsold/available player from the pool, or a new player added now.
    let inPlayer;
    if (b.in_player_id) {
      inPlayer = await first(env, 'SELECT * FROM players WHERE id = ? AND event_id = ?', b.in_player_id, ev.id);
      if (!inPlayer) fail(400, 'Replacement not found');
      if (inPlayer.status === 'sold') fail(400, `${inPlayer.name} is already on a team`);
    } else if (b.new_player) {
      const np = b.new_player;
      const res = await run(env, "INSERT INTO players (event_id, name, team_label, role, origin, ext_id, ext_name, status, added_later) VALUES (?, ?, ?, ?, ?, ?, ?, 'unsold', 1)",
        ev.id, str(np.name, 'Replacement name', { max: 80 }), str(np.team_label, 'team', { optional: true }), str(np.role, 'role', { optional: true }),
        str(np.origin, 'origin', { optional: true }), np.ext_id || null, np.ext_name || null);
      inPlayer = await first(env, 'SELECT * FROM players WHERE id = ?', res.meta.last_row_id);
    } else fail(400, 'Pick a replacement player');

    const ins = await run(env, 'INSERT INTO injuries (event_id, team_id, out_player_id, in_player_id, at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ev.id, team.id, out.id, inPlayer.id, at, str(b.note, 'note', { optional: true, max: 200 }), user.email, now());
    const iid = ins.meta.last_row_id;
    await run(env, 'UPDATE stints SET end_at = ? WHERE id = ?', at, stint.id);
    await run(env, "INSERT INTO stints (event_id, team_id, player_id, start_at, end_at, kind, injury_id) VALUES (?, ?, ?, ?, NULL, 'replacement', ?)", ev.id, team.id, inPlayer.id, at, iid);
    await run(env, "UPDATE players SET status = 'sold', team_id = ?, price = 0, sold_at = ? WHERE id = ?", team.id, now(), inPlayer.id);
    await log(env, ev.id, user.email, 'injury', { team: team.name, out: out.name, in: inPlayer.name, at });
    await touch(env, ev.id);
    notify(env, ctx, ev.id, 'points');
    return json({ ok: true, id: iid });
  });

  // Change the injury time: moves the injured player's end and the replacement's start together.
  r.add('PATCH', '/api/events/:id/injuries/:iid', async ({ env, ctx, user, req, params }) => {
    const inj = await loadInjury(env, params.id, params.iid);
    const team = await first(env, 'SELECT * FROM teams WHERE id = ?', inj.team_id);
    if (!canManage(user, team)) fail(403, 'Only an admin or this team\'s owner can change this');
    const b = await body(req);
    const at = num(b.at, 'Time', { min: 0 });
    const outStint = await first(env, 'SELECT * FROM stints WHERE player_id = ? AND team_id = ? AND end_at = ?', inj.out_player_id, inj.team_id, inj.at);
    const inStint = await first(env, 'SELECT * FROM stints WHERE injury_id = ?', inj.id);
    if (!outStint || !inStint) fail(409, 'This replacement has changed since. Refresh and try again.');
    if (at <= outStint.start_at) fail(400, 'The injury time must be after the injured player joined the team');
    if (inStint.end_at !== null && at >= inStint.end_at) fail(400, 'The replacement was later replaced too; the time must be before that');
    await run(env, 'UPDATE stints SET end_at = ? WHERE id = ?', at, outStint.id);
    await run(env, 'UPDATE stints SET start_at = ? WHERE id = ?', at, inStint.id);
    await run(env, 'UPDATE injuries SET at = ?, note = COALESCE(?, note) WHERE id = ?', at, b.note ?? null, inj.id);
    await log(env, params.id, user.email, 'injury time changed', { at });
    notify(env, ctx, params.id, 'points');
    return json({ ok: true });
  });

  // Undo a replacement: the injured player is back, the replacement returns to the unsold list.
  r.add('DELETE', '/api/events/:id/injuries/:iid', async ({ env, ctx, user, params }) => {
    const inj = await loadInjury(env, params.id, params.iid);
    const team = await first(env, 'SELECT * FROM teams WHERE id = ?', inj.team_id);
    if (!canManage(user, team)) fail(403, 'Only an admin or this team\'s owner can undo this');
    const inStint = await first(env, 'SELECT * FROM stints WHERE injury_id = ?', inj.id);
    if (inStint && inStint.end_at !== null) fail(400, 'Undo the later replacement of this player first');
    await run(env, 'DELETE FROM stints WHERE injury_id = ?', inj.id);
    await run(env, 'UPDATE stints SET end_at = NULL WHERE player_id = ? AND team_id = ? AND end_at = ?', inj.out_player_id, inj.team_id, inj.at);
    await run(env, "UPDATE players SET status = 'unsold', team_id = NULL, price = NULL, sold_at = NULL WHERE id = ?", inj.in_player_id);
    await run(env, 'DELETE FROM injuries WHERE id = ?', inj.id);
    await log(env, params.id, user.email, 'injury undone', {});
    notify(env, ctx, params.id, 'points');
    return json({ ok: true });
  });
}
