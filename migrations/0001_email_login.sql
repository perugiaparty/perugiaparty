-- Email login. Only adds things: nothing that exists is changed or removed.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  ig TEXT NOT NULL,             -- only to fill in the form; the DM code is still the proof
  pw_salt TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  pw_changed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_codes (
  browser TEXT PRIMARY KEY,     -- hash of the browser's cookie: one live code per browser
  email TEXT NOT NULL,
  mac TEXT NOT NULL,            -- keyed hash of the code, never the code
  tries INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,  -- hash of the cookie, never the cookie
  email TEXT NOT NULL,
  account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  code_at INTEGER               -- when this session last proved the mailbox with a code
);
CREATE INDEX IF NOT EXISTS auth_sessions_email ON auth_sessions(email);
CREATE TABLE IF NOT EXISTS auth_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, who TEXT);
ALTER TABLE guests ADD COLUMN email TEXT;
ALTER TABLE guests ADD COLUMN email_verified_at INTEGER;
