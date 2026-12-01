CREATE TABLE IF NOT EXISTS ecosystem_job_lease (
 scope TEXT NOT NULL,
 job_id TEXT NOT NULL,
 token TEXT NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>=0),
 completed_at INTEGER,
 PRIMARY KEY(scope,job_id)
);

CREATE TABLE IF NOT EXISTS ecosystem_investigation_attempt (
 scope TEXT NOT NULL,
 job_id TEXT NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 3),
 next_at INTEGER NOT NULL CHECK(next_at>=0),
 PRIMARY KEY(scope,job_id),
 FOREIGN KEY(scope,job_id) REFERENCES ecosystem_job_lease(scope,job_id)
);
