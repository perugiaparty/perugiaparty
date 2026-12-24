-- Profiles on top of the email login (run 0001 first). Only adds things: nothing that exists is changed or removed.
ALTER TABLE accounts ADD COLUMN phone TEXT;
ALTER TABLE accounts ADD COLUMN lang TEXT;
ALTER TABLE accounts ADD COLUMN note TEXT;          -- only for the organiser, never sent to the guest
ALTER TABLE accounts ADD COLUMN updated_at INTEGER;
-- one small square photo per account, base64 JPEG
CREATE TABLE IF NOT EXISTS account_photos (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  jpeg TEXT NOT NULL CHECK (length(jpeg) BETWEEN 100 AND 140000 AND substr(jpeg, 1, 4) = '/9j/'),
  updated_at INTEGER NOT NULL
);
-- who changed what, without the old or new value
CREATE TABLE IF NOT EXISTS account_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  by_whom TEXT NOT NULL CHECK (by_whom IN ('guest', 'admin')),
  what TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_log_account ON account_log(account_id, at);
ALTER TABLE guests ADD COLUMN ticket_mailed_at INTEGER; -- when the ticket went to their email
CREATE INDEX IF NOT EXISTS guests_email ON guests(email);
