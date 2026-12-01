CREATE TABLE rooms (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, state TEXT NOT NULL, updated INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX rooms_updated ON rooms(updated);
