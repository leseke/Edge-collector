CREATE TABLE IF NOT EXISTS ecosystem_history_progress (
 head TEXT PRIMARY KEY,
 version INTEGER NOT NULL CHECK(version>=0),
 state_json TEXT NOT NULL CHECK(json_valid(state_json))
);
