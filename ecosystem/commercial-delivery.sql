CREATE TABLE IF NOT EXISTS ecosystem_commercial_delivery (
 scope TEXT NOT NULL,
 event_id TEXT NOT NULL REFERENCES ecosystem_memory(id),
 delivered_at INTEGER NOT NULL CHECK(delivered_at>=0),
 PRIMARY KEY(scope,event_id)
);
