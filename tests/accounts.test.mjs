// The accounts database and the admin queries, on Cloudflare's own local D1 with invented people.
// TOOLS=<folder with node_modules/miniflare> node --test tests/accounts.test.mjs
import { test, before, after, beforeEach } from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "..");
const { Miniflare } = createRequire(path.resolve(process.env.TOOLS || ROOT, "x.js"))("miniflare");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), split = (t) => t.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
const Q = Object.fromEntries(read("docs/accounts-admin.sql").split(/^-- name: /m).slice(1).map((b) => [b.slice(0, b.indexOf("\n")).trim(), split(b.slice(b.indexOf("\n")))]));
let mf, DB; const run = (q, ...a) => DB.prepare(q).bind(...a).run(), all = async (q, ...a) => (await DB.prepare(q).bind(...a).all()).results;
const ask = async (name, ...a) => { const r = await DB.batch(Q[name].map((s) => { const n = Math.max(0, ...[...s.matchAll(/\?(\d)/g)].map((m) => +m[1])); return DB.prepare(s).bind(...a.slice(0, n)); })); return r[0].results; };
const JPEG = "/9j/" + "A".repeat(200);
const account = (id, email, ig) => run("INSERT INTO accounts (id, email, name, ig, pw_salt, pw_hash, created_at, pw_changed_at) VALUES (?, ?, 'Giulia Rossi', ?, 'SECRETSALT', 'SECRETHASH', 5, 5)", id, email, ig);
const guest = (token, event, ig, status, o = {}) => run("INSERT INTO guests (token, code, event, name, ig, status, verified, email, email_verified_at, in_at, created_at) VALUES (?, ?, ?, 'Giulia Rossi', ?, ?, ?, ?, ?, ?, 1)", token, "PP-" + token, event, ig, status, o.verified ?? 1, o.email ?? null, o.email ? 1 : null, o.in_at ?? null);
before(async () => {
  mf = new Miniflare({ workers: [{ config: { name: "pp", compatibilityDate: "2026-09-01", manifest: { mainModule: "i.js", modulesRoot: ROOT, modules: { "i.js": { type: "esm", contents: "export default { fetch() { return new Response('x') } }" } } }, env: { DB: { type: "d1", id: "t" } } } }] });
  ({ DB } = await mf.getBindings());
  for (const f of ["tests/forms.schema.sql", "migrations/0001_email_login.sql", "migrations/0002_account_profiles.sql", "migrations/0003_updates_list.sql"]) for (const s of split(read(f))) await DB.prepare(s).run();
  await run("INSERT INTO history (name, tag, date_label, starts_at) VALUES ('Halcoween', 'H26', '31 October 2026', '2026-10-31'), ('Sinterklaas', 'S26', '5 December 2026', '2026-12-05')");
});
after(() => mf.dispose());
beforeEach(async () => { for (const t of ["account_photos", "account_log", "auth_sessions", "auth_codes", "updates_list", "accounts", "guests"]) await run("DELETE FROM " + t); await account("A", "giulia@example.test", "@giulia"); await account("B", "marco@example.test", "@marco"); });

test("history shows every party, newest first, with the time they came", async () => {
  await guest("s", "S26", "@giulia", "in", { email: "giulia@example.test", in_at: 1234 }); await guest("h", "H26", "@giulia", "paid", { email: "giulia@example.test" });
  const r = await ask("parties", "A"); assert.deepEqual(r.map((x) => [x.party, x.status, x.in_at]), [["Sinterklaas", "in", 1234], ["Halcoween", "paid", null]]);
  assert.equal((await ask("list", ""))[0].came + (await ask("list", ""))[1].came, 1);
});
test("parties from before the email login come along once the Instagram is proven", async () => {
  await guest("h", "H26", "@Giulia", "in", { in_at: 9 }); assert.equal((await ask("parties", "A")).length, 0);
  await guest("s", "S26", "@giulia", "paid", { email: "giulia@example.test" }); assert.equal((await ask("parties", "A")).length, 2);
});
test("typing someone else's Instagram never shows their parties", async () => {
  await run("UPDATE accounts SET ig = '@giulia' WHERE id = 'B'"); await guest("g", "H26", "@giulia", "in", { in_at: 9 });
  await guest("m", "S26", "@giulia", "requested", { email: "marco@example.test", verified: 0 });
  assert.deepEqual((await ask("parties", "B")).map((x) => x.code), ["PP-m"]);
});
test("an empty Instagram never links two people", async () => {
  await guest("m", "S26", "", "paid", { email: "marco@example.test" }); await guest("x", "H26", "", "in");
  assert.deepEqual((await ask("parties", "B")).map((x) => x.code), ["PP-m"]);
});
test("no admin query ever returns a password", async () => {
  const t = JSON.stringify([await ask("list", ""), await ask("one", "A", 1), await ask("parties", "A"), await ask("updates")]);
  assert.ok(!/SECRET/.test(t)); assert.ok(!/pw_hash|pw_salt/.test(read("docs/accounts-admin.sql")));
});
test("search finds name, email and Instagram, and quotes or % do nothing", async () => {
  assert.equal((await ask("list", "MARCO@")).length, 1); assert.equal((await ask("list", "@giulia")).length, 1);
  for (const s of ["%", "' OR 1=1 --", "_"]) assert.equal((await ask("list", s)).length, 0, s);
});
test("edit changes the details of one person and is written down", async () => {
  await ask("edit", "A", "Giulia Verdi", "@giuliav", "+39 000", "Likes the front row", 77);
  const a = (await ask("one", "A", 1))[0]; assert.deepEqual([a.name, a.ig, a.phone, a.note, a.updated_at], ["Giulia Verdi", "@giuliav", "+39 000", "Likes the front row", 77]);
  assert.equal((await ask("one", "B", 1))[0].name, "Giulia Rossi"); assert.equal((await all("SELECT * FROM account_log")).length, 1);
  await ask("edit", "A", "", "@x", "", "", 78); assert.equal((await ask("one", "A", 1))[0].name, "Giulia Verdi"); assert.equal((await all("SELECT * FROM account_log")).length, 1);
});
const login = (id, email) => run("INSERT INTO auth_sessions (token_hash, email, account_id, created_at, expires_at) VALUES (?, ?, ?, 1, 9e15)", "t" + id, email, id);
test("a new email keeps the history and logs every old device out", async () => {
  await login("A", "giulia@example.test"); await login("B", "marco@example.test"); await guest("s", "S26", "@giulia", "in", { email: "giulia@example.test" });
  await ask("email", "A", "new@example.test", 5); assert.equal((await ask("one", "A", 1))[0].email, "new@example.test");
  assert.equal((await ask("parties", "A")).length, 1); assert.deepEqual((await all("SELECT account_id FROM auth_sessions")).map((x) => x.account_id), ["B"]);
});
test("an email that is taken or wrong changes nothing", async () => {
  await guest("s", "S26", "@giulia", "in", { email: "giulia@example.test" });
  await assert.rejects(ask("email", "A", "marco@example.test", 5)); await ask("email", "A", "nonsense", 5);
  assert.equal((await ask("one", "A", 1))[0].email, "giulia@example.test"); assert.equal((await ask("parties", "A")).length, 1); assert.equal((await ask("parties", "B")).length, 0);
  assert.equal((await all("SELECT * FROM account_log")).length, 0);
});
test("log out everywhere only touches that person", async () => {
  await login("A", "giulia@example.test"); await login("B", "marco@example.test"); assert.equal((await ask("one", "A", 1))[0].devices, 1);
  await ask("logout", "A", 5); assert.equal((await ask("one", "A", 1))[0].devices, 0); assert.equal((await ask("one", "B", 1))[0].devices, 1);
});
test("only a small JPEG is stored as photo, and it can be removed", async () => {
  const put = (v) => run("INSERT INTO account_photos (account_id, jpeg, updated_at) VALUES ('A', ?, 1)", v);
  for (const bad of ["PHN2Zz48c2NyaXB0Pg".repeat(20), "/9j/", "/9j/" + "A".repeat(140001)]) await assert.rejects(put(bad));
  await put(JPEG); assert.equal((await ask("one", "A", 1))[0].photo, JPEG); await ask("photo_off", "A", 5); assert.equal((await ask("one", "A", 1))[0].photo, null);
});
test("deleting an account removes the person and keeps the party numbers", async () => {
  await login("A", "giulia@example.test"); await run("INSERT INTO account_photos VALUES ('A', ?, 1)", JPEG); await guest("s", "S26", "@giulia", "in", { email: "giulia@example.test" });
  await run("INSERT INTO updates_list (email, key_hash, created_at, confirmed_at) VALUES ('giulia@example.test', 'k', 1, 1)"); await ask("logout", "A", 1); await ask("remove", "A");
  assert.equal((await ask("list", "")).length, 1); for (const t of ["account_photos", "account_log", "updates_list", "auth_sessions"]) assert.equal((await all("SELECT * FROM " + t)).length, 0, t);
  assert.deepEqual(await all("SELECT status, email FROM guests"), [{ status: "in", email: null }]);
});
test("updates go only to people who confirmed and did not stop", async () => {
  await run("INSERT INTO updates_list (email, key_hash, created_at, confirmed_at, stopped_at) VALUES ('a@x.test','1',1,NULL,NULL), ('b@x.test','2',1,2,NULL), ('c@x.test','3',1,2,3)");
  assert.deepEqual((await ask("updates")).map((x) => x.email), ["b@x.test"]);
});
