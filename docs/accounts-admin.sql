-- What the admin panel runs for accounts. Tested by tests/accounts.test.mjs. Every ?1, ?2 is a bound value, never text glued into the query.
-- Password fields are never selected: nobody can read a password. A guest who forgot it uses "Forgot password?".

-- name: list
-- ?1 search text, empty for everyone
SELECT a.id, a.name, a.email, a.ig, a.phone, a.created_at,
  (SELECT COUNT(*) FROM guests g WHERE g.email = a.email AND g.email_verified_at IS NOT NULL AND g.status = 'in') AS came
FROM accounts a
WHERE ?1 = '' OR instr(lower(a.name || ' ' || a.email || ' ' || a.ig || ' ' || COALESCE(a.phone, '')), lower(?1)) > 0
ORDER BY a.created_at DESC LIMIT 200;

-- name: one
-- ?1 account id, ?2 now
SELECT a.id, a.name, a.email, a.ig, a.phone, a.lang, a.note, a.created_at, a.updated_at, a.pw_changed_at,
  p.jpeg AS photo,
  (SELECT MAX(created_at) FROM auth_sessions s WHERE s.account_id = a.id) AS last_login,
  (SELECT COUNT(*) FROM auth_sessions s WHERE s.account_id = a.id AND s.expires_at > ?2) AS devices,
  EXISTS (SELECT 1 FROM updates_list u WHERE u.email = a.email AND u.confirmed_at IS NOT NULL AND u.stopped_at IS NULL) AS updates
FROM accounts a LEFT JOIN account_photos p ON p.account_id = a.id WHERE a.id = ?1;

-- name: parties
-- ?1 account id. Only what is proven theirs: a verified email, or an Instagram confirmed on a request with that email.
SELECT g.event, COALESCE(h.name, e.name, g.event) AS party, COALESCE(h.starts_at, e.starts_at) AS starts_at, COALESCE(h.date_label, e.date_label) AS date_label,
  g.status, g.ticket, g.price, g.code, g.paid_at, g.in_at, g.ticket_mailed_at
FROM accounts a
JOIN guests g ON (g.email = a.email AND g.email_verified_at IS NOT NULL)
  OR (g.verified = 1 AND lower(g.ig) IN (SELECT lower(m.ig) FROM guests m WHERE m.email = a.email AND m.email_verified_at IS NOT NULL AND m.verified = 1 AND m.ig IS NOT NULL AND m.ig <> ''))
LEFT JOIN history h ON h.id = (SELECT MAX(id) FROM history WHERE tag = g.event)
LEFT JOIN event e ON e.tag = g.event
WHERE a.id = ?1 ORDER BY COALESCE(h.starts_at, e.starts_at) DESC, g.created_at DESC;

-- name: edit
-- ?1 account id, ?2 name, ?3 instagram, ?4 phone, ?5 note, ?6 now
UPDATE accounts SET name = ?2, ig = ?3, phone = NULLIF(?4, ''), note = NULLIF(?5, ''), updated_at = ?6 WHERE id = ?1 AND length(trim(?2)) >= 2 AND ?3 GLOB '@?*';
INSERT INTO account_log (account_id, at, by_whom, what) SELECT ?1, ?6, 'admin', 'details' WHERE changes() = 1;

-- name: email
-- ?1 account id, ?2 new email in lower case, ?3 now. Run as one batch: an email that is already in use stops everything.
UPDATE guests SET email = ?2 WHERE email = (SELECT email FROM accounts WHERE id = ?1) AND ?2 LIKE '%_@_%._%';
DELETE FROM auth_codes WHERE email = (SELECT email FROM accounts WHERE id = ?1);
DELETE FROM auth_sessions WHERE account_id = ?1 OR email = (SELECT email FROM accounts WHERE id = ?1);
UPDATE accounts SET email = ?2, updated_at = ?3 WHERE id = ?1 AND ?2 LIKE '%_@_%._%';
INSERT INTO account_log (account_id, at, by_whom, what) SELECT ?1, ?3, 'admin', 'email' WHERE changes() = 1;

-- name: logout
-- ?1 account id, ?2 now. Every device out.
DELETE FROM auth_sessions WHERE account_id = ?1;
INSERT INTO account_log (account_id, at, by_whom, what) VALUES (?1, ?2, 'admin', 'logged out everywhere');

-- name: photo_off
-- ?1 account id, ?2 now
DELETE FROM account_photos WHERE account_id = ?1;
INSERT INTO account_log (account_id, at, by_whom, what) VALUES (?1, ?2, 'admin', 'photo removed');

-- name: remove
-- ?1 account id. The party numbers stay, without the email.
DELETE FROM updates_list WHERE email = (SELECT email FROM accounts WHERE id = ?1);
DELETE FROM auth_codes WHERE email = (SELECT email FROM accounts WHERE id = ?1);
DELETE FROM auth_sessions WHERE account_id = ?1 OR email = (SELECT email FROM accounts WHERE id = ?1);
UPDATE guests SET email = NULL, email_verified_at = NULL WHERE email = (SELECT email FROM accounts WHERE id = ?1);
DELETE FROM account_photos WHERE account_id = ?1;
DELETE FROM account_log WHERE account_id = ?1;
DELETE FROM accounts WHERE id = ?1;

-- name: updates
SELECT email, lang, confirmed_at FROM updates_list WHERE confirmed_at IS NOT NULL AND stopped_at IS NULL ORDER BY confirmed_at DESC;

-- name: news_send
-- ?1 title, ?2 text, ?3 Italian title or NULL, ?4 Italian text or NULL, ?5 now in ms. Goes out by itself, 20 people a minute
INSERT INTO updates_news (title, text, title_it, text_it, created_at) VALUES (?1, ?2, ?3, ?4, ?5);

-- name: news_list
SELECT n.id, n.title, n.created_at, n.done_at, (SELECT COUNT(*) FROM updates_sent s WHERE s.news_id = n.id) AS sent FROM updates_news n ORDER BY n.id DESC LIMIT 20;

-- name: people_groups
-- Everyone once, by Instagram, in one group. came: walked in, or ticked by the organiser, or taken off the list after getting in at Halcoween (H26). The first group that fits counts
WITH g AS (SELECT lower(ig) AS ig, SUM(status = 'in') AS times, MAX(event = 'H26' AND status = 'removed' AND removed_from = 'in') AS h26, MAX(status = 'paid') AS paid, MAX(status = 'approved') AS accepted,
    MAX(status = 'released') AS released, MAX(status IN ('requested','waitlist')) AS asked, MAX(created_at) AS last_at FROM guests WHERE ig IS NOT NULL AND ig <> '' GROUP BY 1)
SELECT g.ig, p.name, g.times, g.last_at, CASE WHEN g.times > 0 OR COALESCE(p.came_before, 0) = 1 OR g.h26 THEN 'came' WHEN g.paid THEN 'paid, did not come'
    WHEN g.accepted THEN 'accepted, did not pay' WHEN g.released THEN 'place given away' WHEN g.asked THEN 'only signed up' ELSE 'removed' END AS grp
FROM g LEFT JOIN people p ON p.ig = g.ig ORDER BY g.last_at DESC;

-- name: offer_list
-- who has the 5 euro, for which event, and who used it
SELECT o.ig, p.name, o.off, o.event, o.used_at FROM updates_offers o LEFT JOIN people p ON p.ig = o.ig ORDER BY o.created_at DESC LIMIT 200;

-- name: offer_left
-- how many people can still get it
SELECT COUNT(*) AS n FROM (SELECT lower(ig) AS ig FROM guests WHERE ig IS NOT NULL AND ig <> '' UNION SELECT ig FROM people WHERE came_before = 1) x WHERE NOT EXISTS (SELECT 1 FROM updates_offers o WHERE o.ig = x.ig);

-- name: offer_due
-- ?1 guest token. The euros to take off guests.price when you check a payment
SELECT COALESCE((SELECT o.off FROM updates_offers o WHERE o.ig = lower(g.ig) AND o.event = g.event), 0) AS off FROM guests g WHERE g.token = ?1;

-- name: theme_save
-- "The next theme is out" in the look of the theme. ?1 name of the theme (exactly), then jpg, color and back from ppTheme, ?5 now in ms
INSERT INTO updates_posters (kind, title, jpg, color, back, created_at) VALUES ('theme', ?1, ?2, ?3, ?4, ?5) ON CONFLICT (kind, title) DO UPDATE SET jpg = ?2, color = ?3, back = ?4, created_at = ?5;

-- name: poster_save
-- ?1 kind (sign, off_en, off_it), ?2 title, ?3 JPEG in base64 from ppPoster, ?4 now in ms
INSERT INTO updates_posters (kind, title, jpg, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (kind, title) DO UPDATE SET jpg = ?3, created_at = ?4;
