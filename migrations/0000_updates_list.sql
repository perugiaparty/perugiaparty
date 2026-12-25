-- The email field on the homepage. One new table, nothing else is touched. The same table is in 0003 of the email version.
CREATE TABLE IF NOT EXISTS updates_list (
  email TEXT PRIMARY KEY,
  lang TEXT NOT NULL DEFAULT 'en',
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  stopped_at INTEGER
);
