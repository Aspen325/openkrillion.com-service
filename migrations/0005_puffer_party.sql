CREATE TABLE IF NOT EXISTS party_rooms (code TEXT PRIMARY KEY, version INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS party_room_expiry ON party_rooms(expires_at);
