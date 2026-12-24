-- Crew tables of the live database as of 24 December 2026, structure only. No data.
CREATE TABLE IF NOT EXISTS crew_need (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, item TEXT, qty TEXT, est REAL, cat TEXT, owner INTEGER, done INTEGER DEFAULT 0, done_by INTEGER, done_at INTEGER, created_at INTEGER, created_by INTEGER, kind TEXT DEFAULT 'buy', shop TEXT, phase TEXT, due TEXT, doff INTEGER, blocker INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS crew_party (crew_id INTEGER NOT NULL, event TEXT NOT NULL, role TEXT, going TEXT, arrive TEXT, here_at INTEGER, PRIMARY KEY (crew_id, event));
CREATE TABLE IF NOT EXISTS crew_risk (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, risk TEXT, plan TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS crew_decision (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, body TEXT, author TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS crew_note (crew_id INTEGER PRIMARY KEY, body TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS crew_retro (crew_id INTEGER NOT NULL, event TEXT NOT NULL, good TEXT, bad TEXT, change TEXT, updated_at INTEGER, PRIMARY KEY (crew_id, event));
CREATE TABLE IF NOT EXISTS crew_sess (token TEXT PRIMARY KEY, crew_id INTEGER NOT NULL, event TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS crew_shift (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, crew_id INTEGER NOT NULL, role TEXT, start TEXT, end TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS crew_spend (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, crew_id INTEGER, item TEXT, amount REAL, cat TEXT, shop TEXT, repaid INTEGER DEFAULT 0, created_at INTEGER, created_by INTEGER, repaid_at INTEGER);
CREATE TABLE IF NOT EXISTS plan (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, date_label TEXT, starts_at TEXT, doors TEXT, venue TEXT, venue_note TEXT, capacity INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft', shared INTEGER NOT NULL DEFAULT 0, money TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS plan_job (id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL, title TEXT NOT NULL, who TEXT, note TEXT, sort INTEGER DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, done_at TEXT, done_by TEXT)
