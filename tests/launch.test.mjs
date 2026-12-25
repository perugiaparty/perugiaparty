// The website with and without an event, on the real Worker with an empty local database. TOOLS=<folder with node_modules/miniflare> node --test tests/launch.test.mjs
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
test("the double addresses go to the real ones", async () => { for (const [a, b] of [["/home/en", "/"], ["/home/it.html", "/italian"], ["/home/er", "/erasmus"]]) { const r = await get(a); assert.deepEqual([r.status, r.h.get("location")], [301, "https://perugiaparty.com" + b]); } });
const EV = (x = {}) => { const v = { published: 1, requests_open: 1, splash: 0, tag: "T", name: "Test <b>&", starts_at: "2027-05-07T22:00:00+02:00", doors: "22:00", poster: null, capacity: null, turnstile_site_key: null, turnstile_secret: null, ...x }; return DB.prepare("UPDATE event SET " + Object.keys(v).map((k) => k + " = ?").join(", ") + " WHERE id = 1").bind(...Object.values(v)).run(); };
const PAGES = ["/", "/italian", "/erasmus"];
test("an event is published: the same new homepage, with its name, date and the sign-up window", async () => {
  await EV(); for (const p of PAGES) { const r = await get(p), it = p === "/italian"; assert.equal(r.status, 200); assert.ok(r.t.includes("/home/home.css"), p); assert.match(r.t, /data-ev="open"/); assert.ok(r.t.includes("Test &lt;b&gt;&amp;") && !r.t.includes("Test <b>&"), "name is escaped"); assert.ok(r.t.includes(it ? "Venerdì 7 maggio, 22:00" : "Friday 7 May, 22:00")); assert.match(r.t, /<dialog id="su"/); assert.ok(!r.t.includes('<form class="nl"')); assert.ok(!/data-notify[^>]*href="#(?!sign-up)/.test(r.t)); assert.match(r.t, /"@type":"Event"/); assert.ok(!/€\s?\d|\d\s?€/.test(r.t)); assert.equal(r.h.get("etag"), null); }
});
test("published but not open yet: the email field stays and there is no sign-up window", async () => { await EV({ requests_open: 0 }); for (const p of PAGES) { const { t } = await get(p); assert.match(t, /data-ev="soon"/); assert.match(t, /<form class="nl"/); assert.ok(!t.includes('<dialog id="su"')); assert.ok(t.includes(p === "/italian" ? "Le iscrizioni aprono presto" : "Sign-up opens soon")); } });
test("sold out: the waitlist", async () => { await EV({ capacity: 1 }); await DB.prepare("INSERT INTO guests (token, event, name, ig, status, verified) VALUES ('fffffffffffffffffffffff1', 'T', 'A', 'a', 'paid', 1)").run(); const { t } = await get("/"); assert.ok(t.includes("Sold out")); assert.ok(t.includes("Join the waitlist")); await DB.prepare("DELETE FROM guests").run(); });
test("poster: only from our own website", async () => { await EV({ poster: "https://evil.test/x.jpg" }); assert.ok(!(await get("/")).t.replace(/<script type="application\/ld[^]*?<\/script>/g, "").includes("evil.test")); await EV({ poster: "data:image/png;base64,iVBORw0KGgo=" }); assert.match((await get("/")).t, /class="qm poster"/); });
test("spam protection shows only with both keys", async () => { await EV({ turnstile_site_key: "site-key-1" }); assert.ok(!(await get("/")).t.includes("site-key-1")); await EV({ turnstile_site_key: "site-key-1", turnstile_secret: "s3cret-x" }); const { t } = await get("/"); assert.ok(t.includes('data-key="site-key-1"')); assert.ok(!t.includes("s3cret-x")); });
test("coming soon switch: hides the homepage, the preview link opens it, no event means no switch", async () => {
  await EV({ splash: 1 }); assert.ok((await get("/")).t.includes("maintenance")); assert.ok((await get("/?preview=wrong")).t.includes("maintenance")); assert.ok((await get("/?preview=" + KEY)).t.includes('data-ev="open"')); await EV({ splash: 1, published: 0 }); assert.ok(!(await get("/")).t.includes("maintenance")); });
test("sign-up from the window reaches the ticket page", async () => {
  await EV({ name: "Test" }); const r = await mf.dispatchFetch("https://perugiaparty.com/api/request", { method: "POST", headers: { "content-type": "application/json", origin: "https://perugiaparty.com", "cf-connecting-ip": "10.9.9.9" }, body: JSON.stringify({ name: "Test Guest", ig: "new.guest", phone: "", intro: "", website: "", turnstile: "", age: true, rules: true, lang: "en" }) }), d = await r.json(); assert.equal(r.status, 200, JSON.stringify(d)); const k = await get("/api/ticket?t=" + d.token), j = JSON.parse(k.t); assert.deepEqual([j.status, j.verified, j.vcode], ["requested", false, d.vcode]); await DB.prepare("DELETE FROM guests").run(); });
test("nothing of the old website is left", async () => {
  for (const p of ["/old", "/old/home", "/old/site.css", "/fonts/fonts.css", "/brand/wordmark-2.png", "/posters/halcoween.jpg"]) assert.equal((await get(p)).status, 404, p);
  for (const [a, b] of [["/italian.html", "/italian"], ["/erasmus.html", "/erasmus"], ["/index.html?pr=anna", "/?pr=anna"]]) { const r = await get(a); assert.deepEqual([r.status, r.h.get("location")], [301, "https://perugiaparty.com" + b]); }
  const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? all(path.join(d, f.name)) : [path.join(d, f.name)]);
  for (const f of all(PUB).filter((f) => /\.(html|css|js)$/.test(f) && !/vendor/.test(f))) { const s = fs.readFileSync(f, "utf8").replace(/\.story[^{}]*{[^}]*}/g, ""), hit = /figtree|wordmark-|fonts\.css|\/ill\/|\/posters\/|#f4ead7|(?<!fill=.")#141210|\/#(request|nights)\b/i.exec(s); assert.ok(!hit, f + " " + (hit || [])[0]); }
});
test("every page: its files and links exist", async () => { await EV({ name: "Test" }); for (const p of ["/ticket", "/biglietto", "/pr", "/photos", "/nothing", "/soon", "/privacy", "/terms", "/termini", "/crew", "/door"]) { const { t } = await get(p); for (const [, u] of t.replace(/<script[^]*?<\/script>/g, (x) => x.slice(0, x.indexOf(">") + 1)).matchAll(/(?:src|href)="(\/[^"#?$]*)/g)) assert.ok([200, 301, 307].includes((await get(u)).status), p + " " + u); } });
}
