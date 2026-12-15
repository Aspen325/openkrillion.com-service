-- Keep legacy manual entries separate. Only server-scored runs can be ranked.
CREATE TABLE IF NOT EXISTS verified_scores (
  id INTEGER PRIMARY KEY,
  run_id TEXT NOT NULL UNIQUE REFERENCES runs(id),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 20),
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 700)
);
CREATE INDEX IF NOT EXISTS verified_scores_order ON verified_scores(score DESC, id ASC);
