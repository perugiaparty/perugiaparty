// Runs the real Worker on Cloudflare's own runtime with an empty local database and a fake Google.
// No real email can leave: every outgoing request ends in this file. Only tools/updates-site.mjs passes "real" to reach Google.
// Needs Miniflare 5: set TOOLS to the folder that holds node_modules.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, "..");
const { Miniflare, Response } = createRequire(path.resolve(process.env.TOOLS || ROOT, "x.js"))("miniflare");
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
// the same browser rules as the live site, from public/_headers
const RULES = Object.fromEntries(fs.readFileSync(path.join(ROOT, "public/_headers"), "utf8").replace(/\r/g, "").split("\n\n")[0].split("\n").slice(1).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
export async function boot({ vars = {}, port, human = true, sql = "", real, page, post, get, framed } = {}) {
  const google = { mails: [], tokens: 0, fail: 0, slow: 0 }, logs = [], outside = [];
  const outbound = async (req) => {
    if (real) { const r = await real(req); return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } }); }
    const u = new URL(req.url);
    if (u.hostname === "graph.instagram.com" && google.ig) return Response.json(google.ig);
    if (u.hostname.endsWith("cdninstagram.com") || u.hostname === "evil.test") { google.pics = (google.pics || 0) + 1; return new Response(google.pic); }
    if (u.hostname === "oauth2.googleapis.com") { google.tokens++; google.asked = await req.text(); return Response.json({ access_token: "fake-access", expires_in: 3599 }); }
    if (u.hostname === "gmail.googleapis.com") {
      if (google.slow) await new Promise((r) => setTimeout(r, google.slow));
      if (google.fail) return new Response("secret detail", { status: google.fail });
      const raw = Buffer.from((await req.json()).raw, "base64url").toString();
      const parts = raw.split(/\r\n--pp\w+\r\n/).slice(1).map((p) => Buffer.from(p.split("\r\n\r\n").slice(1).join("").split("--pp")[0], "base64").toString());
      google.mails.push({ raw, to: /^To: <(.*)>/m.exec(raw)[1], from: /^From: (.*)\r/m.exec(raw)[1], subject: Buffer.from(/=\?UTF-8\?B\?(.*)\?=/.exec(raw)[1], "base64").toString(), text: parts[0], html: parts[1], key: (/#confirm\.([0-9a-f]{64})/.exec(parts[0]) || [])[1], auth: req.headers.get("authorization") });
      return Response.json({ id: "1" });
    }
    if (u.hostname === "challenges.cloudflare.com") { const f = await req.text(); return Response.json({ success: human && (f.includes("human-ok") || f.includes("DUMMY")) }); }
    outside.push(u.hostname); return new Response("blocked", { status: 500 });
  };
  const assets = async (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname), pub = path.join(ROOT, "public");
    if (post && req.method === "POST") return post(req, p);
    if (get) { const g = await get(req, p); if (g) return g; }
    if (page && p === "/sw.js") return new Response("", { status: 404 }); // the old app script blocks files on http://localhost
    if (page && (p === "/new" || p === "/" || p === "/home/app-en")) return new Response(page(), { headers: { ...RULES, ...(framed ? { "X-Frame-Options": "SAMEORIGIN" } : {}), "Content-Security-Policy": RULES["Content-Security-Policy"].replace(/frame-ancestors [^;]*/, (a) => (framed ? "frame-ancestors 'self'" : a)).replace("font-src", "font-src data:").replace("img-src", "img-src blob:"), "content-type": TYPE[".html"], "cache-control": "no-store" } });
    for (const f of [p, p + ".html", path.join(p, "index.html")]) { const full = path.join(pub, f); if (full.startsWith(pub) && fs.existsSync(full) && fs.statSync(full).isFile()) return new Response(fs.readFileSync(full), { headers: { ...RULES, ...(framed ? { "X-Frame-Options": "SAMEORIGIN", "Content-Security-Policy": RULES["Content-Security-Policy"].replace(/frame-ancestors [^;]*/, "frame-ancestors 'self'") } : {}), "content-type": TYPE[path.extname(full)] || "application/octet-stream" } }); }
    return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
  };
  const src = path.join(ROOT, "src"), code = () => { const modules = {};
  for (const f of ["index.js", ...fs.readdirSync(src).filter((f) => f !== "index.js")]) modules[f] = { type: "esm", contents: framed ? fs.readFileSync(path.join(src, f), "utf8").replace('"X-Frame-Options": "DENY"', '"X-Frame-Options": "SAMEORIGIN"').replace("frame-src ", "frame-src 'self' ").replace("frame-ancestors 'none'", "frame-ancestors 'self'") : fs.readFileSync(path.join(src, f), "utf8") }; return modules; };
  const env = { UPDATES_MAIL: "on", AUTH_SECRET: "only-for-tests-" + "x".repeat(32), GMAIL_CLIENT_ID: "fake-id", GMAIL_CLIENT_SECRET: "fake-client-secret", GMAIL_REFRESH_TOKEN: "fake-refresh", GMAIL_FROM: "party@example.test", ...vars };
  const options = () => ({ port, handleStructuredLogs: (l) => logs.push(l.message), workers: [{
    config: { name: "pp", compatibilityDate: "2026-09-01", manifest: { mainModule: "index.js", modulesRoot: src, modules: code() },
      env: { DB: { type: "d1", id: "test" }, ASSETS: { type: "fetcher", handler: assets }, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v).map(([k, value]) => [k, { type: "text", value }])) } },
    dev: { stripCfConnectingIp: false, outboundService: { type: "fetcher", handler: outbound } } }] });
  const mf = new Miniflare(options());
  const { DB } = await mf.getBindings();
  for (const file of ["tests/forms.schema.sql", ...(vars.ACCOUNTS ? ["migrations/0001_email_login.sql", "migrations/0002_account_profiles.sql"] : []), "migrations/0003_updates_list.sql", "migrations/0006_offer_by_email.sql", ...(vars.ACCOUNTS ? ["migrations/0004_one_click_login.sql", "migrations/0005_door_sessions.sql"] : [])]) for (const s of fs.readFileSync(path.join(ROOT, file), "utf8").replace(/--.*$/gm, "").split(";")) if (s.trim()) await DB.prepare(s).run();
  for (const s of sql.split(";")) if (s.trim()) await DB.prepare(s).run();
  return { Response, reload: () => mf.setOptions(options()), mf, DB, google, logs, outside };
}
