-- The "Get notified" list. Works without 0001 and 0002. Only adds things.
-- people who only left their email for the next theme and date. Mail only confirmed_at set and stopped_at empty
CREATE TABLE IF NOT EXISTS updates_list (
  email TEXT PRIMARY KEY,
  lang TEXT NOT NULL DEFAULT 'en',
  key_hash TEXT NOT NULL UNIQUE,                     -- hash of the key in the confirm and stop links
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  stopped_at INTEGER
);
-- one row per news email, written by the admin panel. done_at is filled in when everyone has it
CREATE TABLE IF NOT EXISTS updates_news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 1000),
  title_it TEXT,
  text_it TEXT,
  created_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE TABLE IF NOT EXISTS updates_sent (news_id INTEGER NOT NULL, email TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (news_id, email));
-- posters for the emails, drawn in the admin panel by public/mail-title.js. kind: theme, sign, off_en, off_it. title is the exact theme or news title
CREATE TABLE IF NOT EXISTS updates_posters (kind TEXT NOT NULL, title TEXT NOT NULL, jpg TEXT NOT NULL CHECK (length(jpg) < 500000), created_at INTEGER NOT NULL, color TEXT, back TEXT, PRIMARY KEY (kind, title)); -- color and back: only for kind 'theme'
-- five euro off, once per person, by itself for everyone who signed up for an earlier event. The site does all of it
CREATE TABLE IF NOT EXISTS updates_offers (
  ig TEXT PRIMARY KEY,                               -- with @, lower case
  off REAL NOT NULL DEFAULT 5 CHECK (off > 0 AND off <= 50),
  event TEXT NOT NULL,                               -- the event it is taken off
  created_at INTEGER NOT NULL,
  used_at INTEGER                                    -- they came: never again
);
-- who got the email about it, once ever
CREATE TABLE IF NOT EXISTS updates_offer_sent (id TEXT PRIMARY KEY, email TEXT, at INTEGER NOT NULL);
