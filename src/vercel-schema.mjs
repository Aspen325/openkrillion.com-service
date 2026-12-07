// Mirrors migrations/0001_initial.sql plus 0002_pause.sql for fresh Turso databases.
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS puzzles (\n  date TEXT PRIMARY KEY,\n  day_number INTEGER NOT NULL,\n  source TEXT NOT NULL,\n  content TEXT NOT NULL,\n  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP\n)",
  "CREATE TABLE IF NOT EXISTS runs (\n  id TEXT PRIMARY KEY,\n  player TEXT NOT NULL,\n  date TEXT NOT NULL,\n  mode TEXT NOT NULL CHECK(mode IN ('daily','practice')),\n  next_round INTEGER NOT NULL DEFAULT 0,\n  round_start INTEGER,\n  paused_at INTEGER,\n  completed INTEGER NOT NULL DEFAULT 0,\n  created_at INTEGER NOT NULL\n)",
  "CREATE UNIQUE INDEX IF NOT EXISTS one_daily_per_player ON runs(player,date) WHERE mode='daily'",
  "CREATE INDEX IF NOT EXISTS daily_results ON runs(date,mode,completed)",
  "CREATE TABLE IF NOT EXISTS answers (\n  run_id TEXT NOT NULL REFERENCES runs(id),\n  round INTEGER NOT NULL,\n  raw_answer TEXT,\n  answer TEXT,\n  tier TEXT,\n  score INTEGER NOT NULL CHECK(score IN (0,10,15,30,60,85,100)),\n  created_at INTEGER NOT NULL,\n  PRIMARY KEY(run_id,round)\n)",
  "CREATE TABLE IF NOT EXISTS rate_limits (\n  key TEXT NOT NULL,\n  window INTEGER NOT NULL,\n  count INTEGER NOT NULL DEFAULT 1,\n  PRIMARY KEY(key,window)\n)",
  "CREATE TABLE IF NOT EXISTS feedback (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  player TEXT NOT NULL,\n  date TEXT NOT NULL,\n  kind TEXT NOT NULL,\n  text TEXT NOT NULL,\n  created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS ok_schema_v2 (version INTEGER PRIMARY KEY CHECK(version=2))",
  "INSERT OR IGNORE INTO ok_schema_v2(version) VALUES(2)"
];
