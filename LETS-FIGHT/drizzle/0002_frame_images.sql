CREATE TABLE frame_image_batches (
  ticket_hash TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  source TEXT NOT NULL,
  allowed_urls TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0 CHECK (consumed IN (0, 1)),
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX frame_image_batches_expires ON frame_image_batches(expires);
