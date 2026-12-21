-- Zodiac Ludo D1 initial schema (docs/33-data-persistence.md, ADR-0005, ADR-0008).
-- v1.1 tables: matches, match_players, match_events.
-- v1.2-ready tables: accounts, leaderboard, pair_history, reports.
-- Additive-only migration rule: never rename or drop columns in-place.

CREATE TABLE IF NOT EXISTS matches (
  id                TEXT PRIMARY KEY,
  room_code         TEXT NOT NULL,
  dice_mode         INTEGER NOT NULL,
  rules_version     TEXT NOT NULL,
  started_at        INTEGER NOT NULL,
  ended_at          INTEGER,
  reason            TEXT,
  human_winner_seat INTEGER,
  ranking_eligible  INTEGER NOT NULL DEFAULT 0,
  replay_expires_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_matches_ended ON matches(ended_at);

CREATE TABLE IF NOT EXISTS match_players (
  match_id        TEXT NOT NULL,
  seat            INTEGER NOT NULL,
  account_id      TEXT,
  seat_type       TEXT NOT NULL,
  controller      TEXT NOT NULL,
  human_status    TEXT,
  completed       INTEGER NOT NULL,
  progress_points INTEGER NOT NULL,
  rank            INTEGER,
  tied_rank       INTEGER,
  points_earned   INTEGER,
  PRIMARY KEY (match_id, seat)
);
CREATE INDEX IF NOT EXISTS idx_mp_account ON match_players(account_id);

CREATE TABLE IF NOT EXISTS match_events (
  match_id TEXT NOT NULL,
  seq      INTEGER NOT NULL,
  type     TEXT NOT NULL,
  at       INTEGER NOT NULL,
  v        INTEGER NOT NULL,
  actor    TEXT NOT NULL,
  payload  TEXT NOT NULL,
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS accounts (
  id           TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  provider_sub TEXT NOT NULL,
  display_name TEXT NOT NULL,
  mascot       TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  deleted_at   INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_provider ON accounts(provider, provider_sub);

CREATE TABLE IF NOT EXISTS leaderboard (
  account_id TEXT PRIMARY KEY,
  points     INTEGER NOT NULL,
  games      INTEGER NOT NULL,
  wins       INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lb_points ON leaderboard(points DESC);

CREATE TABLE IF NOT EXISTS pair_history (
  season_week TEXT NOT NULL,
  account_a   TEXT NOT NULL,
  account_b   TEXT NOT NULL,
  rated_games INTEGER NOT NULL,
  PRIMARY KEY (season_week, account_a, account_b)
);

CREATE TABLE IF NOT EXISTS reports (
  id           TEXT PRIMARY KEY,
  reporter_id  TEXT,
  target_id    TEXT,
  match_id     TEXT,
  message_seq  INTEGER,
  message_text TEXT,
  category     TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open',
  created_at   INTEGER NOT NULL,
  resolved_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);
