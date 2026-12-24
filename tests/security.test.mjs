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
