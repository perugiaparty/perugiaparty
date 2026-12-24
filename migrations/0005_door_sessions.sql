-- Phones that opened the door scanner. Only adds a table: nothing that exists is changed or removed. Run this BEFORE the new code goes live.
CREATE TABLE IF NOT EXISTS door_sess (
  hash TEXT PRIMARY KEY,          -- SHA-256 of the key in the phone's cookie, never the key itself
  event TEXT NOT NULL,            -- only for this event
  door_hash TEXT NOT NULL,        -- the door password it was opened with: another password ends it at once
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL     -- shortly after the event
);
