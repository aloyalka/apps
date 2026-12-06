-- Already applied to the live database. Kept for reference / local testing.
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS locations (id TEXT PRIMARY KEY, name TEXT NOT NULL, photos TEXT NOT NULL DEFAULT '[]', sort REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, location_id TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS items_loc ON items(location_id);
CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, created_at INTEGER NOT NULL DEFAULT 0);
