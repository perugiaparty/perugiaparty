// "Get notified" on the real Worker with an empty local database and a fake Google. No real email can leave.
// TOOLS=<folder with node_modules/miniflare> node --test tests/updates.test.mjs
import { test, before, after, beforeEach } from "node:test"; import assert from "node:assert/strict";
import { boot } from "./updates.server.mjs";
let s, off, bare, only, n = 0; const O = "https://perugiaparty.com", KEYS = "UPDATE event SET turnstile_site_key = 'site', turnstile_secret = 'secret' WHERE id = 1";
const post = async (x, p, body, h = {}) => { const r = await x.mf.dispatchFetch(O + "/api/updates/" + p, { method: "POST", headers: { origin: O, "content-type": "application/json", "cf-connecting-ip": "10.1.0." + n, ...h }, body: typeof body === "string" ? body : JSON.stringify(body) }); const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {} return { status: r.status, d, t }; };
const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (!(await f())) { if (Date.now() > end) throw new Error("waited too long"); await new Promise((r) => setTimeout(r, 25)); } };
const calm = async (x) => { let b = -1, same = 0; for (let i = 0; i < 80 && same < 4; i++) { const c = x.google.mails.length; same = c === b ? same + 1 : 0; b = c; await new Promise((r) => setTimeout(r, 25)); } }; // the email leaves after the answer
const join = async (email, o = {}, h) => { const r = await post(s, "join", { email, lang: "en", turnstile: "human-ok", ...o }, h); await calm(s); return r; };
const rows = async (q = "SELECT * FROM updates_list") => (await s.DB.prepare(q).all()).results;
before(async () => { [s, off, bare, only] = await Promise.all([boot({ sql: KEYS }), boot({ vars: { UPDATES_MAIL: "" }, sql: KEYS }), boot({ sql: "UPDATE event SET turnstile_site_key = NULL" }), boot({ vars: { TEST_MODE: "on", MAIL_ONLY_TO: "me@example.test", SITE: "http://localhost:8792" }, sql: "UPDATE event SET turnstile_site_key = NULL" })]);
  for (const c of ["email TEXT", "email_verified_at INTEGER"]) await s.DB.prepare("ALTER TABLE guests ADD COLUMN " + c).run(); }); // from the accounts migration
after(() => Promise.all([s, off, bare, only].map((x) => x.mf.dispose())));
const open = (o = {}) => { const e = { name: "Neon & Night", requests_open: 1, published: 1, starts_at: "2099-02-06T23:00:00+01:00", doors: "23:00", price_early: 10, price_normal: 12, ...o }, k = Object.keys(e); return s.DB.prepare(`UPDATE event SET ${k.map((x) => x + " = ?").join(", ")} WHERE id = 1`).bind(...k.map((x) => e[x])).run(); };
beforeEach(async () => { n++; await open({ requests_open: 0 }); s.google.mails.length = 0; s.google.fail = 0; for (const t of ["updates_list", "hits"]) await s.DB.prepare("DELETE FROM " + t).run(); });

test("join, confirm and stop", async () => {
  await open(); assert.deepEqual((await join(" Anna@Example.test ")).d, { ok: true, open: true });
  const m = s.google.mails[0]; assert.equal(s.google.mails.length, 1); assert.equal(m.to, "anna@example.test"); assert.equal(m.from, "PerugiaParty <party@example.test>"); assert.equal(m.subject, "Confirm your email · Neon & Night");
  assert.ok(m.html.includes(O + "/updates#confirm." + m.key) && m.html.includes("#stop." + m.key)); assert.match(m.raw, /List-Unsubscribe: <https:\/\/perugiaparty\.com\/api\/updates\/stop\?k=[0-9a-f]{64}>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n/);
  let r = (await rows())[0]; assert.equal(r.confirmed_at, null); assert.ok(!JSON.stringify(r).includes(m.key));
  assert.equal((await post(s, "confirm", { k: m.key })).d.ok, true); r = (await rows())[0]; assert.ok(r.confirmed_at && !r.stopped_at);
  assert.equal((await post(s, "stop", { k: m.key })).d.ok, true); assert.ok((await rows())[0].stopped_at);
  assert.equal((await post(s, "confirm", { k: m.key })).d.ok, true); assert.equal((await rows())[0].stopped_at, null);
});
test("the pictures travel inside the email", async () => {
  for (const lang of ["en", "it"]) await join(lang + "@example.test", { lang });
  for (const m of s.google.mails) {
    assert.match(m.raw, /Content-Type: multipart\/related/); assert.ok(!/<img[^>]+src="(?!cid:)/.test(m.html));
    const used = [...m.html.matchAll(/src="cid:(\w+)"/g)].map((x) => x[1]), inside = [...m.raw.matchAll(/Content-ID: <(\w+)>/g)].map((x) => x[1]); assert.deepEqual(used, ["hero", "go", "night"]); assert.deepEqual(inside, used);
    for (const p of m.raw.split("Content-Disposition: inline").slice(1)) { const j = Buffer.from(p.split("\r\n\r\n")[1].split("\r\n--")[0], "base64"); const png = j[0] === 0x89; assert.equal(j.readUInt16BE(0), png ? 0x8950 : 0xffd8); assert.equal(j.readUInt16BE(j.length - 2), png ? 0x6082 : 0xffd9); }
    assert.match(m.raw, /--inPerugiaPartyPictures--\r\n$/); // whole pictures, nothing cut off
    assert.ok(m.raw.length < 700e3 && !/[^\r\n]{999}/.test(m.raw)); assert.ok(m.html.length < 100e3); // Gmail cuts longer ones
  }
});
test("four different emails", async () => {
  await open(); await join("a@example.test"); let m = s.google.mails[0]; assert.equal(m.subject, "Confirm your email · Neon & Night"); for (const x of ["Neon &#38; Night", "06/02/2099", "23:00", "#confirm.", "#stop."]) assert.ok(m.html.includes(x), x); assert.ok(!m.html.includes("€")); // no price
  assert.equal((await post(s, "confirm", { k: m.key })).d.open, true); await open({ requests_open: 0 }); assert.equal((await post(s, "confirm", { k: m.key })).d.open, false);
  const { openEvent, confirmMail, signupMail, newsMail, discountMail } = await import("../src/updates.js"), k = "a".repeat(64), base = { name: "Neon", published: 1, requests_open: 1, starts_at: "2099-02-06T23:00:00+01:00", price_early: 10 };
  for (const o of [{ published: 0 }, { requests_open: 0 }, { starts_at: "2020-01-01T23:00:00+01:00" }, { starts_at: null }, { name: "" }]) assert.equal(openEvent({ ...base, ...o }), null); assert.equal(openEvent(null), null);
  assert.deepEqual(openEvent({ ...base, price_early: null, doors: "late" }), { name: "Neon", date: "06/02/2099", doors: "" }); // nothing is made up
  for (const lang of ["en", "it"]) { const e = openEvent({ ...base, name: "<b>Neon</b>" }), news = { title: "It <i>is</i> out", text: "a & b" }, all = [confirmMail(O, k, lang), signupMail(O, k, lang, e), newsMail(O, k, lang, news, e), newsMail(O, k, lang, news, null), discountMail(O, k, lang, e, "")];
    assert.equal(new Set(all.map((x) => x.pictures[0].data)).size, 4); for (const x of all) { assert.ok(!/<b>|<i>|undefined|null/.test(x.html + x.text.replace(/<b>Neon<\/b>|<i>is<\/i>/g, ""))); assert.equal(x.headers.length, 2); assert.ok(x.text.includes("#stop." + k)); } }
});
test("the poster with the title, when the admin panel made one", async () => {
  const jpg = "/9j/" + "A".repeat(300), put = (x) => s.DB.prepare("INSERT OR REPLACE INTO updates_posters (kind, title, jpg, created_at) VALUES ('sign', 'Neon & Night', ?, 1)").bind(x).run();
  await open(); await put(jpg); await join("a@example.test"); let m = s.google.mails[0]; assert.ok(m.raw.replace(/\r\n/g, "").includes(jpg)); assert.match(m.html, /alt="Neon &#38; Night\. Confirm my email"/); assert.ok(!m.html.includes('class="t"'));
  for (const bad of ["<script>", "/9j/\r\nBcc: x@example.test", "/9j/=AAAA"]) { await put(bad); await s.DB.prepare("DELETE FROM hits").run(); await join("a@example.test"); m = s.google.mails.at(-1); assert.match(m.html, /class="t"[^>]*>Neon &#38; Night</); assert.ok(!m.raw.includes("Bcc")); }
  await s.DB.prepare("DELETE FROM updates_posters").run();
});
test("the emails follow the accessibility rules", async () => {
  const u = await import("../src/updates.js"), k = "a".repeat(64), e = u.openEvent({ name: "Neon", published: 1, requests_open: 1, starts_at: "2099-02-06T23:00:00+01:00", price_early: 10 });
  for (const lang of ["en", "it"]) for (const m of [u.confirmMail(O, k, lang), u.signupMail(O, k, lang, e), u.newsMail(O, k, lang, { title: "Out", text: "x" }, e), u.discountMail(O, k, lang, e, "")]) {
    assert.ok(!/<table(?![^>]*role="presentation")/.test(m.html)); assert.ok(!/<img(?![^>]*alt="[^"]+")/.test(m.html)); assert.ok((m.html.match(/<h1/g) || []).length <= 1);
    assert.equal(m.html.split('lang="' + lang + '" dir="ltr"').length, 3); assert.match(m.html, /<title>[^<]+<\/title>/); assert.ok(m.html.length < 60e3); assert.ok(!/display:\s*(flex|grid)|<svg|\.webp|http:\/\//.test(m.html));
  }
});
test("Italian email", async () => { await open(); await join("a@example.test", { lang: "it" }); assert.equal(s.google.mails[0].subject, "Conferma la tua email · Neon & Night"); assert.ok(s.google.mails[0].html.includes('lang="it"')); });
test("a mail program can stop by itself, without our page", async () => {
  await open(); await join("a@example.test"); const k = s.google.mails[0].key; await post(s, "confirm", { k });
  const r = await s.mf.dispatchFetch(O + "/api/updates/stop?k=" + k, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }); assert.equal(r.status, 200); await r.text(); assert.ok((await rows())[0].stopped_at);
  const g = await s.mf.dispatchFetch(O + "/api/updates/stop?k=" + k); assert.equal(g.status, 404); await g.text();
});
test("someone on the list stays on it, gets the same answer, and the old links keep working", async () => {
  await open(); await join("a@example.test"); const k = s.google.mails[0].key; await post(s, "confirm", { k }); await s.DB.prepare("DELETE FROM hits").run();
  assert.deepEqual((await join("a@example.test")).d, { ok: true, open: true }); assert.ok((await rows())[0].confirmed_at); assert.equal(s.google.mails[1].key, k); assert.equal((await rows()).length, 1);
});
test("20 taps at once send one email", async () => { await open(); await Promise.all(Array.from({ length: 20 }, (_, i) => join("a@example.test", {}, { "cf-connecting-ip": "10.2.0." + i }))); assert.equal(s.google.mails.length, 1); assert.equal((await rows()).length, 1); });
test("nobody can fill one mailbox: three a day", async () => { await open(); const c = []; for (let i = 0; i < 5; i++) { await s.DB.prepare("DELETE FROM hits WHERE k LIKE 'a:updcool:%'").run(); c.push((await join("a@example.test")).status); } assert.deepEqual(c, [200, 200, 200, 429, 429]); assert.equal(s.google.mails.length, 3); });
test("one connection can ask 10 times in 10 minutes", async () => { const c = []; for (let i = 0; i < 12; i++) c.push((await join(`p${i}@example.test`)).status); assert.equal(c.filter((x) => x === 200).length, 10); assert.equal(c[11], 429); });
test("the day limit leaves room for login codes", async () => { await open(); await s.DB.prepare("INSERT INTO hits VALUES (?, 200, ?)").bind("a:mails:" + new Date().toISOString().slice(0, 10), Date.now() + 9e6).run(); assert.equal((await join("a@example.test")).status, 503); assert.equal(s.google.mails.length, 0); });
test("wrong addresses and hidden header lines are refused", async () => {
  for (const e of ["", "a", "a@b", "a b@example.test", "a@example.test\r\nBcc: x@example.test", "a@example.test,b@example.test", "<a@example.test>", "a..b@example.test", ".a@example.test", "x".repeat(65) + "@example.test", ["a@example.test"], null, { a: 1 }]) { await s.DB.prepare("DELETE FROM hits").run(); assert.equal((await join(e)).d.error, "email", String(e)); }
  assert.equal(s.google.mails.length, 0); assert.equal((await rows()).length, 0);
});
test("no published event: the page still gets the public spam check key and the list takes an email", async () => {
  const x = await boot({ sql: KEYS }); await x.DB.prepare("UPDATE event SET published = 0, requests_open = 0").run();
  const t = await (await x.mf.dispatchFetch(O + "/api/event")).text(), d = JSON.parse(t); assert.equal(d.published, false); assert.equal(d.turnstile, "site"); assert.ok(!t.includes("secret"));
  assert.equal((await post(x, "join", { email: "between@example.test", lang: "en", turnstile: "human-ok" })).d.ok, true);
  await x.DB.prepare("UPDATE event SET turnstile_secret = NULL").run(); assert.equal((await (await x.mf.dispatchFetch(O + "/api/event")).json()).turnstile, null); await x.mf.dispose();
});
test("no human check means no email", async () => { for (const t of [undefined, "", "bot", 5, "x".repeat(5000)]) assert.equal((await join("a@example.test", { turnstile: t })).d.error, "human"); assert.equal((await post(bare, "join", { email: "a@example.test" })).d.error, "human"); assert.equal(bare.google.mails.length, 0); });
test("other websites cannot post here", async () => {
  assert.equal((await join("a@example.test", {}, { origin: "https://evil.example" })).status, 403); assert.equal((await join("a@example.test", {}, { "content-type": "text/plain" })).status, 415);
  const r = await s.mf.dispatchFetch(O + "/api/updates/join", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); assert.equal(r.status, 403); await r.text();
  for (const b of ["[]", "null", "{", '"x"']) assert.equal((await post(s, "join", b)).status, 400); assert.equal((await post(s, "join", JSON.stringify({ email: "a".repeat(9000) }))).status, 413); assert.equal((await post(s, "nope", {})).status, 404);
});
test("guessed links do nothing", async () => { await join("a@example.test"); for (const k of ["", "x", "0".repeat(64), "' OR 1=1 --", 5, null]) assert.equal((await post(s, "confirm", { k })).d.error, "link"); await post(s, "stop", { k: "0".repeat(64) }); const r = (await rows())[0]; assert.ok(!r.confirmed_at && !r.stopped_at); });
test("a slow Gmail does not keep the visitor waiting, the email still leaves", async () => {
  await open(); s.google.slow = 1500; const t0 = Date.now(), r = await post(s, "join", { email: "slow@example.test", lang: "en", turnstile: "human-ok" }), took = Date.now() - t0;
  assert.deepEqual(r.d, { ok: true, open: true }); assert.ok(took < 1000, took + " ms"); assert.equal(s.google.mails.length, 0); await until(() => s.google.mails.length === 1); s.google.slow = 0; assert.equal(s.google.mails[0].to, "slow@example.test");
});
test("Gmail trouble: the email is tried again every minute, goes out once, and logs nothing private", async () => {
  await open(); s.google.fail = 500; const r = await post(s, "join", { email: "private@example.test", lang: "en", turnstile: "human-ok" }); assert.equal(r.d.ok, true); await until(async () => (await rows())[0]?.key_hash.startsWith("wait:")); assert.equal(s.google.mails.length, 0);
  s.google.fail = 0; await tick(); await until(() => s.google.mails.length === 1); await tick(); assert.equal(s.google.mails.length, 1); assert.equal((await post(s, "confirm", { k: s.google.mails[0].key })).d.ok, true);
  const l = JSON.stringify(s.logs); assert.ok(l.includes("gmail send 500")); assert.ok(!/private@|secret detail|fake-/.test(l + r.t));
});
test("switched off, the mail links are a 404 (the email field itself then only saves, see launch.test)", async () => { for (const a of ["confirm", "stop"]) assert.equal((await post(off, a, { email: "a@example.test" })).status, 404); });
test("the test site only mails the test address", async () => { assert.equal((await post(only, "join", { email: "a@example.test" })).d.error, "test_only"); assert.equal((await post(only, "join", { email: "me@example.test" })).d.ok, true); await calm(only); assert.equal(only.google.mails.length, 1); assert.ok(only.google.mails[0].html.includes("http://localhost:8792/updates#confirm.")); });
test("the night clean-up forgets old unconfirmed and stopped people only", async () => {
  const old = Date.now() - 31 * 864e5, ins = (e, c, ok, st) => s.DB.prepare("INSERT INTO updates_list (email, key_hash, created_at, confirmed_at, stopped_at) VALUES (?1, ?1, ?2, ?3, ?4)").bind(e, c, ok, st).run();
  await ins("old", old, null, null); await ins("waiting", old, null, null); await ins("yearold", Date.now() - 366 * 864e5, null, null); await ins("mailed", old, null, null); await ins("back", Date.now() - 5e3, null, null);
  await s.DB.prepare("INSERT INTO updates_sent VALUES (0, 'old', ?1), (0, 'yes', ?1), (0, 'back', ?1), (0, 'mailed', ?2)").bind(old + 1, Date.now()).run(); // old: mailed 31 days ago. mailed: just now. back: signed up again after that email
  await ins("new", Date.now(), null, null); await ins("yes", old, old, null); await ins("gone", old, old, old); await ins("juststopped", old, old, Date.now());
  const w = await s.mf.getWorker(); await w.scheduled({ cron: "17 4 * * *" }); for (let i = 0; i < 40 && (await rows()).length > 7; i++) await new Promise((k) => setTimeout(k, 50)); assert.deepEqual((await rows("SELECT email FROM updates_list ORDER BY email")).map((x) => x.email), ["back", "gone:gone", "juststopped", "mailed", "new", "waiting", "yes"]);
  assert.deepEqual((await rows("SELECT email FROM updates_sent WHERE news_id = 0 ORDER BY email")).map((x) => x.email), ["back", "mailed"]); await clear();
});
test("the page behind the links", async () => { const r = await s.mf.dispatchFetch(O + "/updates"); assert.equal(r.status, 200); assert.match(await r.text(), /noindex/); });
test("the site on this computer only lets mail to the PerugiaParty Gmail through", async () => {
  const { realGoogle } = await import("../tools/updates-site.mjs"); const sent = [], go = realGoogle({ send: async (u) => { sent.push(u); return Response.json({}); } });
  const mail = (h) => go(new Request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { "content-type": "application/json", authorization: "x" }, body: JSON.stringify({ raw: Buffer.from(h + "\r\n\r\nx").toString("base64url") }) }));
  for (const h of ["To: <a@example.test>", "To: <info.perugiaparty@gmail.com>\r\nBcc: <a@example.test>", "Subject: x"]) assert.equal((await mail(h)).status, 403); assert.equal((await go(new Request("https://evil.example/", { method: "POST", body: "x" }))).status, 403); assert.equal(sent.length, 0);
  assert.equal((await mail("To: <info.perugiaparty@gmail.com>")).status, 200); assert.equal(sent.length, 1);
});

const person = (e, o = {}) => s.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at, confirmed_at, stopped_at) VALUES (?1, ?2, ?1, 1, ?3, ?4)").bind(e, o.lang || "en", "ok" in o ? o.ok : 1, o.stop || null).run();
const news = (t = "Neon Night", x = "Friday.\nCome <early>", at = Date.now()) => s.DB.prepare("INSERT INTO updates_news (title, text, title_it, created_at) VALUES (?, ?, 'Notte Neon', ?)").bind(t, x, at).run();
const minute = async (k = 1) => { const w = await s.mf.getWorker(); await Promise.all(Array.from({ length: k }, () => w.scheduled({ cron: "* * * * *" }))); let b = -1; for (let i = 0; i < 60; i++) { const c = s.google.mails.length; if (c === b && i > 5) break; b = c; await new Promise((r) => setTimeout(r, 60)); } };
const clear = async () => { for (const t of ["updates_news", "updates_sent"]) await s.DB.prepare("DELETE FROM " + t).run(); };
test("news goes once to everyone who confirmed, in their language", async () => {
  await clear(); await person("a@example.test"); await person("b@example.test", { lang: "it" }); await person("c@example.test", { ok: null }); await person("d@example.test", { stop: 5 }); await person("later@example.test", { ok: Date.now() + 1e6 }); await news();
  await minute(4); assert.deepEqual(s.google.mails.map((m) => [m.to, m.subject]).sort(), [["a@example.test", "Neon Night"], ["b@example.test", "Notte Neon"]]);
  const h = s.google.mails.find((m) => m.to === "a@example.test"); assert.ok(h.html.includes("Friday.<br>Come &#60;early&#62;") && h.html.includes("#stop.") && (h.html.match(/<img/g) || []).length === 3 && (h.raw.match(/Content-ID/g) || []).length === 3 && h.raw.includes("List-Unsubscribe-Post"));
  await minute(); await minute(); assert.equal(s.google.mails.length, 2); assert.ok((await rows("SELECT done_at FROM updates_news"))[0].done_at);
});
test("20 people a minute, and nobody twice when Gmail stops halfway", async () => {
  await clear(); await s.DB.batch(Array.from({ length: 25 }, (_, i) => s.DB.prepare("INSERT INTO updates_list (email, key_hash, created_at, confirmed_at) VALUES (?1, ?1, 1, 1)").bind("p" + i + "@example.test"))); await news();
  s.google.fail = 503; await minute(); assert.equal(s.google.mails.length, 0); assert.equal((await rows("SELECT * FROM updates_sent")).length, 0); s.google.fail = 0;
  await minute(); assert.equal(s.google.mails.length, 20); await minute(); assert.equal(new Set(s.google.mails.map((m) => m.to)).size, 25); assert.equal(s.google.mails.length, 25);
});
test("news waits for tomorrow when the day is full", async () => { await clear(); await person("a@example.test"); await news(); await s.DB.prepare("INSERT INTO hits VALUES (?, 250, ?)").bind("a:mails:" + new Date().toISOString().slice(0, 10), Date.now() + 9e6).run(); await minute(); assert.equal(s.google.mails.length, 0); assert.equal((await rows("SELECT done_at FROM updates_news"))[0].done_at, null); });

/* ---- five euro off, once per person ---- */
const tick = async (x = s) => { await (await x.mf.getWorker()).scheduled({ cron: "* * * * *" }); await new Promise((r) => setTimeout(r, 150)); };
const listed = (...a) => s.DB.batch(a.map((e) => s.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at, confirmed_at) VALUES (?1, 'en', ?1, 1, 1)").bind(e)));
const signUp = async (ig, h = {}) => { const r = await s.mf.dispatchFetch(O + "/api/request", { method: "POST", headers: { origin: O, "content-type": "application/json", "cf-connecting-ip": "10.9." + (Math.random() * 250 | 0) + "." + (Math.random() * 250 | 0), ...h }, body: JSON.stringify({ name: "Test Person", ig, age: true, rules: true, turnstile: "human-ok" }) }); return r.json(); };
const approve = (token, price = 10) => s.DB.prepare("UPDATE guests SET status = 'approved', verified = 1, ticket = 'early', price = ?2, code = ?1 WHERE token = ?1").bind(token, price).run();
const ticket = async (t) => (await s.mf.dispatchFetch(O + "/api/ticket?t=" + t)).json();
const came = (...a) => s.DB.batch(a.map((ig) => s.DB.prepare("INSERT INTO people (ig, name, came_before) VALUES (?, 'x', 1) ON CONFLICT(ig) DO UPDATE SET came_before = 1").bind("@" + ig)));
const fresh = async () => { for (const t of ["updates_offers", "updates_offer_sent", "updates_news", "guests", "people"]) await s.DB.prepare("DELETE FROM " + t).run(); await open({ tag: "T27" }); };
const earlier = (ig, status = "in", o = {}) => s.DB.prepare("INSERT INTO guests (token, event, name, ig, status, price, verified, created_at, email, email_verified_at) VALUES (?1, ?2, 'x', ?3, ?4, 10, 1, 1, ?5, ?6)").bind("old" + ig + (o.event || ""), o.event || "T20", "@" + ig, status, o.email || null, o.email ? 1 : null).run();
const offOf = async (ig) => { const a = await signUp(ig); assert.ok(a.ok, JSON.stringify(a)); assert.equal(a.off, undefined); await approve(a.token); return (await ticket(a.token)).offer; };
const night = async () => { await (await s.mf.getWorker()).scheduled({ cron: "0 3 * * *" }); await new Promise((r) => setTimeout(r, 200)); };
const offers = () => s.DB.prepare("SELECT * FROM updates_offers ORDER BY ig").all().then((r) => r.results);

test("5 euro off: by itself for everyone who ever signed up, not for new people", async () => {
  await fresh(); for (const x of ["in", "paid", "approved", "released", "removed", "waitlist", "requested"]) { await earlier("was" + x, x); assert.equal(await offOf("was" + x), 5, x); }
  await came("ticked"); assert.equal(await offOf("ticked"), 5); assert.equal(await offOf("WasInAgain".toLowerCase()), 0); assert.equal(await offOf("brandnew"), 0);
  const a = await signUp("WASIN2"); assert.ok(a.ok); assert.equal((await offers()).length, 8);
  await s.DB.prepare("UPDATE guests SET ig = '@Mixed.Case' WHERE token = 'oldwasin'").run(); assert.equal(await offOf("mixed.case"), 5);
});
test("5 euro off: signing up twice for the same event does not make you an earlier guest", async () => { await fresh(); await signUp("newbie"); assert.equal(await offOf("newbie"), 0); assert.equal((await offers()).length, 0); });
test("5 euro off: once per person. No place moves it along, coming uses it up, also before the night run", async () => {
  await fresh(); await earlier("anna"); const row = (st, ev) => s.DB.prepare("UPDATE guests SET status = ?1 WHERE event = ?2 AND lower(ig) = '@anna'").bind(st, ev).run();
  assert.equal(await offOf("anna"), 5); await row("released", "T27"); await night(); await open({ tag: "T28" }); assert.equal(await offOf("anna"), 5); assert.equal((await offers()).length, 1);
  await row("in", "T28"); await open({ tag: "T29" }); assert.equal(await offOf("anna"), 0); await night(); assert.ok((await offers())[0].used_at); await open({ tag: "T30" }); assert.equal(await offOf("anna"), 0); await open({ tag: "T27" });
});
test("5 euro off: a free ticket does not use it up and stays free", async () => {
  await fresh(); await earlier("crewy"); const a = await signUp("crewy"); await approve(a.token, 0); assert.equal((await ticket(a.token)).offer, 0); await s.DB.prepare("UPDATE guests SET status = 'in' WHERE token = ?").bind(a.token).run(); await night(); await open({ tag: "T28" }); assert.equal(await offOf("crewy"), 5); await open({ tag: "T27" });
});
test("5 euro off: 12 sign-ups with one Instagram at the same moment give one", async () => {
  await fresh(); await earlier("anna"); await Promise.all(Array.from({ length: 12 }, () => signUp("anna"))); const o = await offers(); assert.equal(o.length, 1); assert.equal(o[0].off, 5);
});
test("5 euro off: one tap from an old ticket also gets it", async () => {
  await fresh(); await earlier("tapper"); await s.DB.prepare("UPDATE guests SET token = ?1 WHERE ig = '@tapper'").bind("b".repeat(24)).run();
  const r = await (await s.mf.dispatchFetch(O + "/api/rerequest", { method: "POST", headers: { origin: O, "content-type": "application/json", "cf-connecting-ip": "10.8.1.1" }, body: JSON.stringify({ t: "b".repeat(24) }) })).json(); assert.ok(r.ok, JSON.stringify(r)); await approve(r.token); assert.equal((await ticket(r.token)).offer, 5);
});
test("5 euro off: the email goes once, only to proven earlier guests on the list, when an event is open", async () => {
  await fresh(); await earlier("anna", "approved", { email: "a@example.test" }); await earlier("stopper", "in", { email: "stop@example.test" }); await earlier("nolist", "in", { email: "nolist@example.test" }); await earlier("already", "in", { email: "already@example.test" });
  await listed("a@example.test", "stop@example.test", "unknown@example.test", "already@example.test"); await s.DB.prepare("UPDATE updates_list SET stopped_at = 1 WHERE email = 'stop@example.test'").run();
  await open({ requests_open: 0 }); await tick(); assert.equal(s.google.mails.length, 0); await open(); await signUp("already");
  s.google.fail = 500; await tick(); assert.equal((await s.DB.prepare("SELECT * FROM updates_offer_sent").all()).results.length, 0); s.google.fail = 0;
  await Promise.all([tick(), tick(), tick()]); await tick(); assert.deepEqual(s.google.mails.map((m) => m.to), ["a@example.test"]);
  const m = s.google.mails[0]; assert.equal(m.subject, "5€ off, a thank you from us"); assert.ok(m.html.includes('/#off"') && m.html.includes("A small thank you for signing up before.") && m.text.includes("A small thank you for signing up before."));
  await s.DB.prepare("DELETE FROM updates_list WHERE email = 'a@example.test'").run(); await night(); assert.equal((await s.DB.prepare("SELECT email FROM updates_offer_sent").first()).email, null); await listed("a@example.test"); await tick(); await tick(); assert.equal(s.google.mails.length, 1); // left and came back: still once
});
test("a site without the new tables still shows tickets", async () => {
  await off.DB.prepare("DROP TABLE updates_offers").run(); await off.DB.prepare("INSERT INTO guests (token, code, event, name, ig, status, ticket, price, verified, created_at) VALUES (?1, 'C1', 'T27', 'Old Guest', '@old', 'approved', 'early', 10, 1, 1)").bind("a".repeat(24)).run();
  const t = await (await off.mf.dispatchFetch(O + "/api/ticket?t=" + "a".repeat(24))).json(); assert.equal(t.price, 10); assert.equal(t.offer, 0);
});
test("everyone is in one group", async () => {
  await fresh(); await s.DB.prepare("DELETE FROM people").run(); const add = (ig, status, from, ev = "T1") => s.DB.prepare("INSERT INTO guests (token, event, name, ig, status, removed_from, created_at) VALUES (?1, ?2, 'x', ?3, ?4, ?5, 1)").bind(ig + ev + status + (from || ""), ev, "@" + ig, status, from || null).run();
  await add("Two", "in"); await add("two", "in", null, "T2"); await add("two", "removed", "requested"); await add("out", "removed", "in"); await add("halco", "removed", "in", "H26"); await add("fake", "removed", "requested"); await add("late", "approved"); await add("noshow", "paid"); await add("gone", "released"); await add("new", "requested"); await add("wait", "waitlist");
  const { readFileSync } = await import("node:fs"), q = readFileSync(new URL("../docs/accounts-admin.sql", import.meta.url), "utf8").split("-- name: people_groups")[1].split("-- name:")[0].replace(/^--.*$/gm, "").trim().replace(/;$/, "");
  const got = Object.fromEntries((await s.DB.prepare(q).all()).results.map((x) => [x.ig, x.grp])); assert.deepEqual(got, { "@two": "came", "@out": "removed", "@halco": "came", "@fake": "removed", "@late": "accepted, did not pay", "@noshow": "paid, did not come", "@gone": "place given away", "@new": "only signed up", "@wait": "only signed up" });
});
test("the theme email takes the photo and colours of the theme, and refuses broken ones", async () => {
  await fresh(); const good = "/9j/" + "B".repeat(400), save = (j, c, b) => s.DB.prepare("INSERT INTO updates_posters (kind, title, jpg, color, back, created_at) SELECT 'theme', name, ?1, ?2, ?3, 1 FROM event WHERE id = 1 ON CONFLICT (kind, title) DO UPDATE SET jpg = ?1, color = ?2, back = ?3").bind(j, c, b).run();
  await listed("a@example.test"); const night = "/9j/" + "N".repeat(400); for (const l of ["en", "it"]) await s.DB.prepare("INSERT OR REPLACE INTO updates_posters (kind, title, jpg, created_at) SELECT ?1, name, ?2, 1 FROM event WHERE id = 1").bind("night_" + l, night).run();
  for (const [j, c, b, yes] of [[good, "#5a1fa0", "#110914", 1], [good, 'red"><script>', "#110914", 0], ["<svg>", "#5a1fa0", "#110914", 0]]) {
    await clear(); await save(j, c, b); s.google.mails.length = 0; await news(); await tick(); const m = s.google.mails[0]; assert.ok(m, c);
    assert.equal(m.raw.replace(/\r\n/g, "").includes(night), !!yes, "the four photos have the colour of the theme too");
    assert.equal(m.raw.replace(/\r\n/g, "").includes(good), !!yes); assert.equal(m.html.includes("#5a1fa0") && m.html.includes("#110914"), !!yes); assert.ok(!m.html.includes("<script>"));
  }
});
test("people who left their email before the emails were on get one confirm email, once, also when Gmail was down", async () => {
  const add = (e, lang, at = 1) => s.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at) VALUES (?1, ?2, ?3, ?4)").bind(e, lang, "wait:" + e, at).run();
  await open(); await add("w1@example.test", "en"); await add("w2@example.test", "it", 2);
  await (await s.mf.getWorker()).scheduled({ cron: "17 4 * * *" }); await new Promise((r) => setTimeout(r, 200)); assert.equal((await rows()).length, 2); // waiting people are not cleaned up
  s.google.fail = 500; await tick(); assert.ok((await rows()).every((r) => r.key_hash.startsWith("wait:"))); s.google.fail = 0; s.google.mails.length = 0;
  await Promise.all([tick(), tick()]); await tick(); assert.deepEqual(s.google.mails.map((m) => m.to + m.subject).sort(), ["w1@example.testConfirm your email", "w2@example.testConferma la tua email"]);
  assert.ok((await rows()).every((r) => /^[0-9a-f]{64}$/.test(r.key_hash) && !r.confirmed_at)); assert.equal((await post(s, "confirm", { k: s.google.mails[0].key })).d.ok, true);
});
/* ---- no event open: no confirm email, the first invitation is what they confirm with (Matt, 30 Dec 2026) ---- */
const nextDay = () => s.DB.prepare("DELETE FROM hits").run(), to = () => s.google.mails.map((m) => m.to).sort();
test("no event open: on the list without an email, then one invitation that confirms", async () => {
  await clear(); assert.deepEqual((await join("a@example.test")).d, { ok: true, open: false }); assert.deepEqual((await join("a@example.test")).d, { ok: true, open: false }); assert.deepEqual((await join("b@example.test", { lang: "it" })).d, { ok: true, open: false });
  await person("yes@example.test"); await tick(); await tick(); assert.equal(s.google.mails.length, 0); assert.ok((await rows("SELECT * FROM updates_list WHERE email <> 'yes@example.test'")).every((r) => /^[0-9a-f]{64}$/.test(r.key_hash) && !r.confirmed_at));
  await open(); await news(); await minute(3); await minute(); await minute(); assert.deepEqual(to(), ["a@example.test", "b@example.test", "yes@example.test"]); assert.equal(s.google.mails[0].to, "yes@example.test"); // who confirmed goes first
  const m = s.google.mails.find((x) => x.to === "a@example.test"), it = s.google.mails.find((x) => x.to === "b@example.test"), y = s.google.mails[0];
  assert.equal(m.html.split(O + "/updates#confirm." + m.key).length, 3); assert.ok(m.html.includes("Not you?") && it.html.includes("Non sei stato tu?") && m.html.includes("#stop." + m.key)); assert.match(m.raw, /List-Unsubscribe: </);
  assert.ok(!y.html.includes("#confirm.") && !y.html.includes("Not you?"));
  s.google.mails.length = 0; await news("Second"); await minute(); await minute(); assert.deepEqual(to(), ["yes@example.test"]); // nothing more until they click
  const c = await post(s, "confirm", { k: m.key }); assert.deepEqual(c.d, { ok: true, lang: "en", open: true });
  assert.equal((await post(s, "stop", { k: it.key })).d.ok, true); s.google.mails.length = 0; await news("Third"); await minute(); await minute(); assert.deepEqual(to(), ["a@example.test", "yes@example.test"]);
});
test("news without an open event goes to confirmed people only, the others keep their invitation", async () => {
  await clear(); await join("a@example.test"); await person("yes@example.test"); await news("Sneak peek"); await minute(); await minute(); assert.deepEqual(to(), ["yes@example.test"]);
  s.google.mails.length = 0; await open(); await news("Out now"); await minute(); await minute(); assert.deepEqual(to(), ["a@example.test", "yes@example.test"]);
});
test("who already got the sign-up email gets no second one, until they sign up again themselves", async () => {
  await clear(); await open(); await join("a@example.test"); assert.equal(s.google.mails.length, 1); await news(); await minute(); await minute(); assert.equal(s.google.mails.length, 1);
  await open({ requests_open: 0 }); await nextDay(); await new Promise((r) => setTimeout(r, 5)); await join("a@example.test"); assert.equal(s.google.mails.length, 1); await open(); await news("Next"); await minute(); await minute(); assert.equal(s.google.mails.length, 2);
});
test("someone else cannot put a stopped address back on the list, the answer does not tell", async () => {
  await clear(); await open(); await join("a@example.test"); const k = s.google.mails[0].key; await post(s, "stop", { k }); await open({ requests_open: 0 });
  for (const gone of [false, true]) {
    if (gone) await s.DB.prepare("UPDATE updates_list SET email = 'gone:' || key_hash").run();
    await nextDay(); s.google.mails.length = 0; assert.deepEqual((await join("a@example.test")).d, { ok: true, open: false }); assert.deepEqual(s.google.mails.map((m) => m.subject), ["Confirm your email"]); const r = await rows(); assert.equal(r.length, 1); assert.ok(r[0].stopped_at && r[0].email === "a@example.test");
    await open(); await news("N" + gone); await minute(); await minute(); assert.equal(s.google.mails.length, 1); await open({ requests_open: 0 });
  }
  assert.equal((await post(s, "confirm", { k })).d.ok, true); assert.equal((await rows())[0].stopped_at, null); // their own click does
});
test("an invitation Gmail did not take is tried again, once", async () => {
  await clear(); await join("a@example.test"); await open(); await news(); s.google.fail = 500; await minute(); assert.equal(s.google.mails.length, 0); s.google.fail = 0; await minute(); await minute(); assert.deepEqual(to(), ["a@example.test"]); assert.ok(s.google.mails[0].html.includes("#confirm."));
});
test("no event open: a full email day does not matter, its own limit does", async () => {
  const d = new Date().toISOString().slice(0, 10), full = (k) => s.DB.prepare("INSERT OR REPLACE INTO hits VALUES (?, 200, ?)").bind("a:" + k + ":" + d, Date.now() + 9e6).run();
  await full("mails"); assert.equal((await join("a@example.test")).status, 200); await full("joins"); assert.equal((await join("b@example.test")).status, 503); assert.equal((await rows()).length, 1);
});
test("people from before the emails were on: no event open, so they join the list without an email", async () => {
  await clear(); await s.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at) VALUES ('w@example.test', 'en', 'wait:w', 1)").run(); await tick(); await tick(); assert.equal(s.google.mails.length, 0); assert.match((await rows())[0].key_hash, /^[0-9a-f]{64}$/);
  await open(); await news(); await minute(); await minute(); assert.deepEqual(to(), ["w@example.test"]);
});
test("spam check keys from Cloudflare's secrets: used, only the public one is shown, a wrong answer is refused", async () => {
  const x = await boot({ vars: { TURNSTILE_SITE_KEY: "public-key", TURNSTILE_SECRET: "hidden-key-1" } }); await x.DB.prepare("UPDATE event SET turnstile_site_key = NULL, turnstile_secret = NULL").run();
  const r = await x.mf.dispatchFetch(O + "/api/event"), t = await r.text(); assert.equal(JSON.parse(t).turnstile, "public-key"); assert.ok(!t.includes("hidden-key"));
  assert.equal((await post(x, "join", { email: "a@example.test" })).d.error, "human"); assert.equal((await post(x, "join", { email: "a@example.test", turnstile: "human-ok" })).d.ok, true); await x.mf.dispose();
});
