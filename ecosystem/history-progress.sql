CREATE TABLE IF NOT EXISTS ecosystem_history_progress (
 head TEXT PRIMARY KEY,
 version INTEGER NOT NULL CHECK(version>=0),
 state_json TEXT NOT NULL CHECK(json_valid(state_json))
);

CREATE TABLE IF NOT EXISTS ecosystem_gcc_progress (
 lane TEXT PRIMARY KEY CHECK(lane IN ('fixed','auction','closed')),
 version INTEGER NOT NULL CHECK(version>=0),
 state_json TEXT NOT NULL CHECK(json_valid(state_json))
);
