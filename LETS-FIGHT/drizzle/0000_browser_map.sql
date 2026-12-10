CREATE TABLE capture_host_seen (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  seen INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE capture_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  url TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'ready', 'failed')),
  created INTEGER NOT NULL,
  deadline INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  lease TEXT,
  lease_until INTEGER,
  error TEXT,
  chunks INTEGER
);
--> statement-breakpoint
CREATE INDEX capture_owner_created ON capture_jobs(owner, created);
--> statement-breakpoint
CREATE UNIQUE INDEX capture_active_page ON capture_jobs(owner, url, width, height)
WHERE state IN ('queued','running');
--> statement-breakpoint
CREATE TABLE capture_parts (
  job TEXT NOT NULL REFERENCES capture_jobs(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(job, part)
);
