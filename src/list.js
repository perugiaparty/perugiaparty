// The email field on the homepage: "We email you the theme and date." Only saves the address, no email goes out from here.
// Same table as the full email version (branch email-accounts, migration 0003). That version sends everyone who waits one "Confirm your email" first.
// Nothing here may log an email address.
const MAX = 5000;
const out = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export function normEmail(v) {
  const e = (typeof v === "string" && v.length <= 300 ? v : "").trim().toLowerCase();
  return e.length <= 254 && /^[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(e) && e.indexOf("@") <= 64 ? e : "";
}
export async function join(req, env, tooMany) {
  if (req.method !== "POST") return out({ error: "not_found" }, 404);
  const o = req.headers.get("origin");
  if (o ? o !== new URL(req.url).origin : req.headers.get("sec-fetch-site") !== "same-origin") return out({ error: "forbidden" }, 403);
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return out({ error: "bad_request" }, 415);
  if (await tooMany(req, env, "updates")) return out({ error: "slow" }, 429);
  let b; try { const t = await req.text(); if (t.length > 2048) return out({ error: "bad_request" }, 413); b = JSON.parse(t); } catch { return out({ error: "bad_request" }, 400); }
  const email = normEmail(b && b.email), lang = b && b.lang === "it" ? "it" : "en";
  if (!email) return out({ error: "email" }, 400);
  try {
    await env.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM updates_list) < ?5 ON CONFLICT(email) DO UPDATE SET lang = ?2").bind(email, lang, "wait:" + crypto.randomUUID(), Date.now(), MAX).run();
    if (!(await env.DB.prepare("SELECT 1 AS ok FROM updates_list WHERE email = ?").bind(email).first())) return out({ error: "full" }, 503);
  } catch { console.error("updates list: could not save"); return out({ error: "unavailable" }, 503); }
  return out({ ok: true }); // the same answer for a new and a known address
}
