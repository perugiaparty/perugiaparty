// Attacks that must never work. Runs the real Worker on Cloudflare's runtime with an empty local database.
// TOOLS=<folder with node_modules/miniflare> node --test tests/security.test.mjs
import { test, before, after, beforeEach } from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url"; import { createHash } from "node:crypto";
const HERE = path.dirname(fileURLToPath(import.meta.url)), src = path.join(HERE, "../src");
const { Miniflare, Response } = createRequire(path.resolve(process.env.TOOLS || path.join(HERE, ".."), "x.js"))("miniflare");
let mf, DB, ip = 0;
const run = (q, ...a) => DB.prepare(q).bind(...a).run(), all = async (q, ...a) => (await DB.prepare(q).bind(...a).all()).results;
const post = async (p, body, from = "10.0.0." + ip) => { const r = await mf.dispatchFetch("https://perugiaparty.com" + p, { method: "POST", headers: { "cf-connecting-ip": from, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }); const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {} return { status: r.status, d, t }; };
const V = "v".repeat(24), OLD = "o".repeat(24);
const guest = (token, event, ig, status, verified) => run("INSERT INTO guests (token, event, name, ig, status, verified, vcode, code, created_at) VALUES (?, ?, 'Giulia Rossi', ?, ?, ?, ?, ?, 1)", token, event, ig, status, verified, "T-" + token.slice(0, 6), "H26-" + token.slice(0, 6).toUpperCase());
before(async () => {
  const modules = Object.fromEntries(fs.readdirSync(src).map((f) => [f, { type: "esm", contents: fs.readFileSync(path.join(src, f), "utf8") }]));
  mf = new Miniflare({ workers: [{ config: { name: "pp", compatibilityDate: "2026-09-01", manifest: { mainModule: "index.js", modulesRoot: src, modules }, env: { DB: { type: "d1", id: "t" }, ASSETS: { type: "fetcher", handler: async () => new Response("x") } } }, dev: { stripCfConnectingIp: false, outboundService: { type: "fetcher", handler: async () => new Response("blocked", { status: 500 }) } } }] });
  ({ DB } = await mf.getBindings());
  for (const s of fs.readFileSync(path.join(HERE, "security.schema.sql"), "utf8").replace(/--.*$/gm, "").split(";")) if (s.trim()) await DB.prepare(s).run();
  await run("UPDATE event SET tag = 'NEW', published = 1, requests_open = 1, pr_on = 1, pr_need = 5, pr_off = 5, turnstile_site_key = NULL, door_hash = ?, ig_app_secret = 's', ig_token = 't' WHERE id = 1", createHash("sha256").update("right").digest("hex"));
});
after(() => mf.dispose());
beforeEach(async () => { ip++; for (const t of ["guests", "people", "pr", "hits", "ig_log"]) await run("DELETE FROM " + t); });

test("typing someone's Instagram on the PR page never gives their ticket", async () => {
  await guest(V, "NEW", "@giulia", "paid", 1); const r = await post("/api/pr/ask", { ig: "giulia", name: "x" });
  assert.ok(!r.t.includes(V)); assert.equal((await all("SELECT 1 FROM pr")).length, 0);
});
test("the owner of a ticket can still ask to be a PR", async () => {
  await guest(V, "NEW", "@giulia", "paid", 1); const r = await post("/api/pr/ask", { token: V }); assert.deepEqual([r.status, r.d.state, r.d.token], [200, "asked", V]);
});
test("an unproven old request never opens someone's new ticket", async () => {
  await guest(OLD, "OLD", "@giulia", "requested", 0);
  for (const v of [1, 0]) { await run("DELETE FROM guests WHERE token = ?", V); await guest(V, "NEW", "@giulia", "requested", v); const r = await post("/api/rerequest", { t: OLD }); assert.ok(!r.t.includes(V)); assert.equal(r.status, 409); }
});
test("a proven guest still gets their own new ticket with one tap", async () => {
  await guest(OLD, "OLD", "@giulia", "in", 1); await guest(V, "NEW", "@giulia", "requested", 1); assert.equal((await post("/api/rerequest", { t: OLD })).d.token, V);
});
test("door password: guessing stops on every door address", async () => {
  await guest(V, "NEW", "@giulia", "paid", 1);
  for (const a of ["list", "check", "login"]) { await run("DELETE FROM hits"); const s = []; for (let i = 0; i < 24; i += 8) s.push(...(await Promise.all(Array.from({ length: 8 }, () => post("/api/door/" + a, { password: "no" + i })))).map((r) => r.status)); assert.ok(s.includes(429), a); assert.equal((await post("/api/door/" + a, { password: "right" })).status, 429); }
});
test("the door itself is never slowed down by normal use", async () => {
  for (let i = 0; i < 45; i++) assert.equal((await post("/api/door/stats", { password: "right" })).status, 200);
});
test("one phone with an old password never shuts out the door team on the same wifi", async () => {
  assert.equal((await post("/api/door/login", { password: "right" })).status, 200);
  for (let i = 0; i < 40; i += 8) await Promise.all(Array.from({ length: 8 }, () => post("/api/door/stats", { password: "old" })));
  assert.equal((await post("/api/door/stats", { password: "right" })).status, 200);
});
test("also on the wifi of the door, guessing stops", async () => {
  await post("/api/door/login", { password: "right" }); await run("INSERT INTO hits (k, n, reset) SELECT replace(k, 'doorok:', 'doorteam:'), 300, ? FROM hits WHERE k LIKE 'doorok:%'", Date.now() + 6e5);
  await post("/api/door/login", { password: "no" }); assert.equal((await post("/api/door/login", { password: "right" })).status, 429);
});
test("nobody can skip the request limit by typing the owner's Instagram", async () => {
  const s = []; for (let i = 0; i < 9; i++) s.push((await post("/api/request", { ig: "mattheovanderlee", name: "Spam Bot", age: true, rules: true })).status); assert.ok(s.includes(429));
});
test("fake Instagram messages are refused and leave no text in the log", async () => {
  assert.equal((await post("/api/ig/webhook", '{"x":"FAKE"}')).status, 401); assert.ok(!JSON.stringify(await all("SELECT * FROM ig_log")).includes("FAKE"));
});
test("the same guest can only check in once, also with 10 scans at once", async () => {
  await guest(V, "NEW", "@giulia", "paid", 1); const r = await Promise.all(Array.from({ length: 10 }, () => post("/api/door/checkin", { password: "right", code: "H26-VVVVVV" }))); assert.equal(r.filter((x) => x.d.fresh).length, 1);
});

// ---- crew page ----
const NIGHT = ["crew_party (crew_id INTEGER, event TEXT, going TEXT, arrive TEXT, role TEXT, here_at INTEGER, UNIQUE(crew_id,event))","crew_sess (token TEXT PRIMARY KEY, crew_id INTEGER, event TEXT, expires INTEGER)","crew_spend (id INTEGER PRIMARY KEY, event TEXT, crew_id INTEGER, item TEXT, amount REAL, cat TEXT, shop TEXT, repaid INTEGER DEFAULT 0, repaid_at INTEGER, created_at INTEGER, created_by INTEGER)","crew_need (id INTEGER PRIMARY KEY, event TEXT, kind TEXT, phase TEXT, due TEXT, doff INTEGER, blocker INTEGER, item TEXT, qty TEXT, cat TEXT, shop TEXT, owner INTEGER, done INTEGER DEFAULT 0, done_by INTEGER, done_at INTEGER, created_at INTEGER, created_by INTEGER)","crew_note (crew_id INTEGER PRIMARY KEY, body TEXT, updated_at INTEGER)","crew_shift (id INTEGER PRIMARY KEY, event TEXT, crew_id INTEGER, role TEXT, start TEXT, end TEXT, created_at INTEGER)","crew_risk (id INTEGER PRIMARY KEY, event TEXT, risk TEXT, plan TEXT, created_at INTEGER)","crew_decision (id INTEGER PRIMARY KEY, event TEXT, body TEXT, author TEXT, created_at INTEGER)","crew_retro (crew_id INTEGER, event TEXT, good TEXT, bad TEXT, change TEXT, updated_at INTEGER, UNIQUE(crew_id,event))","plan (id INTEGER PRIMARY KEY, name TEXT, date_label TEXT, starts_at TEXT, doors TEXT, venue TEXT, venue_note TEXT, capacity INTEGER, status TEXT, shared INTEGER, money TEXT)","plan_job (id INTEGER PRIMARY KEY, plan_id INTEGER, title TEXT, who TEXT, note TEXT, done INTEGER, done_at INTEGER, done_by TEXT, sort INTEGER)"];
const TOK = { bar: "a".repeat(32), dj: "b".repeat(32), out: "c".repeat(32), lead: "d".repeat(32), barista: "e".repeat(32) };
const crew = (a, tok, body = {}) => post("/api/crew/" + a, { ...body, token: TOK[tok] || tok });
const night = async () => {
  for (const s of NIGHT) await run("CREATE TABLE IF NOT EXISTS " + s);
  for (const t of ["crew", "crew_party", "crew_sess", "crew_news"]) await run("DELETE FROM " + t);
  await run("INSERT INTO crew (id, name, user, lead, approved) VALUES (1,'Bar Person','bar',0,1),(2,'Dina Example','dj',0,1),(3,'Other Night','out',0,1),(4,'Lead Person','lead',1,1),(5,'Bruno Example','barista',0,1)");
  await run("INSERT INTO crew_party (crew_id, event, role) VALUES (1,'NEW','Bar'),(2,'NEW','DJ'),(3,'OLD','Bar'),(4,'NEW','DJ'),(5,'NEW',' barista ')");
  let i = 0; for (const [k, ev] of [["bar", "NEW"], ["dj", "NEW"], ["out", "OLD"], ["lead", "NEW"], ["barista", "NEW"]]) await run("INSERT INTO crew_sess (token, crew_id, event, expires) VALUES (?, ?, ?, ?)", TOK[k], ++i, ev, Date.now() + 1e6);
  await guest(V, "NEW", "@giulia", "paid", 1);
};
test("crew page: no login or the crew of another event gets nothing", async () => {
  await night(); for (const t of ["z".repeat(32), "", TOK.out]) for (const a of ["state", "sos", "ask"]) { const r = await crew(a, t, { what: 0, where: 0 }); assert.equal(r.status, 401); assert.ok(!r.t.includes("Giulia")); }
  assert.equal((await all("SELECT 1 FROM crew_news")).length, 0);
});
test("crew page: the guest list never has the ticket link, code or phone", async () => {
  await night(); await run("UPDATE guests SET phone = '+39 000', note = 'SECRET'").catch(() => run("UPDATE guests SET phone = '+39 000'"));
  const r = await crew("state", "bar"); assert.equal(r.d.guests[0].n, "Giulia Rossi"); for (const x of [V, "VVVVVV", "+39 000", "SECRET"]) assert.ok(!r.t.includes(x), x);
});
test("DJ and Barista only get messages, everything else is refused", async () => {
  await night(); for (const who of ["dj", "barista"]) {
    const r = await crew("state", who); assert.equal(r.status, 200); assert.ok(!r.t.includes("Giulia")); for (const k of ["guests", "crew", "needs", "spends", "attendance", "plans", "bilancio", "pr"]) assert.ok(!(k in r.d), k);
    for (const a of ["sos", "ask", "news_add", "need_add", "spend_add", "role", "me", "note", "here", "shift_add", "risk_add", "decision_add", "pr_add"]) assert.equal((await crew(a, who, { what: 0, where: 0, id: 2, role: "" })).status, 403, a);
  }
  assert.ok((await crew("state", "lead")).d.guests, "a lead keeps everything, also with the DJ role");
});
test("a message for the DJ reaches the DJ and not the bar or the rest of the crew", async () => {
  await night(); assert.equal((await crew("ask", "bar", { what: 0 })).status, 200);
  assert.equal((await crew("state", "dj")).d.news[0].body, "Music down"); for (const w of ["barista", "bar"]) assert.equal((await crew("state", w)).d.news.length, 0);
  await run("UPDATE crew_party SET role = NULL WHERE crew_id = 2"); assert.equal((await crew("ask", "bar", { what: 1 })).status, 409);
});
test("emergency and ask only take the fixed buttons, and a double tap sends one", async () => {
  await night(); for (const b of [{}, { what: "Free drinks", where: 0 }, { what: 99, where: 0 }, { what: -1, where: 0 }, { what: 0, where: "x" }, { what: "0", where: "0" }, { what: "length", where: 0 }]) assert.equal((await crew("sos", "bar", b)).status, 400);
  assert.equal((await crew("ask", "bar", { what: "text" })).status, 400);
  await Promise.all(Array.from({ length: 6 }, () => crew("sos", "bar", { what: 0, where: 1 }))); const n = await all("SELECT body, author FROM crew_news"); assert.deepEqual(n, [{ body: "Emergency: Fight, bar", author: "Bar Person" }]);
  assert.equal((await crew("state", "dj")).d.news.length, 1);
});
