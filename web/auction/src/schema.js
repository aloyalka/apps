// Database tables. Created automatically on first request (CREATE IF NOT EXISTS),
// so a fresh D1 database needs no manual setup. Times are milliseconds since epoch.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  name TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  added_by TEXT,
  added_at INTEGER
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'auction',
  budget REAL,
  max_players INTEGER NOT NULL DEFAULT 15,
  status TEXT NOT NULL DEFAULT 'live',
  squad_rules TEXT NOT NULL DEFAULT '[]',
  scoring TEXT,
  scoring_preset TEXT,
  format TEXT NOT NULL DEFAULT 't20',
  series_id TEXT,
  series_name TEXT,
  draft_snake INTEGER NOT NULL DEFAULT 1,
  current_player_id INTEGER,
  current_pool TEXT,
  created_by TEXT,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  owner_email TEXT,
  draft_pos INTEGER
);
CREATE INDEX IF NOT EXISTS teams_event ON teams(event_id);
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  name TEXT NOT NULL,
  team_label TEXT,
  origin TEXT,
  category TEXT,
  role TEXT,
  ext_id TEXT,
  ext_name TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  price REAL,
  team_id INTEGER,
  sold_at INTEGER,
  pick_no INTEGER,
  added_later INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS players_event ON players(event_id);
CREATE TABLE IF NOT EXISTS stints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  team_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  start_at INTEGER NOT NULL DEFAULT 0,
  end_at INTEGER,
  kind TEXT NOT NULL DEFAULT 'auction',
  injury_id INTEGER
);
CREATE INDEX IF NOT EXISTS stints_event ON stints(event_id);
CREATE TABLE IF NOT EXISTS injuries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  team_id INTEGER NOT NULL,
  out_player_id INTEGER NOT NULL,
  in_player_id INTEGER NOT NULL,
  at INTEGER NOT NULL,
  note TEXT,
  created_by TEXT,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  name TEXT,
  start_at INTEGER,
  status TEXT NOT NULL DEFAULT 'upcoming',
  result TEXT,
  last_sync INTEGER,
  final INTEGER NOT NULL DEFAULT 0,
  UNIQUE(event_id, ext_id)
);
CREATE TABLE IF NOT EXISTS perf (
  event_id TEXT NOT NULL,
  match_id INTEGER NOT NULL,
  ext_player_id TEXT NOT NULL,
  name TEXT,
  stats TEXT NOT NULL,
  PRIMARY KEY (event_id, match_id, ext_player_id)
);
CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  match_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  pts REAL NOT NULL,
  note TEXT,
  created_by TEXT,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  email TEXT,
  action TEXT NOT NULL,
  details TEXT
);
CREATE INDEX IF NOT EXISTS activity_event ON activity(event_id, id);
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);
`;
