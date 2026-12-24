// Attacks that must never work. Runs the real Worker on Cloudflare's runtime with an empty local database.
// TOOLS=<folder with node_modules/miniflare> node --test tests/security.test.mjs
import { test, before, after, beforeEach } from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url"; import { createHash, pbkdf2Sync } from "node:crypto";
const HERE = path.dirname(fileURLToPath(import.meta.url)), src = path.join(HERE, "../src");
const { Miniflare, Response } = createRequire(path.resolve(process.env.TOOLS || path.join(HERE, ".."), "x.js"))("miniflare");
let mf, DB, ip = 0;
const run = (q, ...a) => DB.prepare(q).bind(...a).run(), all = async (q, ...a) => (await DB.prepare(q).bind(...a).all()).results;
const SITE = "https://perugiaparty.com";
const post = async (p, body, from = "10.0.0." + ip, cookie = "", origin = SITE) => { const r = await mf.dispatchFetch("https://perugiaparty.com" + p, { method: "POST", headers: { "cf-connecting-ip": from, "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) }); const t = await r.text(); let d = {}; try { d = JSON.parse(t); } catch {} const set = r.headers.get("set-cookie") || ""; return { status: r.status, d, t, set, c: set.split(";")[0] }; };
const door = async () => (await post("/api/door/login", { password: "right" })).c;
const V = "v".repeat(24), OLD = "o".repeat(24);
const guest = (token, event, ig, status, verified) => run("INSERT INTO guests (token, event, name, ig, status, verified, vcode, code, created_at) VALUES (?, ?, 'Giulia Rossi', ?, ?, ?, ?, ?, 1)", token, event, ig, status, verified, "T-" + token.slice(0, 6), "H26-" + token.slice(0, 6).toUpperCase());
before(async () => {
  const modules = Object.fromEntries(fs.readdirSync(src).map((f) => [f, { type: "esm", contents: fs.readFileSync(path.join(src, f), "utf8") }]));
  mf = new Miniflare({ workers: [{ config: { name: "pp", compatibilityDate: "2026-09-01", manifest: { mainModule: "index.js", modulesRoot: src, modules }, env: { AUTH_SECRET: { type: "text", value: "test-only" }, DB: { type: "d1", id: "t" }, ASSETS: { type: "fetcher", handler: async () => new Response("x") } } }, dev: { stripCfConnectingIp: false, outboundService: { type: "fetcher", handler: async () => new Response("blocked", { status: 500 }) } } }] });
  ({ DB } = await mf.getBindings());
  for (const s of (fs.readFileSync(path.join(HERE, "security.schema.sql"), "utf8") + fs.readFileSync(path.join(HERE, "../migrations/0005_door_sessions.sql"), "utf8")).replace(/--.*$/gm, "").split(";")) if (s.trim()) await DB.prepare(s).run();
  await run("UPDATE event SET tag = 'NEW', published = 1, requests_open = 1, pr_on = 1, pr_need = 5, pr_off = 5, turnstile_site_key = NULL, door_hash = ?, ig_app_secret = 's', ig_token = 't' WHERE id = 1", createHash("sha256").update("right").digest("hex"));
});
after(() => mf.dispose());
beforeEach(async () => { ip++; for (const t of ["guests", "people", "pr", "hits", "ig_log", "door_sess", "crew_sess", "crew_party", "crew"]) await run("DELETE FROM " + t); });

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
  for (const a of ["login"]) { await run("DELETE FROM hits"); const s = []; for (let i = 0; i < 24; i += 8) s.push(...(await Promise.all(Array.from({ length: 8 }, () => post("/api/door/" + a, { password: "no" + i })))).map((r) => r.status)); assert.ok(s.includes(429), a); assert.equal((await post("/api/door/" + a, { password: "right" })).status, 429); }
});
test("the door itself is never slowed down by normal use", async () => {
  const c = await door(); for (let i = 0; i < 45; i++) assert.equal((await post("/api/door/stats", {}, undefined, c)).status, 200);
});
test("one phone with an old password never shuts out the door team on the same wifi", async () => {
  assert.equal((await post("/api/door/login", { password: "right" })).status, 200);
  for (let i = 0; i < 40; i += 8) await Promise.all(Array.from({ length: 8 }, () => post("/api/door/login", { password: "old" })));
  assert.equal((await post("/api/door/login", { password: "right" })).status, 200);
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
  await guest(V, "NEW", "@giulia", "paid", 1); const c = await door(), r = await Promise.all(Array.from({ length: 10 }, () => post("/api/door/checkin", { code: "H26-VVVVVV" }, undefined, c))); assert.equal(r.filter((x) => x.d.fresh).length, 1);
});

test("door: the key is in a safe cookie, only its hash is stored, the password alone opens nothing else", async () => {
  const l = await post("/api/door/login", { password: "right" }); assert.match(l.set, /^__Host-pp_door=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/);
  const k = l.c.split("=")[1], row = (await all("SELECT * FROM door_sess"))[0]; assert.ok(!JSON.stringify(row).includes(k)); assert.ok(!l.t.includes(k));
  for (const a of ["stats", "list", "check", "checkin", "sync", "undo", "me", "logout"]) assert.equal((await post("/api/door/" + a, { password: "right", code: "x", items: [] })).status, 401, a);
  assert.equal((await post("/api/door/me", {}, undefined, l.c)).d.ok, true);
});
test("door: another website is refused, also with the right cookie", async () => {
  await guest(V, "NEW", "@giulia", "paid", 1); const c = await door();
  for (const o of ["https://evil.example", "null", "https://perugiaparty.com.evil.example"]) assert.equal((await post("/api/door/checkin", { code: "H26-VVVVVV" }, undefined, c, o)).status, 403);
  assert.equal((await post("/api/door/checkin", { code: "H26-VVVVVV" }, undefined, c, "")).status, 401); assert.equal((await all("SELECT status FROM guests"))[0].status, "paid");
});
test("door: logout, a new password, another event and the end time all close it", async () => {
  const a = await door(), b = await door(), me = async (c) => (await post("/api/door/me", {}, undefined, c)).status, right = createHash("sha256").update("right").digest("hex");
  assert.equal((await post("/api/door/logout", {}, undefined, a)).status, 200); assert.deepEqual([await me(a), await me(b)], [401, 200]);
  await run("UPDATE event SET door_hash = ?", createHash("sha256").update("new").digest("hex")); assert.equal(await me(b), 401); await run("UPDATE event SET door_hash = ?", right);
  await run("UPDATE event SET tag = 'NEXT'"); assert.equal(await me(b), 401); await run("UPDATE event SET tag = 'NEW'"); assert.equal(await me(b), 200);
  await run("UPDATE door_sess SET expires_at = ?", Date.now() - 1); assert.equal(await me(b), 401);
});
test("door: open the whole night, closed the day after", async () => {
  const was = (await all("SELECT starts_at FROM event"))[0].starts_at, H = 36e5, left = async (h) => { await run("UPDATE event SET starts_at = ?", new Date(Date.now() + h * H).toISOString()); return ((await post("/api/door/login", { password: "right" })).d.until - Date.now()) / H; };
  for (const [h, x] of [[2, 16], [-3, 14], [48, 62], [500, 48]]) assert.ok(Math.abs((await left(h)) - x) < 0.1, h + "h"); await run("UPDATE event SET starts_at = ?", was);
});
const mk = async (user, pw, owner = 0) => { const salt = "ab".repeat(16), k = pbkdf2Sync(pw, Buffer.from(salt, "hex"), 100000, 32, "sha256").toString("hex"); await run("INSERT INTO crew (name, user, salt, pw_hash, approved, ig_ok, owner, lead) VALUES (?, ?, ?, ?, 1, 1, ?, ?)", user, user, salt, k, owner, owner); await run("INSERT INTO crew_party (crew_id, event, role, going) SELECT id, 'NEW', 'Door', 'yes' FROM crew WHERE user = ?", user); return k; };
test("crew: an existing member still logs in, and the old hash gets its second lock", async () => {
  const old = await mk("sara", "Old password 1"); assert.equal((await post("/api/crew/login", { user: "sara", password: "nope nope" })).status, 401); assert.equal((await all("SELECT pw_hash FROM crew"))[0].pw_hash, old);
  const a = await post("/api/crew/login", { user: "sara", password: "Old password 1" }); assert.equal(a.status, 200); assert.equal(a.set, ""); assert.match((await all("SELECT pw_hash FROM crew"))[0].pw_hash, /^k1:[0-9a-f]{64}$/);
  const b = await post("/api/crew/login", { user: "sara", password: "Old password 1" }); assert.equal(b.status, 200); assert.equal((await post("/api/crew/login", { user: "sara", password: "Old password 2" })).status, 401);
  assert.equal((await post("/api/crew/state", { token: b.d.token })).status, 200); assert.ok(!JSON.stringify(await all("SELECT * FROM crew_sess")).includes(b.d.token.split(".")[0]));
  await run("UPDATE crew SET pw_hash = 'x'"); assert.equal((await post("/api/crew/state", { token: b.d.token })).status, 401);
});
test("crew: Matt's device gets a cookie, other websites cannot use it, logout ends it", async () => {
  await mk("matt", "Old password 1", 1); const a = await post("/api/crew/login", { user: "matt", password: "Old password 1" }); assert.match(a.set, /^__Host-pp_crew=.*HttpOnly; Secure; SameSite=Strict/); assert.ok(!a.d.token); assert.ok(!a.t.includes(a.c.split("=")[1]));
  assert.equal((await post("/api/crew/state", {}, undefined, a.c)).status, 200); assert.equal((await post("/api/crew/state", {}, undefined, a.c, "https://evil.example")).status, 403); assert.equal((await post("/api/crew/state", {}, undefined, a.c, "")).status, 401);
  assert.match((await post("/api/crew/logout", {}, undefined, a.c)).set, /Max-Age=0/); assert.equal((await post("/api/crew/state", {}, undefined, a.c)).status, 401);
});
test("crew: the admin panel link and an old phone change their key for a cookie, once", async () => {
  await mk("matt", "Old password 1", 1); const id = (await all("SELECT id FROM crew"))[0].id, p = "a".repeat(32); await run("INSERT INTO crew_sess (token, crew_id, event, expires) VALUES (?, ?, NULL, ?)", p, id, Date.now() + 9e6);
  assert.equal((await post("/api/crew/state", { token: p })).status, 401); const a = await post("/api/crew/pass", { pass: p }); assert.equal(a.status, 200); assert.equal((await post("/api/crew/state", {}, undefined, a.c)).status, 200); assert.equal((await post("/api/crew/pass", { pass: p })).status, 401);
});
