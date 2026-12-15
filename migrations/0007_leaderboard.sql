CREATE TABLE IF NOT EXISTS leaderboard (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(name)) BETWEEN 1 AND 20),
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 700),
  mode TEXT NOT NULL CHECK(mode IN ('daily','historical')),
  edition TEXT NOT NULL,
  UNIQUE(name, score, mode, edition)
);
CREATE INDEX IF NOT EXISTS leaderboard_order ON leaderboard(score DESC, id ASC);
