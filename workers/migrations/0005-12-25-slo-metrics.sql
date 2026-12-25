-- Zodiac Ludo D1 SLI samples (DIA-129 / req-ops-004, docs/41).
-- Additive-only migration (docs/33): one aggregated row per 5-minute bucket and room,
-- flushed by RoomDurableObject so command latency / command success / reconnect SLIs
-- are queryable without writing D1 on every WebSocket frame.
-- latency_hist_json stores cumulative counts of frames <= each LATENCY_BOUNDARIES_MS bin.

CREATE TABLE IF NOT EXISTS slo_samples (
  bucket_start        INTEGER NOT NULL,
  room_code           TEXT NOT NULL,
  commands_total      INTEGER NOT NULL DEFAULT 0,
  commands_success    INTEGER NOT NULL DEFAULT 0,
  latency_hist_json   TEXT NOT NULL,
  reconnect_attempts  INTEGER NOT NULL DEFAULT 0,
  reconnect_success   INTEGER NOT NULL DEFAULT 0,
  reconnect_failures  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_start, room_code)
);
CREATE INDEX IF NOT EXISTS idx_slo_samples_bucket ON slo_samples(bucket_start);
