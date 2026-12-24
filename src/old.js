// The website from before 24 December 2026 (public/old). Opens with the preview key from the admin panel, then this browser remembers it.
// The pages can show themselves but never reach the live site: no requests, no forms, no service worker.
const sha = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0; };
const HEAD = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "strict-transport-security": "max-age=31536000; includeSubDomains" };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; form-action 'none'; worker-src 'none'; frame-ancestors 'none'; base-uri 'none'";
const ask = (wrong) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Old website | PerugiaParty</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#090909;color:#fff;font:18px/1.5 Arial,sans-serif}form{width:min(420px,100% - 48px)}h1{font-size:30px;margin:0 0 8px}label{display:block;margin:0 0 20px;color:#ccc}input{display:block;box-sizing:border-box;width:100%;margin-top:8px;padding:14px;border:0;border-radius:4px;font:inherit}button{width:100%;padding:15px;border:0;border-radius:4px;background:#b90000;color:#fff;font:inherit;cursor:pointer}p{color:#ff8a80}</style></head><body><form method="post" action="/old"><h1>Old website</h1><label>Paste the preview link from the admin panel<input name="key" type="password" autocomplete="off" required></label>${wrong ? '<p role="alert">That link is not right.</p>' : ""}<button>Open</button></form></body></html>`,
  { status: wrong ? 403 : 200, headers: { ...HEAD, "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });

export async function oldSite(req, env, url, { getEvent, tooMany, slowDown }) {
  let key = ""; try { key = String(((await getEvent(env)) || {}).preview_key || ""); } catch (e) {}
  const want = key.length >= 8 ? await sha("old-site:" + key) : "";
  if (req.method === "POST") {
    if (url.pathname !== "/old") return new Response("Not found", { status: 404, headers: HEAD });
    if (await tooMany(req, env, "login")) return slowDown();
    let v = ""; try { v = String((await req.formData()).get("key") || "").trim().slice(0, 500); } catch (e) {}
    v = (/[?&]preview=([^&#\s]+)/.exec(v) || [])[1] || v; try { v = decodeURIComponent(v); } catch (e) {}
    if (!want || !same(await sha("old-site:" + v), want)) return ask(true);
    return new Response(null, { status: 303, headers: { ...HEAD, location: "/old/", "set-cookie": `__Secure-pp_old=${want}; Path=/old; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
  }
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Not found", { status: 404, headers: HEAD });
  const have = (/(?:^|;\s*)__Secure-pp_old=([0-9a-f]{64})/.exec(req.headers.get("cookie") || "") || [])[1] || "";
  if (!want || !same(have, want)) return url.pathname === "/old" || url.pathname === "/old/" ? ask(false) : Response.redirect(url.origin + "/old", 302);
  if (url.pathname === "/old") return Response.redirect(url.origin + "/old/", 302);
  const r = await env.ASSETS.fetch(req), h = new Headers(r.headers);
  for (const [k, x] of Object.entries(HEAD)) h.set(k, x); h.set("content-security-policy", CSP);
  return new Response(r.body, { status: r.status, headers: h });
}
