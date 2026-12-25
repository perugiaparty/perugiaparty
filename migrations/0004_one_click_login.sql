-- One link by email logs you in: no password, no code, no Instagram check. Run 0001 to 0003 first. Only adds things.
CREATE TABLE IF NOT EXISTS login_links (
  key_hash TEXT PRIMARY KEY,                         -- hash of the key in the email, never the key
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_ig ON accounts(ig) WHERE ig <> ''; -- one account per Instagram. Without Instagram it is empty
ALTER TABLE guests ADD COLUMN approved_mailed_at INTEGER;       -- when "You're in" went to their email
