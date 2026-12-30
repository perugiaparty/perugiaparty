// The whole process with a fake event: log in, sign up, approve, pay, ticket, door. TOOLS=<folder with node_modules> node --test tests/account.test.mjs
import path from "node:path"; import { test, before, after, beforeEach } from "node:test"; import assert from "node:assert/strict";
import { start, DOOR, readMail } from "../tools/test-site.mjs";
let s; const O = "http://localhost:8795";
before(async () => { s = await start({ quiet: true }); }); after(() => s.mf.dispose()); beforeEach(() => s.doIt.reset());
let ipn = 0;
function browser() { // one person's browser, with its own cookie
  let c = ""; const ip = "10.0.0." + ++ipn;
  const call = async (p, body, h = {}) => { const r = await s.mf.dispatchFetch(O + p, { method: body ? "POST" : "GET", headers: { ...(body ? { "content-type": "application/json", origin: O } : {}), "cf-connecting-ip": ip, cookie: c, ...h }, body: body && JSON.stringify(body) }); const k = r.headers.get("set-cookie"); if (k) c = k.split(";")[0]; const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {} return { ...d, http: r.status, set: k }; };
  return { call, get cookie() { return c; } };
}
const key = () => /#in\.([0-9a-f]{64})/.exec(s.google.mails.at(-1).text)[1];
const link = async (b, email) => { assert.equal((await b.call("/api/account/start", { email })).ok, true); return b.call("/api/account/confirm", { k: key() }); };
const form = (o = {}) => ({ name: "Anna Verdi", ig: "@Anna.V", rules: true, password: "Correct horse 7", ...o });
const row = (t) => s.DB.prepare("SELECT * FROM guests WHERE token = ?").bind(t).first();
const ticket = (b, t) => b.call("/api/ticket?t=" + t);
const fresh = () => s.DB.prepare("DELETE FROM hits").run();

test("new person: email, form, approve, pay, ticket, door", async () => {
  const b = browser(), m = await link(b, "Anna@Example.test");
  assert.deepEqual([m.in, m.email, m.account, m.token], [true, "anna@example.test", null, null]);
  const r = await b.call("/api/account/request", form()); assert.equal(r.ok, true);
  let t = await ticket(b, r.token); assert.deepEqual([t.status, t.ig, t.returner, t.offer], ["approved", "@anna.v", false, 0]); // accepted at once
  assert.match(t.code, /^PP-TEST-[A-Z2-9]{4}$/); assert.ok(Math.abs(t.deadline - Date.now() - 72 * 36e5) < 6e4);
  assert.equal((await row(r.token)).verified, 0);
  await s.doIt.approve(r.token); t = await ticket(b, r.token);
  assert.deepEqual([t.status, t.price, t.fee, t.offer, t.discount], ["approved", 10, 1, 0, 0]);
  let mail = s.google.mails.at(-1); assert.match(mail.subject, /You’re in · Test Night/); assert.match(mail.text, /Pay 11€ before/); assert.match(mail.text, new RegExp("#t." + r.token)); assert.doesNotMatch(readMail(mail), /cid:/);
  await s.doIt.paid(r.token); t = await ticket(b, r.token); assert.equal(t.status, "paid"); assert.ok(t.qr.endsWith(t.code));
  mail = s.google.mails.at(-1); assert.match(mail.subject, /You’re going/); assert.ok(mail.text.includes(t.code));
  const n = s.google.mails.length; await s.tick(); assert.equal(s.google.mails.length, n); // never twice
  assert.equal((await s.DB.prepare("SELECT confirmed_at FROM updates_list WHERE email = 'anna@example.test'").first()) !== null, true); // a paid ticket: also hears about the next event
  assert.equal((await b.call("/api/door/login", { password: "wrong" })).http, 401);
  const crewPhone = browser(); assert.equal((await crewPhone.call("/api/door/checkin", { password: DOOR, code: t.code })).http, 401); assert.equal((await crewPhone.call("/api/door/login", { password: DOOR })).http, 200);
  const d = await crewPhone.call("/api/door/checkin", { code: t.code }); assert.equal(d.fresh, true);
  assert.ok(!(await crewPhone.call("/api/door/checkin", { code: t.code })).fresh);
  assert.equal((await ticket(b, r.token)).status, "in");
});
test("coming back: the email is known, one tap, no form", async () => {
  const a = browser(); await link(a, "anna@example.test"); const r = await a.call("/api/account/request", form({ password: undefined })); await fresh();
  const b = browser(), m = await link(b, "anna@example.test"); assert.equal(m.account.name, "Anna Verdi"); assert.equal(m.token, r.token);
  await s.DB.prepare("UPDATE guests SET event = 'OLD', status = 'in'").run();
  const x = await b.call("/api/account/me"); assert.deepEqual([x.token, x.events[0].name], [null, "Old Test Night"]);
  const again = await b.call("/api/account/request", { rules: true, name: "Someone Else", ig: "other" }); assert.equal(again.ok, true);
  const g = await row(again.token); assert.deepEqual([g.name, g.ig, g.is_returning], ["Anna Verdi", "@anna.v", 1]); // the account counts, not what was typed
  assert.equal((await ticket(b, again.token)).offer, 5);
});
test("came before: 5 euro off, once", async () => {
  const b = browser(); await link(b, "old@example.test"); const r = await b.call("/api/account/request", form({ ig: "test.before" }));
  await s.tick();
  assert.equal((await ticket(b, r.token)).offer, 5); assert.match(s.google.mails.at(-1).text, /Pay 6€/);
});
test("guest: no account, logged out, but the ticket and the emails work", async () => {
  const b = browser(); await link(b, "guest@example.test"); const r = await b.call("/api/account/request", form({ guest: true })); assert.equal(r.guest, true);
  assert.equal((await b.call("/api/account/me")).in, false); assert.equal((await s.DB.prepare("SELECT COUNT(*) n FROM accounts").first()).n, 0);
  await s.doIt.approve(r.token); assert.equal(s.google.mails.at(-1).to, "guest@example.test"); await fresh();
  const m = await link(b, "guest@example.test"); assert.deepEqual([m.account, m.token], [null, r.token]);
});
test("PR pays the full ticket first and gets money back: 1 euro per friend, 10 at five", async () => {
  const b = browser(); await link(b, "pr@example.test"); const { token } = await b.call("/api/account/request", form());
  assert.equal((await b.call("/api/pr/ask", { token, bring: "5", who: "Erasmus" })).state, "ok"); await s.doIt.approve(token);
  for (let i = 0; i < 3; i++) await s.doIt.friend(token);
  let t = await ticket(b, token); assert.deepEqual([t.pr.counted, t.pr.back, t.discount, t.price], [3, 3, 0, 10]);
  for (let i = 0; i < 3; i++) await s.doIt.friend(token);
  t = await ticket(b, token); assert.deepEqual([t.pr.counted, t.pr.back, t.discount], [6, 10, 0]);
  const f = browser(); await link(f, "friend@example.test"); const x = await f.call("/api/account/request", form({ ig: "friend", pr: "anna" })); assert.equal((await row(x.token)).invited_by, "@anna.v");
});
test("a link works once, not after 30 minutes, and never when made up", async () => {
  const b = browser(); await link(b, "a@example.test"); const k = key(); assert.equal((await browser().call("/api/account/confirm", { k })).error, "link");
  await fresh(); await b.call("/api/account/start", { email: "a@example.test" }); await s.DB.prepare("UPDATE login_links SET expires_at = 1").run(); assert.equal((await b.call("/api/account/confirm", { k: key() })).error, "link");
  for (const k of ["", "x", "0".repeat(64), { a: 1 }, null]) assert.equal((await b.call("/api/account/confirm", { k })).error, "link");
  assert.ok(!JSON.stringify(await s.DB.prepare("SELECT * FROM login_links").all()).includes(key())); // only a hash is kept
});
test("log out and straight back in: a new email comes, a double tap sends one", async () => {
  const b = browser(); await link(b, "a@example.test"); await b.call("/api/account/logout", {}); assert.equal((await link(b, "a@example.test")).in, true); assert.equal(s.google.mails.length, 2);
  for (let i = 0; i < 2; i++) await b.call("/api/account/start", { email: "c@example.test" }); assert.equal(s.google.mails.length, 3);
});
test("two people, one Instagram: the second is refused, also at the same moment", async () => {
  const a = browser(), b = browser(); await link(a, "a@example.test"); await link(b, "b@example.test");
  const r = await Promise.all([a.call("/api/account/request", form()), b.call("/api/account/request", form({ ig: "ANNA.V" }))]);
  assert.deepEqual(r.map((x) => x.http).sort(), [200, 409]); assert.equal((await s.DB.prepare("SELECT COUNT(*) n FROM guests WHERE event = 'TEST'").first()).n, 1);
  const c = browser(); await link(c, "c@example.test"); const two = await Promise.all([1, 2, 3].map(() => c.call("/api/account/request", form({ ig: "cc" })))); assert.equal(new Set(two.map((x) => x.token)).size, 1); // double tap
});
test("typing someone's Instagram shows nothing of theirs", async () => {
  const b = browser(); await link(b, "thief@example.test"); await b.call("/api/account/request", form({ ig: "test.before" }));
  assert.deepEqual((await b.call("/api/account/me")).events, []);
});
test("not logged in, other sites and wrong input get nothing", async () => {
  const b = browser(); assert.equal((await b.call("/api/account/request", form())).http, 401); assert.equal((await b.call("/api/account/photo", { jpeg: null })).http, 401);
  assert.equal((await b.call("/api/account/start", { email: "a@example.test" }, { origin: "https://evil.test" })).http, 403);
  for (const email of ["", "x", "a@b", "a@example.test\r\nBcc: x@y.zz", ["a@example.test"], null]) assert.equal((await b.call("/api/account/start", { email })).error, "email");
  await link(b, "a@example.test");
  for (const o of [{ name: "" }, { ig: "a b" }, { ig: "<b>" }, { rules: "yes" }]) assert.equal((await b.call("/api/account/request", form(o))).http, 409);
  await s.doIt.closed(); assert.equal((await b.call("/api/account/request", form())).http, 409); await s.doIt.closed();
});
test("the cookie is locked down, log out works, also everywhere", async () => {
  const a = browser(), m = await link(a, "a@example.test"); assert.match(m.set, /HttpOnly; Secure; SameSite=Lax/); await fresh();
  const b = browser(); await link(b, "a@example.test"); await a.call("/api/account/request", form());
  await b.call("/api/account/logout", { all: true }); assert.equal((await a.call("/api/account/me")).in, false);
});
test("the last place goes to one person, the others are on the waitlist", async () => {
  await s.DB.prepare("UPDATE event SET capacity = 2, offline_going = 0").run(); const bs = [];
  for (let i = 0; i < 6; i++) { bs.push(browser()); await link(bs[i], "p" + i + "@example.test"); await fresh(); }
  const r = await Promise.all(bs.map((b, i) => b.call("/api/account/request", form({ ig: "p" + i })))); assert.ok(r.every((x) => x.ok));
  const n = (await s.DB.prepare("SELECT status, COUNT(*) n FROM guests WHERE event = 'TEST' GROUP BY status ORDER BY status").all()).results.map((x) => [x.status, x.n]); assert.deepEqual(n, [["approved", 2], ["waitlist", 4]]);
});
test("a round with a limit: the next one pays the next price", async () => {
  await s.DB.prepare("UPDATE event SET cap_early = 1, capacity = 0").run(); const p = [], bs = [];
  for (let i = 0; i < 3; i++) { bs.push(browser()); await link(bs[i], "q" + i + "@example.test"); await fresh(); }
  for (const x of await Promise.all(bs.map((b, i) => b.call("/api/account/request", form({ ig: "q" + i }))))) p.push((await row(x.token)).price); assert.deepEqual(p.sort((a, b) => a - b), [10, 12, 12]);
});
test("no price, no bank details, or blocked: nobody is accepted by itself", async () => {
  const b = browser(); await link(b, "a@example.test"); await s.DB.prepare("UPDATE event SET iban = NULL").run(); let r = await b.call("/api/account/request", form()); assert.equal((await row(r.token)).status, "requested"); assert.equal((await row(r.token)).code, null);
  await s.doIt.reset(); await link(b, "a@example.test"); await s.DB.prepare("UPDATE event SET price_early = NULL, price_normal = NULL, price_late = NULL").run(); r = await b.call("/api/account/request", form()); assert.equal((await row(r.token)).status, "requested");
  await s.doIt.reset(); await link(b, "a@example.test"); await s.DB.prepare("INSERT INTO people (ig, name, blocked) VALUES ('@anna.v', 'x', 1)").run(); assert.equal((await b.call("/api/account/request", form())).http, 409);
});
test("full: waitlist, and approving from there works", async () => {
  await s.doIt.full(); const b = browser(); await link(b, "a@example.test"); const { token } = await b.call("/api/account/request", form()); assert.equal((await ticket(b, token)).status, "waitlist");
  await s.doIt.approve(token); assert.equal((await ticket(b, token)).status, "approved");
});
test("too many emails to one address stops", async () => {
  const b = browser(); let last; for (let i = 0; i < 10; i++) { await s.DB.prepare("DELETE FROM hits WHERE k LIKE 'a:incool:%'").run(); last = await b.call("/api/account/start", { email: "a@example.test" }); } assert.equal(last.error, "slow"); assert.equal(s.google.mails.length, 8);
});
test("photo: only a small JPEG, and it can be removed", async () => {
  const b = browser(); await link(b, "a@example.test"); await b.call("/api/account/request", form()); const jpeg = "/9j/" + "A".repeat(200);
  assert.equal((await b.call("/api/account/photo", { jpeg: "<svg>" + jpeg })).error, "photo"); await b.call("/api/account/photo", { jpeg }); assert.equal((await b.call("/api/account/me")).photo, jpeg);
  await b.call("/api/account/photo", { jpeg: null }); assert.equal((await b.call("/api/account/me")).photo, null);
});
test("Gmail down: an honest answer, and trying again works", async () => {
  const b = browser(); s.google.fail = 500; assert.equal((await b.call("/api/account/start", { email: "a@example.test" })).error, "mail"); s.google.fail = 0; assert.equal((await link(b, "a@example.test")).in, true);
  assert.ok(!s.logs.join(" ").includes("a@example.test"));
});
test("password: log in without an email, wrong and unknown look the same, never readable", async () => {
  await fresh(); const a = browser(), m = "pw@example.test"; await link(a, m); for (const p of ["short", "password1", "aaaaaaaaaa", "pw@example.test", 12345678]) assert.equal((await a.call("/api/account/request", form({ ig: "pw.p", password: p }))).http, 409);
  const r = await a.call("/api/account/request", form({ ig: "pw.p" })); assert.equal(r.ok, true); const row1 = await s.DB.prepare("SELECT pw_salt, pw_hash FROM accounts WHERE email = ?").bind(m).first(); assert.match(row1.pw_hash, /^[0-9a-f]{64}$/); assert.equal(row1.pw_salt.length, 32);
  const n = s.google.mails.length, b = browser(), x = await b.call("/api/account/login", { email: " PW@example.test ", password: "Correct horse 7" }); assert.equal(x.token, r.token); assert.match(x.set, /HttpOnly; Secure; SameSite=Lax/); assert.equal((await b.call("/api/account/me")).email, m); assert.equal(s.google.mails.length, n);
  const c = browser(), w = await c.call("/api/account/login", { email: m, password: "Correct horse 8" }), u = await c.call("/api/account/login", { email: "nobody@example.test", password: "Correct horse 7" }); assert.deepEqual([w.http, w.error, w.set || ""], [u.http, u.error, u.set || ""]); assert.equal(w.error, "wrong");
  assert.equal((await b.call("/api/account/password", { password: "Another good 1" })).http, 401); // only right after the click in the email
  assert.doesNotMatch(JSON.stringify(x), /pw_|Correct/);
});
test("forgot password: email, new one, old one and other devices out, once", async () => {
  await fresh(); const m = "forgot@example.test", a = browser(); await link(a, m); await a.call("/api/account/request", form({ ig: "for.got" })); await fresh();
  const b = browser(); await b.call("/api/account/start", { email: m, forgot: true }); const k = /#pw\.([0-9a-f]{64})/.exec(s.google.mails.at(-1).text)[1]; assert.doesNotMatch(s.google.mails.at(-1).text, /One click/); await b.call("/api/account/confirm", { k });
  assert.equal((await b.call("/api/account/password", { password: "1234567" })).http, 409); assert.equal((await b.call("/api/account/password", { password: "Brand new one 2" })).ok, true); assert.equal((await b.call("/api/account/password", { password: "Brand new one 3" })).http, 401);
  assert.equal((await a.call("/api/account/me")).in, false); assert.equal((await b.call("/api/account/me")).in, true); const c = browser(); assert.equal((await c.call("/api/account/login", { email: m, password: "Correct horse 7" })).error, "wrong"); assert.equal((await c.call("/api/account/login", { email: m, password: "Brand new one 2" })).in, true);
});
test("guessing passwords stops, also many at once, and a guest without account has none", async () => {
  await fresh(); const a = browser(); await link(a, "g@example.test"); assert.equal((await a.call("/api/account/request", form({ ig: "gue.st", guest: true, password: undefined }))).guest, true); const b = browser(); assert.equal((await b.call("/api/account/login", { email: "g@example.test", password: "" })).error, "wrong");
  const r = await Promise.all(Array.from({ length: 14 }, (_, i) => b.call("/api/account/login", { email: "g@example.test", password: "guess number " + i }))); assert.equal(r.filter((x) => x.http === 429).length, 6); await fresh();
});
test("past events: came, missed, and silent about someone else's", async () => {
  await fresh(); const a = browser(), m = "missed@example.test"; await link(a, m); assert.deepEqual((await a.call("/api/account/me")).events, []); await a.call("/api/account/request", form({ ig: "mis.sed" }));
  const e = (await a.call("/api/account/me")).events; assert.ok(e.length > 0); assert.ok(e.every((x) => x.status === "missed" && x.code === null && x.name && x.starts_at));
});
test("Instagram photo: only for who once messaged us, only a real photo, never again after removing", async () => {
  await fresh(); await s.DB.prepare("UPDATE event SET ig_token = 't'").run(); const jpg = new Uint8Array(3000).fill(7); jpg.set([255, 216, 255]);
  const go = async (n, ig, set, pic = jpg) => { await fresh(); s.google.ig = set; s.google.pic = pic; const b = browser(); await link(b, n + "@example.test"); assert.equal((await b.call("/api/account/request", form({ ig: n }))).ok, true); return { b, photo: (await b.call("/api/account/me")).photo }; };
  const know = (n) => s.DB.prepare("INSERT INTO people (ig, name, igsid, last_dm_at) VALUES (?, 'x', '99', 1)").bind("@" + n).run(), url = (h) => "https://" + h + "/a.jpg";
  assert.equal((await go("pic.none", 0, { username: "pic.none", profile_pic: url("scontent.cdninstagram.com") })).photo, null);
  await know("pic.yes"); const y = await go("pic.yes", 1, { username: "pic.yes", profile_pic: url("scontent.cdninstagram.com") }); assert.match(y.photo, /^\/9j\//);
  await y.b.call("/api/account/photo", { jpeg: null }); assert.equal((await y.b.call("/api/account/me")).photo, null);
  await know("pic.name"); assert.equal((await go("pic.name", 1, { username: "someone.else", profile_pic: url("scontent.cdninstagram.com") })).photo, null);
  await know("pic.host"); assert.equal((await go("pic.host", 1, { username: "pic.host", profile_pic: url("evil.test") })).photo, null);
  await know("pic.html"); assert.equal((await go("pic.html", 1, { username: "pic.html", profile_pic: url("scontent.cdninstagram.com") }, new TextEncoder().encode("<html>".repeat(99)))).photo, null);
  await know("pic.err"); assert.equal((await go("pic.err", 1, { error: { message: "User consent is required" } })).photo, null); s.google.ig = null; await s.DB.prepare("UPDATE event SET ig_token = NULL").run();
});
test("no password in the form: the first one after the ticket, without a new email. After that only through the email", async () => {
  await fresh(); const a = browser(), m = "later@example.test"; await link(a, m); assert.equal((await a.call("/api/account/request", form({ ig: "la.ter", password: undefined }))).ok, true); assert.equal((await a.call("/api/account/me")).account.pw, false);
  const b = browser(); for (const p of ["", " ", "Correct horse 7", null]) assert.equal((await b.call("/api/account/login", { email: m, password: p })).in, undefined); assert.equal((await b.call("/api/account/password", { password: "Correct horse 7" })).http, 401);
  await s.DB.prepare("UPDATE auth_sessions SET code_at = 1").run(); assert.equal((await a.call("/api/account/password", { password: "short" })).http, 409);
  const two = await Promise.all([a.call("/api/account/password", { password: "Correct horse 7" }), a.call("/api/account/password", { password: "Correct horse 8" })]); assert.equal(two.filter((x) => x.ok).length, 1); const right = two[0].ok ? "7" : "8";
  assert.equal((await a.call("/api/account/me")).account.pw, true); assert.equal((await b.call("/api/account/login", { email: m, password: "Correct horse " + right })).in, true); assert.equal((await a.call("/api/account/password", { password: "Another good 1" })).http, 401);
});
test("an email with a password: ask for it, send nothing. Forgot still sends, and the limit stops trying many emails", async () => {
  await fresh(); const a = browser(), m = "known@example.test"; await link(a, m); assert.equal((await a.call("/api/account/request", form({ ig: "kno.wn" }))).ok, true); const n = s.google.mails.length, b = browser();
  const r = await b.call("/api/account/start", { email: "Known@example.test" }); assert.equal(r.ok, true); assert.equal(r.password, true); assert.equal(r.email, undefined); assert.equal(s.google.mails.length, n); assert.equal((await b.call("/api/account/me")).in, false);
  assert.equal((await b.call("/api/account/start", { email: "new@example.test" })).password, undefined); await s.DB.prepare("DELETE FROM hits WHERE k LIKE 'a:incool:%'").run(); assert.equal((await b.call("/api/account/start", { email: m, forgot: true })).password, undefined); assert.equal(s.google.mails.length, n + 2);
  let last; for (let i = 0; i < 24; i++) last = await b.call("/api/account/start", { email: m }); assert.equal(last.error, "slow");
});
test("Instagram is a choice: without one you sign up, pay and get in, and two such people never mix", async () => {
  const a = browser(), b = browser(); await link(a, "a@example.test"); await link(b, "b@example.test");
  const x = await a.call("/api/account/request", form({ ig: "" })), y = await b.call("/api/account/request", form({ name: "Bea Neri", ig: undefined })); assert.equal(x.ok, true); assert.equal(y.ok, true); assert.notEqual(x.token, y.token);
  assert.deepEqual([(await row(x.token)).ig, (await row(x.token)).status, (await row(y.token)).status], ["", "approved", "approved"]);
  assert.equal((await a.call("/api/account/request", form({ ig: "" }))).token, x.token); // the same person again: the same place
  const m = await a.call("/api/account/me"); assert.equal(m.account.ig, ""); assert.equal(m.token, x.token); assert.equal((await b.call("/api/account/me")).token, y.token);
  await s.doIt.paid(x.token); const t = await ticket(a, x.token); assert.equal(t.status, "paid"); assert.ok(t.code); assert.equal(t.ig, "");
  assert.equal((await s.DB.prepare("SELECT COUNT(*) n FROM people WHERE ig = '' OR ig LIKE '@~%'").first()).n, 0);
});
test("marketeer without Instagram: own link, friends without Instagram count once each, who came before does not", async () => {
  const a = browser(); await link(a, "m@example.test"); const { token } = await a.call("/api/account/request", form({ name: "Mia Verdi", ig: "" }));
  assert.equal((await a.call("/api/pr/ask", { token })).state, "ok"); let t = await ticket(a, token); assert.equal(t.pr.state, "ok"); assert.equal(t.pr.slug, "mia");
  await s.DB.prepare("INSERT INTO guests (token, code, event, name, ig, status, email, created_at) VALUES ('oldoldoldoldoldoldoldold', 'OLD-1', 'OLD', 'Old Friend', '', 'in', 'f3@example.test', 1)").run();
  for (const i of [1, 2, 3]) { await fresh(); const f = browser(); await link(f, `f${i}@example.test`); const r = await f.call("/api/account/request", form({ name: "Friend " + "ABC"[i - 1], ig: "", pr: "mia" })); assert.equal(r.ok, true); await s.doIt.paid(r.token); }
  t = await ticket(a, token); assert.deepEqual([t.pr.friends.length, t.pr.counted, t.pr.back], [3, 2, 2]); assert.ok(!/@~/.test(JSON.stringify(t)));
  const other = browser(); await link(other, "z@example.test"); const z = await other.call("/api/account/request", form({ name: "Zoe Blu", ig: "" })); assert.equal((await ticket(other, z.token)).pr.state, "none"); // nobody else without Instagram gets their link
});
test("someone we blocked does not get in by leaving the Instagram empty", async () => {
  await s.DB.prepare("INSERT INTO people (ig, name, blocked, created_at) VALUES ('@bad.guest', 'Bad', 1, 1)").run(); await s.DB.prepare("INSERT INTO guests (token, code, event, name, ig, status, email, email_verified_at, created_at) VALUES ('badbadbadbadbadbadbadbad', 'BAD-1', 'OLD', 'Bad', '@bad.guest', 'in', 'bad@example.test', 1, 1)").run();
  const b = browser(); await link(b, "bad@example.test"); assert.equal((await b.call("/api/account/request", form({ ig: "" }))).http, 409);
});
test("old ticket links open the same ticket on the homepage, the page never shows a crew card to guests", async () => {
  const go = async (p) => { const r = await s.mf.dispatchFetch(O + p, { redirect: "manual" }); return [r.status, r.headers.get("location")]; }, t = "ab12".repeat(6);
  for (const [p, l] of [["/ticket?t=" + t, "/#t." + t], ["/ticket.html?t=" + t, "/#t." + t], ["/biglietto.html?t=" + t, "/italian#t." + t], ["/ticket", "/#request"], ["/pr", "/#request"], ["/ticket?t=//evil.test", "/#request"]]) assert.deepEqual(await go(p), [302, l], p);
  assert.ok(!(await (await s.mf.dispatchFetch(O + "/")).text()).includes("cwc open"));
});
test("signed up before: 5 euro off by itself, found by WhatsApp, full name or email, once per person", async () => {
  await fresh(); const old = (t, n, ig, ph, st = "removed") => s.DB.prepare("INSERT INTO guests (token, code, event, name, ig, phone, status, ticket, price, created_at) VALUES (?1, ?1, 'OLDX', ?2, ?3, ?4, ?5, 'early', 10, 1)").bind(t.repeat(12), n, ig, ph, st).run();
  await old("x1", "Paola Prima", "@paola.old", "+39 333 111 2223", "declined"); await old("x2", "Nicolò De Santis", "@nico.old", ""); await old("x3", "Solo", "@solo.old", "");
  const join = async (mail, o) => { const b = browser(); await link(b, mail); const r = await b.call("/api/account/request", form({ ig: "", password: undefined, ...o })); assert.equal(r.ok, true, JSON.stringify(r)); return { b, t: r.token, x: await ticket(b, r.token) }; };
  const paola = await join("paola@example.test", { name: "P. Prima", phone: "3331112223" }); assert.equal(paola.x.offer, 5);
  assert.equal((await join("nico@example.test", { name: "nicolo de santis" })).x.offer, 5);
  assert.equal((await join("solo@example.test", { name: "Solo" })).x.offer, 0); // one word is no full name
  assert.equal((await join("new@example.test", { name: "Really New" })).x.offer, 0);
  assert.equal((await join("twin@example.test", { name: "Paola Prima" })).x.offer, 0); // the same old guest a second time
  // their place ended: the 5 euro goes along to the next try
  await s.DB.prepare("UPDATE guests SET status = 'released' WHERE token = ?").bind(paola.t).run(); const again = await paola.b.call("/api/account/request", { rules: true }); assert.equal((await ticket(paola.b, again.token)).offer, 5);
  // a price typed by hand is what they pay, and crew gets no 5 euro on top
  await s.DB.prepare("UPDATE guests SET ticket = 'special', price = 8 WHERE token = ?").bind(again.token).run(); assert.equal((await ticket(paola.b, again.token)).offer, 0);
  await s.DB.prepare("DELETE FROM guests WHERE event = 'OLDX'").run();
});
test("a new price counts for who signs up after it, the others keep theirs", async () => {
  await fresh(); const go = async (m) => { const b = browser(); await link(b, m); const r = await b.call("/api/account/request", form({ name: "Test " + m, ig: "" })); return { b, t: r.token }; };
  const a = await go("p1@example.test"), before = (await ticket(a.b, a.t)).price; await s.DB.prepare("UPDATE event SET price_early = 17.5, cap_early = NULL, price_normal = NULL, price_late = NULL").run();
  const c = await go("p2@example.test"); assert.equal((await ticket(c.b, c.t)).price, 17.5); assert.equal((await ticket(a.b, a.t)).price, before); assert.notEqual(before, 17.5);
});
test("photos: only with the confirmed email, only of nights you had a ticket for", async () => {
  await fresh(); await s.DB.prepare("INSERT INTO history (name, tag, closed_at, photos_url, photos_until) VALUES ('Night A', 'PHA', 2, 'https://photos.example/a', ?1), ('Night B', 'PHB', 1, 'https://photos.example/b', ?1), ('Night C', 'PHC', 1, 'https://photos.example/c', 5)").bind(Date.now() + 9e8).run();
  const g = (t, ev, st) => s.DB.prepare("INSERT INTO guests (token, code, event, name, ig, status, created_at, email, email_verified_at) VALUES (?1, ?1, ?2, 'Foto Guest', '@foto', ?3, 1, 'foto@example.test', 1)").bind(t.repeat(12), ev, st).run(); await g("f1", "PHA", "in"); await g("f2", "PHB", "removed"); await g("f3", "PHC", "in");
  const b = browser(); assert.equal((await b.call("/api/account/photos", {})).error, "login"); for (const x of [{ ig: "@foto" }, { name: "Foto Guest" }]) assert.equal((await b.call("/api/photos", x)).albums, undefined);
  await link(b, "foto@example.test"); const r = await b.call("/api/account/photos", {}); assert.deepEqual([r.gone, r.albums.map((a) => a.title)], [true, ["Night A"]]);
  const o = browser(); await link(o, "other@example.test"); assert.deepEqual((await o.call("/api/account/photos", {})).albums, []);
  const go = await s.mf.dispatchFetch(O + "/photos", { redirect: "manual" }); assert.deepEqual([go.status, go.headers.get("location")], [302, "/#photos"]);
});
test("nobody can join the crew by themselves", async () => {
  await fresh(); const b = browser(), n = () => s.DB.prepare("SELECT COUNT(*) n FROM crew").first("n").catch(() => 0), was = await n(); const r = await b.call("/api/crew/signup", { name: "Sneaky One", ig: "@sneaky", user: "sneaky", password: "long password 1" }); assert.notEqual(r.ok, true); assert.equal(await n(), was);
  assert.ok(!/Join the crew|signup/.test(await (await s.mf.dispatchFetch(O + "/crew")).text()));
});
test("ticket email: only the name, the QR code and the button, and everybody gets their own", async () => {
  await fresh(); const { createRequire } = await import("node:module"), R = createRequire(import.meta.url), sharp = createRequire(path.resolve(process.env.TOOLS, "x.js"))("sharp"), jsQR = R("../public/vendor/jsQR.js");
  const scan = async (src) => { const { data, info } = await sharp(Buffer.from(src.split(",")[1], "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data; };
  const tag = await s.DB.prepare("SELECT tag FROM event").first("tag"), people = [["qa", "en"], ["qb", "it"], ["qc", "en"]].map(([x, lang], i) => ({ t: x.repeat(12), code: "PP-TEST-QR0" + i, email: x + "qr@example.test", lang, name: ["Anna O'Neil", "Zoë <b>Q</b>", "Maria Bianchi"][i] }));
  for (const p of people) await s.DB.prepare("INSERT INTO guests (token, code, event, name, ig, status, created_at, email, email_verified_at, lang) VALUES (?1, ?2, ?3, ?6, '@' || ?2, 'paid', 1, ?4, 1, ?5)").bind(p.t, p.code, tag, p.email, p.lang, p.name).run();
  const from = s.google.mails.length; await s.tick(); const got = s.google.mails.slice(from); assert.equal(got.length, 3);
  for (const p of people) {
    const m = got.find((x) => x.to === p.email), html = readMail(m), b = browser(), src = /<img src="(data:image\/png;base64,[^"]+)" width="300"/.exec(html)[1];
    assert.doesNotMatch(html, /cid:/); assert.equal((m.raw.match(/Content-ID: <qr>/g) || []).length, 1); assert.equal((m.raw.match(/Content-ID: </g) || []).length, 4);
    const site = (await ticket(b, p.t)).qr; assert.ok(site.endsWith("#" + p.code)); assert.equal(await scan(src), site); // the same QR code as on the website, of this guest
    assert.ok(html.indexOf('width="300"') < html.lastIndexOf("#t." + p.t)); assert.ok(!html.includes("<b>Q</b>")); const hi = p.lang === "it" ? `Ciao ${p.name.split(" ")[0]}, ci vediamo a Test Night.` : `Hi ${p.name.split(" ")[0]}, see you at Test Night.`; assert.ok(html.includes(">" + hi.replace(/'/g, "&#39;") + "</h1>") && m.text.includes(hi)); assert.match(m.text, new RegExp(p.code)); assert.match(m.subject, p.lang === "it" ? /Ci sei/ : /You’re going/);
    for (const o of people) if (o !== p) assert.ok(!m.raw.includes(o.t) && !m.html.includes(o.code) && !m.text.includes(o.name.split(" ")[0]) && !m.html.includes(o.name.split(" ")[0]));
  }
  await s.tick(); assert.equal(s.google.mails.length, from + 3);
  const { ticketMail } = await import("../src/account.js"), C = globalThis.CompressionStream, log = console.error, mail = () => ticketMail("https://x.test", { token: "t", code: "PP-AB-12" }, "en", { name: "N", date: "1", doors: "2" }, "");
  try { globalThis.CompressionStream = undefined; console.error = () => {}; const m = await mail(); assert.ok(m.html.includes("PP-AB-12") && !m.html.includes("cid:qr") && !m.pictures.some((x) => x.id === "qr")); } finally { globalThis.CompressionStream = C; console.error = log; } // no picture: the code in letters
  assert.ok((await mail()).html.includes("cid:qr"));
});
test("emails are personal: the first name from the account, never one that somebody typed", async () => {
  await fresh(); const m = "personal@example.test", a = browser(), last = () => s.google.mails.at(-1), cool = () => s.DB.prepare("DELETE FROM hits WHERE k LIKE 'a:incool:%'").run();
  await a.call("/api/account/start", { email: m, name: "Typed Name" }); assert.match(last().text, /Good to have you here\./); assert.equal(last().subject, "Confirm your email"); assert.ok(!/Typed|undefined|null/.test(last().text + last().html)); await a.call("/api/account/confirm", { k: key() });
  const r = await a.call("/api/account/request", form({ ig: "per.sonal", name: "Giulia D'Amico" })); await s.tick(); assert.match(last().text, /Hi Giulia, good to have you with us\./); assert.match(last().text, /Pay \d+€/);
  await cool(); await a.call("/api/account/start", { email: m, forgot: true, name: "Typed Name" }); assert.match(last().text, /Hi Giulia, forgot your password\? It happens\./); assert.match(last().text, /30 minutes/); assert.match(last().html, /<h1[^>]*>Hi Giulia, forgot/); assert.ok(!last().text.includes("Typed"));
  await s.DB.prepare("UPDATE accounts SET pw_hash = '' WHERE email = ?").bind(m).run(); await cool(); await a.call("/api/account/start", { email: m, lang: "it" }); assert.match(last().text, /Ciao Giulia, che bello rivederti\./); assert.equal(last().subject, "Accedi a PerugiaParty");
  await cool(); await a.call("/api/account/start", { email: m, lang: "en" }); assert.match(last().text, /Hi Giulia, good to see you again\./); assert.equal(last().subject, "Log in to PerugiaParty"); assert.ok(!/Confirm your email|undefined/.test(last().text + last().html)); // they already have an account: nothing to confirm
  await cool(); await a.call("/api/account/start", { email: "nobody@example.test", forgot: true }); assert.match(last().text, /\n\nForgot your password\? It happens\./); assert.ok(r.ok);
  const { linkMail } = await import("../src/account.js"), odd = linkMail("https://x.test", "k", "en", "in", "<img/src=x> B"); assert.ok(!odd.html.includes("<img/src=x>")); assert.ok(linkMail("https://x.test", "k", "en", "in", "A".repeat(200)).text.length < 400);
});
test("the event is already in the page, safely, and an unchanged page is not sent twice", async () => {
  await s.DB.prepare("UPDATE event SET name = '</script><script>alert(1)</script>'").run(); const r = await s.mf.dispatchFetch(O + "/"), h = await r.text(), m = /<script>window\.ppEv=(.*?)<\/script>/.exec(h);
  assert.equal(JSON.parse(m[1]).name, "</script><script>alert(1)</script>"); assert.ok(!h.includes("<script>alert(1)")); const tag = r.headers.get("etag"); assert.match(tag, /^W\/"[0-9a-f]{32}"$/);
  assert.equal((await s.mf.dispatchFetch(O + "/", { headers: { "if-none-match": tag } })).status, 304); await s.DB.prepare("UPDATE event SET name = 'Other'").run(); assert.equal((await s.mf.dispatchFetch(O + "/", { headers: { "if-none-match": tag } })).status, 200);
  for (const p of ["/italian", "/erasmus"]) assert.match(await (await s.mf.dispatchFetch(O + p)).text(), /window\.ppEv=\{/);
  const { createRequire } = await import("node:module"), X = createRequire(import.meta.url)("../tools/app-texts.cjs"); for (const f of ["live.js", "updates.js"]) { assert.ok(h.includes(`/${f}?v=${X.version(f)}"`), "run tools/make-app.cjs again: " + f); assert.match((await s.mf.dispatchFetch(O + `/${f}?v=1`)).headers.get("cache-control"), /immutable/); assert.doesNotMatch((await s.mf.dispatchFetch(O + "/" + f)).headers.get("cache-control") || "", /immutable/); }
  for (const k of ["terms", "termini", "privacy"]) assert.ok(h.includes(JSON.stringify(X.legal(k)).slice(1, -1).replace(/<\//g, "<\\/")), "pop-up is not the real page: " + k);
});
test("who has a paid ticket hears about the next event, who stopped never does again, crew and unpaid neither", async () => {
  const U = await import("../src/updates.js"), env = { UPDATES_MAIL: "on", AUTH_SECRET: "k".repeat(40), DB: s.DB }, all = () => s.DB.prepare("SELECT * FROM updates_list WHERE lang = 'it' ORDER BY created_at").all().then((r) => r.results);
  await U.addCustomer(env, "paid@example.test", "it"); await U.addCustomer(env, "paid@example.test", "it"); let l = await all(); assert.equal(l.length, 1); assert.ok(l[0].confirmed_at); await U.addCustomer({ ...env, UPDATES_MAIL: undefined }, "off@example.test", "it"); assert.equal((await all()).length, 1);
  await s.DB.prepare("UPDATE updates_list SET stopped_at = 5 WHERE email = 'paid@example.test'").run(); await U.addCustomer(env, "paid@example.test", "it"); assert.equal((await all())[0].stopped_at, 5);
  await U.cleanUpdates(env); l = await all(); assert.equal(l.length, 1); assert.match(l[0].email, /^gone:/); await U.cleanUpdates(env); await U.addCustomer(env, "paid@example.test", "it"); l = await all(); assert.equal(l.length, 1); assert.match(l[0].email, /^gone:/); assert.ok(l[0].stopped_at);
  await s.DB.prepare("DELETE FROM updates_list").run();
});
test("shared links: the picture in the page exists, and Google gets the event only when there is one", async () => {
  await s.DB.prepare("UPDATE event SET name = 'Neon </script>', published = 1, starts_at = '2099-02-06T23:00:00+01:00', doors = '23:00', area = 'Secret', price_early = 10").run(); const PG = [["/", "en"], ["/italian", "it"], ["/erasmus", "er"]], page = async (p) => (await s.mf.dispatchFetch(O + p)).text();
  const events = (h) => [...h.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).filter((x) => x["@type"] === "Event");
  for (const [p, l] of PG) { const h = await page(p), u = [...h.matchAll(/https:\/\/perugiaparty\.com(\/[^"\\ ]+\.(?:jpg|png|webp))/g)].map((m) => m[1]);
    assert.ok(h.includes(`property="og:image" content="https://perugiaparty.com/share-${l}.jpg"`), p); assert.ok(!h.includes("og-image")); for (const x of new Set(u)) assert.equal((await s.mf.dispatchFetch(O + x)).status, 200, x);
    const e = events(h); assert.equal(e.length, 1, p); assert.equal(e[0].name.startsWith("Neon </script>"), true); assert.ok(!/secret|private|guest list|#sign-up|price|offers/i.test(JSON.stringify(e[0]))); }
  await s.DB.prepare("UPDATE event SET published = 0").run(); for (const [p] of PG) assert.equal(events(await page(p)).length, 0, p); await s.DB.prepare("UPDATE event SET name = 'Other', published = 1").run();
});
test("http and www go straight to the real address, a local test site does not", async () => {
  const to = async (u) => { const r = await s.mf.dispatchFetch(u, { redirect: "manual" }); await r.arrayBuffer(); return [r.status, r.headers.get("location")]; };
  for (const u of ["http://perugiaparty.com", "http://www.perugiaparty.com", "https://www.perugiaparty.com"]) assert.deepEqual(await to(u + "/italian?a=1"), [301, "https://perugiaparty.com/italian?a=1"]);
  assert.equal((await to("https://perugiaparty.com/italian"))[0], 200); assert.equal((await to("http://localhost/italian"))[0], 200);
});
