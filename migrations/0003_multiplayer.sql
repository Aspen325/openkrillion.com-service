CREATE TABLE IF NOT EXISTS mp_rooms (code TEXT PRIMARY KEY, host TEXT NOT NULL, puzzle TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, starts_at INTEGER);
CREATE INDEX IF NOT EXISTS mp_room_expiry ON mp_rooms(expires_at);
CREATE TABLE IF NOT EXISTS mp_members (code TEXT NOT NULL REFERENCES mp_rooms(code), player TEXT NOT NULL, name TEXT NOT NULL, joined_at INTEGER NOT NULL, PRIMARY KEY(code,player));
CREATE TABLE IF NOT EXISTS mp_answers (code TEXT NOT NULL, player TEXT NOT NULL, round INTEGER NOT NULL CHECK(round BETWEEN 0 AND 6), answer TEXT, tier TEXT, score INTEGER NOT NULL CHECK(score IN (0,10,15,30,60,85,100)), PRIMARY KEY(code,player,round), FOREIGN KEY(code,player) REFERENCES mp_members(code,player));
