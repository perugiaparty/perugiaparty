// The whole process on this computer with a fake event: sign up, approve, pay, ticket, door. node tools/test-site.mjs [--port 8795]
// Own empty database, invented people, no real email: every email shows up on http://localhost:8795/test. Nothing here touches the live site.
import fs from "node:fs"; import path from "node:path"; import { randomBytes, createHash } from "node:crypto"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), PAGE = path.join(HERE, "../public/home/app-en.html");
export const DOOR = "test-door"; // only for this test site
const OLD = path.join(HERE, "../../pp-private/old-events.json"); // a copy of the real past events. Private: only on this computer, never in git
const EXTRA = `CREATE TABLE IF NOT EXISTS crew_need (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, item TEXT, qty TEXT, est REAL, cat TEXT, owner INTEGER, done INTEGER DEFAULT 0, done_by INTEGER, done_at INTEGER, created_at INTEGER, created_by INTEGER, kind TEXT DEFAULT 'buy', shop TEXT, phase TEXT, due TEXT, doff INTEGER, blocker INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS crew_party (crew_id INTEGER NOT NULL, event TEXT NOT NULL, role TEXT, going TEXT, arrive TEXT, here_at INTEGER, PRIMARY KEY (crew_id, event));
CREATE TABLE IF NOT EXISTS crew_risk (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, risk TEXT, plan TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS plan (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, date_label TEXT, starts_at TEXT, doors TEXT, venue TEXT, venue_note TEXT, capacity INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft', shared INTEGER NOT NULL DEFAULT 0, money TEXT, created_at TEXT, updated_at TEXT)`;
const POSTER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200"><rect width="900" height="1200" fill="#b90000"/><g fill="#fff" font-family="Impact,Arial Narrow,sans-serif" text-anchor="middle"><text x="450" y="440" font-size="200">TEST</text><text x="450" y="650" font-size="200">NIGHT</text></g></svg>`;
const future = () => { const d = new Date(Date.now() + 21 * 864e5); while (d.getDay() !== 6) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10) + "T21:30:00+01:00"; };
const VAL = "'Valentine’s Day'", seed = (v) => `UPDATE event SET name = ${v ? VAL : "'Test Night'"}, tag = 'TEST', starts_at = '${v ? "2027-02-14T21:30:00+01:00" : future()}', date_label = '', doors = '21:30', location = 'Test address, Perugia', iban = 'IT00 TEST 0000 0000', beneficiary = 'Test only, do not pay', price_early = 10, price_normal = 12, price_late = 15, fee_early = 1, fee_normal = 1, fee_late = 1, requests_open = 1, published = 1, turnstile_site_key = NULL, turnstile_secret = NULL, poster = '/test-poster.svg', program = '', door_hash = '${createHash("sha256").update(DOOR).digest("hex")}', capacity = 100, offline_going = 0, pr_on = 1, pr_need = 5, pr_off = 10;
INSERT INTO history (name, tag, starts_at) VALUES ('Old Test Night', 'OLD', '2026-10-31T21:30:00+01:00');
INSERT INTO people (ig, name, came_before) VALUES ('@test.before', 'Test Before', 1);
INSERT INTO guests (token, code, event, name, ig, status, price, created_at) VALUES ('${"b".repeat(24)}', 'PP-OLD-AAAA', 'OLD', 'Test Before', '@test.before', 'in', 10, 1)`;
export const page = () => fs.readFileSync(PAGE, "utf8").replace("</head>", () => '<meta name="robots" content="noindex"><script>window.ppMailbox="/test"</script></head>')
  .replace("</body>", () => '<a href="/test" target="pp-test" style="position:fixed;left:12px;bottom:12px;z-index:9;background:#fff;color:#111;font:600 14px/1 Arial;padding:12px 16px;border-radius:4px;text-decoration:none">Test version: emails, payments</a></body>');
// an email as the browser can show it: the pictures travel inside it
export function readMail(m) {
  const pics = {}; for (const x of m.raw.matchAll(/Content-Type: image\/(\w+);[^\r]*\r\n[^\r]*\r\nContent-ID: <(\w+)>\r\n[^\r]*\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)) pics[x[2]] = `data:image/${x[1]};base64,${x[3].replace(/\s/g, "")}`;
  return m.html.replace(/cid:(\w+)/g, (a, id) => pics[id] || "").replace("<head>", '<head><base target="pp-site">');
}


export async function start({ port, quiet, extra, old } = {}) {
  process.env.TOOLS ||= path.join(HERE, "../../tools");
  const { boot } = await import("../tests/updates.server.mjs"); let s;
  const one = (q, ...a) => s.DB.prepare(q).bind(...a).first(), run = (q, ...a) => s.DB.prepare(q).bind(...a).run();
  const tick = async () => { await (await s.mf.getWorker()).scheduled({ cron: "* * * * *" }); };
  const copyOld = async () => { // the real past events next to the fake one
    if (!old || !fs.existsSync(OLD)) return;
    for (const q of EXTRA.split(";")) await run(q);
    await run("DELETE FROM guests"); await run("DELETE FROM history");
    for (const [t, { cols, rows }] of Object.entries(JSON.parse(fs.readFileSync(OLD, "utf8")))) {
      if (!/^[a-z_]+$/.test(t) || !cols.every((c) => /^[a-z_]+$/.test(c))) throw new Error("bad copy");
      const q = s.DB.prepare(`INSERT OR REPLACE INTO ${t} (${cols}) VALUES (${cols.map(() => "?")})`);
      for (let i = 0; i < rows.length; i += 50) await s.DB.batch(rows.slice(i, i + 50).map((r) => q.bind(...r)));
    }
  };
  const past = async () => {
    const h = (await s.DB.prepare("SELECT name, tag, date_label, requests, accepted, paid, came, revenue, costs FROM history ORDER BY closed_at DESC").all()).results, g = (await s.DB.prepare("SELECT event, name, ig, phone, status, price, invited_by FROM guests WHERE event <> 'TEST' ORDER BY name COLLATE NOCASE").all()).results;
    return h.map((e) => ({ ...e, people: g.filter((x) => e.tag && x.event === e.tag) }));
  };
  const doIt = { // what the admin panel does on the real site
    approve: async (t) => { const code = "PP-TEST-" + randomBytes(8).toString("base64").replace(/[^A-HJ-NP-Z2-9]/g, "").padEnd(4, "X").slice(0, 4); await run("UPDATE guests SET status = 'approved', code = COALESCE(code, ?1), ticket = 'early', price = 10, approved_at = ?2, deadline = ?3 WHERE token = ?4 AND status IN ('requested','waitlist')", code, Date.now(), Date.now() + 72 * 36e5, t); await tick(); },
    paid: async (t) => { await run("UPDATE guests SET status = 'paid', paid_at = ?1 WHERE token = ?2 AND status = 'approved'", Date.now(), t); await tick(); },
    tick: () => tick(),
    decline: (t) => run("UPDATE guests SET status = 'declined' WHERE token = ? AND status IN ('requested','waitlist')", t),
    prok: async (t) => { const g = await one("SELECT ig, name FROM guests WHERE token = ?", t); await run("UPDATE pr SET status = 'ok', slug = ?1, decided_at = ?2 WHERE ig = ?3 AND event = 'TEST'", g.name.split(" ")[0].toLowerCase().replace(/[^a-z0-9]/g, "") || "pr", Date.now(), g.ig.toLowerCase()); },
    friend: async (t) => { const g = await one("SELECT ig FROM guests WHERE token = ?", t), n = (await one("SELECT COUNT(*) n FROM guests WHERE invited_by = ?", g.ig)).n + 1; await run("INSERT INTO guests (token, code, event, name, ig, status, ticket, price, created_at, invited_by) VALUES (?1, ?2, 'TEST', ?3, ?4, 'paid', 'early', 10, ?5, ?6)", randomBytes(12).toString("hex"), "PP-F" + randomBytes(4).toString("hex").toUpperCase(), "Test Friend " + n, "@test.friend" + randomBytes(3).toString("hex"), Date.now(), g.ig.toLowerCase()); },
    full: async () => run("UPDATE event SET offline_going = CASE WHEN offline_going > 0 THEN 0 ELSE 100 END"), closed: async () => run("UPDATE event SET requests_open = 1 - requests_open"), none: async () => run("UPDATE event SET published = 1 - published"),
    forget: () => run("UPDATE guests SET event = 'OLD', status = 'in', price = 0 WHERE event = 'TEST'").then(() => run("UPDATE pr SET event = 'OLD'")), // as if this event is over and the next one is open
    reset: async () => { for (const t of ["guests", "people", "pr", "accounts", "account_photos", "auth_sessions", "login_links", "updates_list", "updates_offers", "hits", "history"]) await run("DELETE FROM " + t); for (const q of seed(old).split(";")) await run(q); await copyOld(); s.google.mails.length = 0; },
  };
  const get = async (req, p) => {
    if (p === "/test-poster.svg") return new s.Response(POSTER, { headers: { "content-type": "image/svg+xml" } });
    if (extra && p === "/test/run") return new s.Response(extra.page, { headers: { "content-type": "text/html" } });
    if (p === "/test") return new s.Response(fs.readFileSync(path.join(HERE, "test-site.html"), "utf8"), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "Content-Security-Policy": "default-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src 'self'" } });
    if (p === "/test/data") { const g = await s.DB.prepare("SELECT g.token, g.name, g.ig, g.status, g.price, g.code, g.is_returning, (SELECT status FROM pr WHERE event = g.event AND ig = lower(g.ig)) pr FROM guests g WHERE g.event = 'TEST' AND g.email IS NOT NULL ORDER BY g.created_at DESC").all(), e = await one("SELECT published, requests_open, (COALESCE(offline_going, 0) = 0) capacity FROM event"); return s.json({ list: (await s.DB.prepare("SELECT email FROM updates_list").all()).results.map((x) => x.email), guests: g.results, event: e, door: DOOR, mails: s.google.mails.map((m, i) => ({ i, to: m.to, subject: m.subject })).reverse() }); }
    if (p === "/test/past") return s.json(await past());
    const m = /^\/test\/mail\/(\d+)$/.exec(p); if (m && s.google.mails[m[1]]) return new s.Response(readMail(s.google.mails[m[1]]), { headers: { "content-type": "text/html; charset=utf-8", "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'" } });
  };
  const post = async (req, p) => {
    if (extra && p === "/test/result") { extra.result(await req.json()); return s.json({}); }
    if (p !== "/test/do" || req.headers.get("origin") !== new URL(req.url).origin) return s.json({}, 403);
    const b = await req.json().catch(() => ({})); if (!Object.hasOwn(doIt, b.do)) return s.json({}, 400); await doIt[b.do](String(b.t || "")); return s.json({ ok: true });
  };
  const url = `http://localhost:${port || 8795}`;
  s = await boot({ port, framed: !!extra, page, get, post, sql: seed(old), vars: { ACCOUNTS: "on", TEST_MODE: "on", MAIL_ONLY_TO: "*", AUTH_SECRET: randomBytes(32).toString("hex"), SITE: url } });
  s.json = (d, st = 200) => s.Response.json(d, { status: st, headers: { "cache-control": "no-store" } });
  await s.mf.ready; await copyOld(); if (!quiet) console.log("Test site: " + url + "\nTest page: " + url + "/test"); return Object.assign(s, { doIt, tick, url });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await start({ port: Number(process.env.PORT) || 8795, old: true });
