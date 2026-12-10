CREATE TABLE frame_tickets (
  ticket_hash TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  url TEXT NOT NULL,
  path_suffix TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX frame_tickets_expires ON frame_tickets(expires);
