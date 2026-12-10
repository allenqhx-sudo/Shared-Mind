CREATE TABLE page_leases (
  lease_hash TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX page_leases_owner ON page_leases(owner);
--> statement-breakpoint
CREATE INDEX page_leases_expires ON page_leases(expires);
