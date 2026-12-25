// The new homepage and the saved old website, on the real Worker with an empty local database. TOOLS=<folder with node_modules/miniflare> node --test tests/launch.test.mjs
import { test, before, after } from "node:test"; import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), src = path.join(HERE, "../src"), PUB = path.join(HERE, "../public");
const { Miniflare, Response } = createRequire(path.resolve(process.env.TOOLS || path.join(HERE, ".."), "x.js"))("miniflare");
const TYPE = { html: "text/html; charset=utf-8", css: "text/css", js: "text/javascript", webp: "image/webp", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };
export const assets = (r) => { let p = decodeURIComponent(new URL(r.url).pathname); if (p.endsWith("/")) p += "index"; for (const x of ["", ".html"]) { const f = path.join(PUB, p + x); if (f.startsWith(PUB) && fs.existsSync(f) && fs.statSync(f).isFile()) return new Response(fs.readFileSync(f), { headers: { "content-type": TYPE[f.split(".").pop()] || "application/octet-stream" } }); } return new Response(fs.readFileSync(PUB + "/404.html"), { status: 404, headers: { "content-type": TYPE.html } }); };
let mf, DB; const KEY = "test-preview-key-123";
export const boot = async (port) => {
  const modules = Object.fromEntries(fs.readdirSync(src).map((f) => [f, { type: "esm", contents: fs.readFileSync(path.join(src, f), "utf8") }]));
  mf = new Miniflare({ port, workers: [{ config: { name: "pp", compatibilityDate: "2026-09-01", manifest: { mainModule: "index.js", modulesRoot: src, modules }, env: { DB: { type: "d1", id: "t" }, ASSETS: { type: "fetcher", handler: async (r) => assets(r) } } } }] });
  ({ DB } = await mf.getBindings());
  for (const s of fs.readFileSync(path.join(HERE, "security.schema.sql"), "utf8").replace(/--.*$/gm, "").split(";")) if (s.trim()) await DB.prepare(s).run();
  await DB.prepare("UPDATE event SET published = 0, requests_open = 0, splash = 1, preview_key = ? WHERE id = 1").bind(KEY).run(); return { mf, DB };
};
const get = async (p, h = {}) => { const r = await mf.dispatchFetch("https://perugiaparty.com" + p, { headers: h, redirect: "manual" }); return { status: r.status, h: r.headers, t: await r.text() }; };
const open = (key) => mf.dispatchFetch("https://perugiaparty.com/old", { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": "10.1.1." + key.length }, body: new URLSearchParams({ key }).toString() });
if (process.env.NODE_TEST_CONTEXT) {
before(() => boot()); after(() => mf.dispose());
test("no event: the new homepage in every language, also while the old splash switch is on", async () => {
  for (const [p, lang, words] of [["/", "en", "New month"], ["/italian", "it", "Ogni mese"], ["/erasmus", "en", "Arriving"]]) {
    const r = await get(p); assert.equal(r.status, 200); assert.ok(r.t.includes(words), p); assert.ok(r.t.includes(`<html lang="${lang}"`)); assert.ok(r.t.includes(`rel="canonical" href="https://perugiaparty.com${p}"`), p); assert.match(r.h.get("cache-control"), /no-cache/);
    assert.ok(!/noindex|mockup|Marta|Valentin|data-req|"#"/i.test(r.t.replace(/href="#"(?= data-x)/g, "")), p + " " + (/.{40}(noindex|mockup|Marta|Valentin|data-req|"#").{40}/i.exec(r.t) || [])[0]);
  }
});
test("email field: saved once, only from our own page, never a wrong address or a flood", async () => {
  const post = async (b, h = {}) => { const r = await mf.dispatchFetch("https://perugiaparty.com/api/updates/join", { method: "POST", headers: { "content-type": "application/json", origin: "https://perugiaparty.com", "cf-connecting-ip": "10.2.0.1", ...h }, body: typeof b === "string" ? b : JSON.stringify(b) }); return { status: r.status, d: await r.json() }; };
  assert.deepEqual(await post({ email: "a@example.test" }), { status: 503, d: { error: "unavailable" } }); // without the table: an honest error
  await DB.prepare(fs.readFileSync(path.join(HERE, "../migrations/0000_updates_list.sql"), "utf8").replace(/--.*$/gm, "").trim().replace(/;$/, "")).run();
  assert.deepEqual(await post({ email: " Anna@Example.test ", lang: "it" }), { status: 200, d: { ok: true } }); assert.equal((await post({ email: "anna@example.test", lang: "en" })).status, 200);
  const { results } = await DB.prepare("SELECT * FROM updates_list").all(); assert.equal(results.length, 1); assert.equal(results[0].email, "anna@example.test"); assert.equal(results[0].lang, "en"); assert.equal(results[0].confirmed_at, null); assert.match(results[0].key_hash, /^wait:/);
  for (const b of [{ email: "nope" }, { email: ["a@example.test"] }, { email: "a@example.test\nbcc:x@example.test" }, {}, null, "x", "[]"]) assert.equal((await post(b, { "cf-connecting-ip": "10.2.0.2" })).status, 400);
  assert.equal((await post({ email: "b@example.test" }, { origin: "https://evil.test" })).status, 403); assert.equal((await post("{}", { "content-type": "text/plain" })).status, 415); assert.equal((await get("/api/updates/join")).status, 404); assert.equal((await post("x".repeat(3000), { "cf-connecting-ip": "10.2.0.3" })).status, 413);
  let last; for (let i = 0; i < 21; i++) last = await post({ email: "c@example.test" }, { "cf-connecting-ip": "10.2.0.4" }); assert.equal(last.status, 429);
  assert.equal((await DB.prepare("SELECT COUNT(*) n FROM updates_list").first()).n, 2);
  for (const p of ["/", "/italian", "/erasmus"]) { const { t } = await get(p); assert.equal(t.match(/<form class="nl"/g).length, 1); assert.ok(!/Follow @|Segui @/.test(t)); }
});
test("every picture, style and link of the new homepage exists", async () => {
  for (const p of ["/", "/italian", "/erasmus"]) { const { t } = await get(p), css = fs.readFileSync(PUB + "/home/home.css", "utf8");
    for (const [, u] of [...t.matchAll(/(?:src|href)="(\/[^"#?]*)/g), ...css.matchAll(/url\(["']?(\/[^"')?]+)/g)]) assert.ok([200, 301].includes((await get(u)).status), u); }
});
test("shared links show the new share picture and text", async () => {
  for (const [p, l, w] of [["/", "en", "New month"], ["/italian", "it", "Ogni mese"], ["/erasmus", "er", "New city"]]) { const { t } = await get(p); assert.ok(t.includes(`property="og:image" content="https://perugiaparty.com/share-${l}.jpg"`)); assert.match(t, new RegExp(`og:title" content="[^"]*${w}`)); assert.equal((await get(`/share-${l}.jpg`)).status, 200); }
});
test("a missing file is never remembered, a real one is", async () => {
  const a = await get("/home/nothing.webp"), b = await get("/home/home.css?v=1"); assert.deepEqual([a.status, a.h.get("cache-control")], [404, "no-store"]); assert.equal(b.status, 200); assert.match(b.h.get("cache-control"), /immutable/);
});
test("an event is published: the pages with the request form are back, and the splash switch works again", async () => {
  await DB.prepare("UPDATE event SET published = 1, requests_open = 1, splash = 0, tag = 'T', name = 'Test' WHERE id = 1").run(); const r = await get("/"); assert.ok(r.t.includes("/api/request")); assert.ok(!r.t.includes("New month"));
  await DB.prepare("UPDATE event SET splash = 1 WHERE id = 1").run(); assert.ok((await get("/")).t.includes("maintenance")); await DB.prepare("UPDATE event SET published = 0, requests_open = 0 WHERE id = 1").run(); assert.ok((await get("/")).t.includes("New month"));
});
test("the double addresses go to the real ones", async () => { for (const [a, b] of [["/home/en", "/"], ["/home/it.html", "/italian"], ["/home/er", "/erasmus"]]) { const r = await get(a); assert.deepEqual([r.status, r.h.get("location")], [301, "https://perugiaparty.com" + b]); } });
test("old website: closed without the key", async () => {
  assert.match((await get("/old")).t, /Paste the preview link/);
  for (const p of ["/old/", "/old/home", "/old/crew.html", "/old/site.css", "/old/%68ome", "/old//home"]) for (const h of [{}, { cookie: "__Secure-pp_old=" + "0".repeat(64) }]) { const r = await get(p, h); assert.ok(p === "/old/" ? /Paste/.test(r.t) : r.status === 302, p + r.status); }
  for (const k of ["", "x", KEY + "x", KEY.slice(1), "undefined", "null"]) { const r = await open(k); assert.equal(r.status, 403); assert.equal(r.headers.get("set-cookie"), null); }
});
test("old website: opens with the key or the whole preview link, and every page and file is there", async () => {
  for (const v of [KEY, "https://perugiaparty.com/?preview=" + KEY]) assert.equal((await open(v)).status, 303);
  const c = (await open(KEY)).headers.get("set-cookie"); assert.match(c, /HttpOnly; Secure; SameSite=Lax/); assert.ok(!c.includes(KEY)); const h = { cookie: c.split(";")[0] };
  const list = (await get("/old/", h)).t, pages = [...list.matchAll(/href="(\/old\/[^"]+)"/g)].map((m) => m[1]); assert.equal(pages.length, 14);
  for (const p of pages) { const r = await get(p, h); assert.equal(r.status, 200, p); assert.match(r.h.get("x-robots-tag"), /noindex/); assert.match(r.h.get("content-security-policy"), /connect-src 'none'; form-action 'none'/);
    for (const [, u] of r.t.matchAll(/(?:src|href)="(\/[a-z][^"#?]*)/g)) if (u !== "/favicon-v2.png") { assert.ok(u.startsWith("/old/"), p + " leaves to " + u); assert.equal((await get(u, h)).status, 200, p + " " + u); } }
});
test("old website: no key in the database means closed for everyone", async () => { await DB.prepare("UPDATE event SET preview_key = NULL WHERE id = 1").run(); assert.equal((await open("")).status, 403); assert.equal((await open("null")).status, 403); });
test("guessing the key stops", async () => { const s = []; for (let i = 0; i < 40; i++) s.push((await open("wrong")).status); assert.ok(s.includes(429)); });
}
