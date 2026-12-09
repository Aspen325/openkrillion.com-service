CREATE TABLE IF NOT EXISTS party_rating_results (match_id TEXT NOT NULL, player TEXT NOT NULL, delta INTEGER NOT NULL, placement INTEGER NOT NULL, played_at INTEGER NOT NULL, PRIMARY KEY(match_id,player));
CREATE INDEX IF NOT EXISTS party_rating_player ON party_rating_results(player,played_at);
