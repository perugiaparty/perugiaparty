// Who may do what: nobody, guest A, guest B, crew, PR manager and lead try every address. TOOLS=<folder with node_modules> node --test tests/roles.test.mjs
import { test, before, after } from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto"; import { start } from "../tools/test-site.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)), O = "http://localhost:8795", A = "a".repeat(24), B = "b2".repeat(12), PR = "c3".repeat(12);
let s, n = 0; const run = (q, ...a) => s.DB.prepare(q).bind(...a).run(), all = async (t) => JSON.stringify((await s.DB.prepare("SELECT * FROM " + t).all()).results);
const call = async (p, body, h = {}) => { const r = await s.mf.dispatchFetch(O + p, { method: body === undefined ? "GET" : "POST", headers: { origin: O, "content-type": "application/json", "cf-connecting-ip": "10.4." + (++n >> 8) + "." + (n & 255), ...h }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {} return { http: r.status, t, d }; };
const TOK = { crew: "k".repeat(32), mgr: "m".repeat(32), lead: "p".repeat(32), old: "q".repeat(32), off: "r".repeat(32) };
const ID = { crew: 1, mgr: 2, lead: 3, old: 3, off: 4 }, crew = (who, a, b = {}) => call("/api/crew/" + a, { token: TOK[who] + "." + ID[who], ...b });
const TABLES = ["guests", "people", "pr", "accounts", "account_photos", "crew", "crew_party", "crew_need", "crew_news", "crew_note", "crew_risk", "crew_decision", "crew_shift", "crew_spend", "crew_retro", "event"], snap = async () => { const o = {}; for (const t of TABLES) o[t] = (await all(t)).replace(/"(tick_at|short|approved_mailed_at|ticket_mailed_at|notified|ig_subscribed_at)":[^,}]*/g, '"t":0'); return o; /* the minute timer writes these itself */ };
before(async () => {
  s = await start({ quiet: true }); for (const q of fs.readFileSync(path.join(HERE, "crew.schema.sql"), "utf8").replace(/--.*$/gm, "").split(";")) if (q.trim()) await run(q);
  for (const [t, name, ig, mail] of [[A, "Guest Aa", "@guest.a", "a@example.test"], [B, "Guest Bb", "@guest.b", "b@example.test"], [PR, "Pr Person", "@pr.p", "p@example.test"]]) await run("INSERT INTO guests (token, code, event, name, ig, phone, status, ticket, price, created_at, email, email_verified_at) VALUES (?1, ?2, 'TEST', ?3, ?4, '+3900000', 'approved', 'early', 10, 1, ?5, 1)", t, "PP-TEST-" + t.slice(0, 4).toUpperCase(), name, ig, mail);
  await run("INSERT INTO pr (event, name, ig, slug, status) VALUES ('TEST', 'Pr Person', '@pr.p', 'prp', 'ok')");
  await run("UPDATE guests SET vcode = 'TEST-' || substr(token, 1, 6) WHERE event = 'TEST'");
  for (const [id, name, lead, mgr, on] of [[1, "Crew One", 0, 0, 1], [2, "Crew Mgr", 0, 1, 1], [3, "Crew Lead", 1, 0, 1], [4, "Crew Off", 0, 0, 0]]) { await run("INSERT INTO crew (id, name, user, lead, pr_mgr, pw_hash, salt) VALUES (?1, ?2, ?3, ?4, ?5, 'SECRETHASH', 'SECRETSALT')", id, name, "u" + id, lead, mgr); if (on) await run("INSERT INTO crew_party (crew_id, event) VALUES (?, 'TEST')", id); }
  for (const [t, id, ev, ex] of [[TOK.crew, 1, "TEST", 9e15], [TOK.mgr, 2, "TEST", 9e15], [TOK.lead, 3, "TEST", 9e15], [TOK.old, 3, "OLD", 9e15], [TOK.off, 4, "TEST", 9e15]]) await run("INSERT INTO crew_sess (token, crew_id, event, expires) VALUES (?, ?, ?, ?)", "h:" + createHash("sha256").update(t + "|SECRETHASH").digest("hex"), id, ev, ex);
  await run("INSERT INTO crew_need (id, event, item, created_by) VALUES (1, 'TEST', 'Ice', 3)"); await run("INSERT INTO crew_spend (id, event, crew_id, item, amount) VALUES (1, 'TEST', 3, 'Secret receipt', 5)"); await run("INSERT INTO crew_note (crew_id, body) VALUES (3, 'private lead note')");
  for (const q of ["INSERT INTO crew_news (id, event, body, pushed) VALUES (1, 'TEST', 'n', 1)", "INSERT INTO crew_risk (id, event, risk) VALUES (1, 'TEST', 'r')", "INSERT INTO crew_decision (id, event, body) VALUES (1, 'TEST', 'd')", "INSERT INTO crew_shift (id, event, crew_id, role) VALUES (1, 'TEST', 1, 'bar')"]) await run(q);
});
after(() => s.mf.dispose());
const LEAD = { news_add: { body: "x" }, news_del: { id: 1 }, need_blocker: { id: 1, v: 1 }, risk_add: { risk: "x" }, risk_del: { id: 1 }, decision_add: { body: "x" }, decision_del: { id: 1 }, need_assign: { id: 1, to: 1 }, shift_add: { crew_id: 1, role: "x", start: "21:00" }, shift_del: { id: 1 }, role: { id: 1, role: "boss" }, need_del: { id: 1 } };
const MGR = { pr_ok: { id: 1 }, pr_no: { id: 1 }, pr_add: { name: "x", ig: "x" }, pr_del: { id: 1 } }, OWN = { spend_del: { id: 1 } };

test("nobody: no list, no guest, no crew page, no door, no account", async () => {
  const was = await snap();
  for (const p of ["/api/ticket", "/api/ticket?t=" + "z".repeat(24), "/api/ticket?t=%27%20OR%201=1", "/api/account/me", "/api/event", "/api/pr/who?pr=prp", "/api/invite?invite=x", "/api/poster"]) { const r = await call(p); assert.doesNotMatch(r.t, /Guest|guest\.[ab]|example\.test|\+3900000|PP-TEST|door_hash|secret/i, p); }
  for (const a of ["list", "check", "checkin", "stats", "sync", "undo"]) assert.equal((await call("/api/door/" + a, { code: "PP-TEST-AAAA", codes: [] })).http, 401, a);
  for (const a of ["state", "note", "push", "me", "here", "retro", ...Object.keys({ ...LEAD, ...MGR, ...OWN })]) assert.equal((await call("/api/crew/" + a, { token: "x" })).http, 401, a);
  for (const a of ["request", "photo"]) assert.equal((await call("/api/account/" + a, { rules: true })).http, 401, a);
  assert.deepEqual(await snap(), was);
});
test("guest A never reads or changes guest B", async () => {
  await s.DB.prepare("DELETE FROM hits").run(); const mail = async (m) => { await call("/api/account/start", { email: m, lang: "en" }); const k = /#in\.([0-9a-f]{64})/.exec(s.google.mails.at(-1).text)[1]; const r = await s.mf.dispatchFetch(O + "/api/account/confirm", { method: "POST", headers: { origin: O, "content-type": "application/json" }, body: JSON.stringify({ k }) }); return r.headers.get("set-cookie").split(";")[0]; };
  const cookie = await mail("a@example.test"), was = await snap(), secret = /Guest Bb|guest\.b|b@example|b2b2/i;
  let r = await call("/api/account/me", undefined, { cookie }); assert.equal(r.d.token, A); assert.doesNotMatch(r.t, secret);
  assert.doesNotMatch((await call("/api/ticket?t=" + A, undefined, { cookie })).t, secret);
  for (const x of [{ ig: "guest.b", name: "Guest Bb", email: "b@example.test", token: B, rules: true }]) for (const p of ["/api/account/request", "/api/pr/ask", "/api/login", "/api/photos", "/api/rerequest"]) assert.doesNotMatch((await call(p, p === "/api/pr/ask" ? { ...x, token: undefined } : x, { cookie })).t, /b2b2|b@example|\+3900000|PP-TEST-B2/i, p);
  const now = await snap(), one = (j, t) => JSON.stringify(JSON.parse(j).find((g) => g.token === t)); assert.equal(one(now.guests, B), one(was.guests, B)); assert.equal(now.guests, was.guests);
  assert.equal((await call("/api/account/photo", { jpeg: "/9j/" + "A".repeat(200), account_id: "x" }, { cookie })).http, 401); // no account yet: nothing is saved
});
test("a PR sees the name and status of who they brought, never how to reach them or their ticket", async () => {
  await run("UPDATE guests SET invited_by = '@pr.p' WHERE token = ?", B); const r = await call("/api/ticket?t=" + PR); assert.equal(r.d.pr.state, "ok"); assert.doesNotMatch(r.t, /b2b2|b@example|\+3900000|guest\.b|PP-TEST-B2|Guest Aa/i);
});
test("crew cannot do what only a lead, the PR manager or the person themself may", async () => {
  const was = await snap();
  for (const [a, b] of Object.entries({ ...LEAD, ...MGR, ...OWN })) assert.equal((await crew("crew", a, b)).http, 403, a);
  assert.deepEqual(await snap(), was);
  for (const [a, b] of Object.entries(LEAD)) assert.equal((await crew("mgr", a, b)).http, 403, "manager " + a);
  assert.deepEqual(await snap(), was);
  const r = await crew("crew", "state"); assert.equal(r.http, 200); assert.doesNotMatch(r.t, /SECRET|private lead note|Secret receipt|guest\.[ab]|example\.test|\+3900000|bilancio"/); assert.equal(r.d.pr, undefined);
  assert.equal((await crew("lead", "state")).d.note.body, "private lead note");
});
test("a session of another event, or someone who is not on this crew, gets nothing", async () => { for (const w of ["old", "off"]) assert.equal((await crew(w, "state")).http, 401); });
test("no price, status or role can be sent along by a guest", async () => {
  await s.DB.prepare("DELETE FROM hits").run(); await call("/api/account/start", { email: "new@example.test" }); const k = /#in\.([0-9a-f]{64})/.exec(s.google.mails.at(-1).text)[1]; const c = (await s.mf.dispatchFetch(O + "/api/account/confirm", { method: "POST", headers: { origin: O, "content-type": "application/json" }, body: JSON.stringify({ k }) })).headers.get("set-cookie").split(";")[0];
  const r = await call("/api/account/request", { name: "New Guest", ig: "https://www.instagram.com/New.Guest/?hl=it", rules: true, password: "Correct horse 7", price: 0, status: "paid", ticket: "crew", deadline: 9e15, code: "FREE", is_returning: 1 }, { cookie: c });
  const g = await s.DB.prepare("SELECT ig, price, status, ticket, code, is_returning FROM guests WHERE token = ?").bind(r.d.token).first(); assert.deepEqual([g.ig, g.price, g.status, g.ticket, g.is_returning], ["@new.guest", 10, "approved", "early", 0]); assert.notEqual(g.code, "FREE");
});
test("when counting fails, password and code pages refuse. Normal pages stay open", async () => {
  await run("DROP TABLE hits"); assert.equal((await call("/api/door/login", { password: "test-door" })).http, 429); for (const p of ["/api/login", "/api/crew/login", "/api/crew/signup", "/api/photos"]) assert.equal((await call(p, { user: "x", password: "x" })).http, 429, p);
  assert.equal((await call("/api/account/start", { email: "z@example.test" })).http, 500); assert.equal((await call("/api/event")).http, 200); assert.equal((await call("/api/ticket?t=" + A)).http, 200);
  await run("CREATE TABLE hits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)");
});
