import { pushTick, apiPush } from "./push.js";
import { newKey, sha, cookie, withCookie, fromHere } from "./session.js";
import { apiCrew, crewDm, crewApprovedDms, crewNewsPush } from "./crew.js";
import { nameGender, ita } from "./names.js";
import { oldSite } from "./old.js";
import { apiUpdates, giveOffer, cleanUpdates, offerOff, sendNews, sendOffers, sendWaiting, updatesOn } from "./updates.js";
import { accountsOn, apiAccount, statusMails, cleanAccounts } from "./account.js";
// PerugiaParty site worker: serves the static site and a small JSON API.
// Guests only ever see their own record, looked up by a long random token.
// All organizer actions happen in the private admin panel, never through this API.

const PANEL_URL = "https://claude.ai/artifact/9c9SN73G39oNZDCugxh9fx";
const TOKEN_RE = /^[a-z0-9]{24}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function newToken() {
  const alph = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => alph[b % alph.length]).join("");
}

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

/* ---- PR: a guest brings new friends, every N who pay takes a fixed amount off their own ticket ---- */
const prOn = (ev) => Number(ev.pr_on) === 1 && Number(ev.pr_need) > 0 && Number(ev.pr_off) > 0;
const prSlugify = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "").slice(0, 20);
async function prFreeSlug(env, ev, name, ig) {
  let base = prSlugify(name.split(" ")[0]) || prSlugify(ig) || "pr";
  for (let i = 0; i < 20; i++) {
    const tryIt = i ? base + i : base;
    const taken = await env.DB.prepare("SELECT 1 FROM pr WHERE event = ? AND slug = ?").bind(ev.tag, tryIt).first();
    if (!taken) return tryIt;
  }
  return base + newToken().slice(0, 4);
}
const prRow = (env, ev, ig) => env.DB.prepare("SELECT * FROM pr WHERE event = ? AND ig = ?").bind(ev.tag, normIg(ig)).first();
/* who this PR brought, and which of them count: paid, new to PerugiaParty, not themselves */
async function prFriends(env, ev, ig) {
  const rows = (await env.DB.prepare(
    "SELECT name, ig, status, deadline FROM guests WHERE event = ? AND invited_by = ? AND status NOT IN ('declined','removed') ORDER BY created_at"
  ).bind(ev.tag, normIg(ig)).all()).results || [];
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    const f = normIg(r.ig);
    if (!f || f === normIg(ig) || seen.has(f)) continue;
    seen.add(f);
    const paid = r.status === "paid" || r.status === "in";
    const old = await prCameBefore(env, ev, f);
    out.push({ name: clean(r.name, 40), ig: f, status: r.status, paid, counts: paid && !old, old, g: nameGender(r.name) });
  }
  return out;
}
/* new to PerugiaParty: no paid place at any earlier party, and not flagged as a returner */
async function prCameBefore(env, ev, ig) {
  const p = await env.DB.prepare("SELECT came_before FROM people WHERE ig = ?").bind(ig).first();
  if (p && p.came_before) return true;
  const r = await env.DB.prepare("SELECT 1 FROM guests WHERE lower(ig) = ? AND event <> ? AND status IN ('paid','in') LIMIT 1").bind(ig, ev.tag).first();
  return !!r;
}
async function prStateFor(env, ev, ig) {
  if (!prOn(ev) || !ig) return null;
  const row = await prRow(env, ev, ig);
  if (!row) return { state: "none" };
  if (row.status !== "ok") return { state: row.status === "no" ? "no" : "asked" };
  const friends = await prFriends(env, ev, ig);
  const counted = friends.filter((f) => f.counts).length;
  const need = Number(ev.pr_need), off = Number(ev.pr_off), cap = Number(ev.pr_max) || 0;
  let blocks = Math.floor(counted / need);
  if (cap > 0) blocks = Math.min(blocks, cap);
  return {
    state: "ok", slug: row.slug, url: `https://perugiaparty.com/pr/${row.slug}`,
    need, off, counted, blocks,
    friends,
  };
}
/* the booking fee per round. It rides on top of the ticket: guests.price stays the ticket alone,
   so the venue receipt and the rounds keep working, and every amount we ask for adds the fee. */
/* a price Matt set by hand still carries the normal service fee */
const feeOf = (ev, tier) => (ev && (Number(ev["fee_" + tier]) || (tier === "special" ? Number(ev.fee_normal) : 0))) || 0;
const tierTotal = (ev, tier) => {
  const p = Number(ev["price_" + tier]);
  return Number.isFinite(p) && p > 0 ? p + feeOf(ev, tier) : null;
};
/* what this guest has to transfer: ticket plus the fee of their round, less what they earned as a PR */
const payable = (ev, g, discount) => {
  const p = Number(g.price) || 0;
  return p > 0 ? Math.max(0, p - (Number(discount) || 0)) + feeOf(ev, g.ticket) : p;
};
// a PR pays the full ticket first and is paid back after (Matt, 24 Dec 2026), so prBack never lowers what they transfer
const payableNow = async (env, ev, g) => payable(ev, g, await offerOff(env, g));
/* what a PR gets back so far: 1 euro per new friend who paid, and the full amount from pr_need friends on */
const prBack = (st) => (st.counted >= st.need ? st.off : Math.min(st.counted, st.off));

function priceRange(ev) {
  const p = ["early", "normal", "late"].map((t) => tierTotal(ev, t)).filter((n) => Number.isFinite(n) && n > 0);
  if (!p.length) return null;
  return { min: Math.min(...p), max: Math.max(...p) };
}

// ---- rate limits: stop bots and code-guessing (counts per IP, stored as a hash, never the IP itself) ----
const LIMITS = { short: [30, 600], request: [6, 600], rerequest: [6, 600], login: [8, 600], invite: [40, 600], door: [20, 600], doorteam: [300, 600], crew: [10, 600], crewsign: [5, 3600], tip: [60, 600], nudge: [30, 60], badhook: [5, 600] };
async function hitKey(req, name) {
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pp-rl|" + ip));
  return name + ":" + Array.from(new Uint8Array(buf).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
}
// where someone could guess a password or a code: when counting fails, the door stays shut
const STRICT = ["login", "door", "doorteam", "crew", "crewsign"];
// already over the limit? looks only, counts nothing
async function isLocked(req, env, name) {
  try { const r = await env.DB.prepare("SELECT n, reset FROM hits WHERE k = ?").bind(await hitKey(req, name)).first(); return !!r && r.n > (LIMITS[name] || [30])[0] && r.reset > Date.now(); } catch (e) { return STRICT.includes(name); }
}
async function tooMany(req, env, name) {
  const [max, win] = LIMITS[name] || [30, 600];
  const k = await hitKey(req, name);
  const now = Date.now();
  try {
    const r = await env.DB.prepare(
      "INSERT INTO hits (k, n, reset) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN hits.reset < ? THEN 1 ELSE hits.n + 1 END, reset = CASE WHEN hits.reset < ? THEN ? ELSE hits.reset END RETURNING n"
    ).bind(k, now + win * 1000, now, now, now + win * 1000).first();
    return r && r.n > max;
  } catch (e) { return STRICT.includes(name); } // a normal guest page never closes because of the counter
}
const slowDown = () => json({ error: "Too many tries. Wait a few minutes and try again." }, 429);

async function getEvent(env) {
  return env.DB.prepare("SELECT * FROM event WHERE id = 1").first();
}

async function heldPlaces(env, tag) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests WHERE event = ? AND status IN ('approved','paid','in') AND COALESCE(ticket,'') <> 'crew'").bind(tag).first();
  return r?.n || 0;
}
// How many places each round has already taken (approved, paid or at the door).
async function tierUsed(env, tag) {
  const rows = (await env.DB.prepare(
    "SELECT ticket, COUNT(*) AS n FROM guests WHERE event = ? AND status IN ('approved','paid','in') GROUP BY ticket"
  ).bind(tag).all()).results || [];
  return Object.fromEntries(rows.map((r) => [r.ticket, Number(r.n) || 0]));
}
// The round that applies right now: the first one with a price whose own limit is not
// full yet. A round without a limit never ends, so it is the last one that can apply.
// Prices go up by how many people are in, never by the clock.
function tierFromCounts(ev, used) {
  const order = ["early", "normal", "late"];
  const priced = order.filter((t) => ev["price_" + t] != null && ev["price_" + t] !== "");
  if (!priced.length) return "normal";
  for (const t of priced) {
    const cap = Number(ev["cap_" + t]);
    if (!(cap > 0)) return t;                       // no limit: this round stays open
    if ((used[t] || 0) < cap) return t;             // still room at this price
  }
  return priced[priced.length - 1];                 // every round full: the last price stands
}
async function tierNow(env, ev) {
  return tierFromCounts(ev, await tierUsed(env, ev.tag));
}
// how many are in this round when its limit counts, or -1 when it has none
async function tierCount(env, ev, tier) { return Number(ev["cap_" + tier]) > 0 ? (await tierUsed(env, ev.tag))[tier] || 0 : -1; }
// Places left in the current ticket round. When a round has its own limit and is full,
// the next round counts. Without round limits, falls back to the overall guest limit.
async function spotsLeft(env, ev) {
  const order = ["early", "normal", "late"];
  const hasCaps = order.some((t) => Number(ev["cap_" + t]) > 0);
  const total = Number(ev.capacity) > 0 ? Math.max(0, Number(ev.capacity) - (await heldPlaces(env, ev.tag)) - Math.max(0, Number(ev.offline_going) || 0)) : null;
  if (!hasCaps) return total;
  const used = await tierUsed(env, ev.tag);
  for (const t of order.slice(order.indexOf(tierFromCounts(ev, used)))) {
    if (ev["price_" + t] == null || ev["price_" + t] === "") continue;
    const cap = Number(ev["cap_" + t]);
    if (!(cap > 0)) return total; // this round has no limit
    const left = cap - (used[t] || 0);
    if (left > 0) return total == null ? left : Math.min(left, total);
  }
  return 0;
}
async function soldOut(env, ev) {
  const cap = Number(ev.capacity);
  if (!cap || cap <= 0) return false;
  return (await heldPlaces(env, ev.tag)) + Math.max(0, Number(ev.offline_going) || 0) >= cap;
}

// ---- people: one record per Instagram handle, shared across editions ----
const normIg = (ig) => { const h = String(ig || "").trim().replace(/^@+/, "").toLowerCase(); return h ? "@" + h : ""; };
function returnersOnly(ev) {
  const t = ev && ev.returners_until ? Date.parse(ev.returners_until) : NaN;
  return Number.isFinite(t) && Date.now() < t;
}
// Came before = ticked by Matt in the admin panel, or checked in at an earlier edition.
async function isReturner(env, ig, currentTag) {
  if (!ig) return false;
  const p = await env.DB.prepare("SELECT came_before FROM people WHERE ig = ?").bind(ig).first();
  if (p && p.came_before) return true;
  const r = await env.DB.prepare("SELECT 1 FROM guests WHERE lower(ig) = ? AND status = 'in' AND event <> ? LIMIT 1").bind(ig, currentTag || "").first();
  return !!r;
}
async function upsertPerson(env, ig, name, phone) {
  if (!ig) return;
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO people (ig, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?) " +
    "ON CONFLICT(ig) DO UPDATE SET name = excluded.name, phone = COALESCE(NULLIF(excluded.phone, ''), people.phone), updated_at = excluded.updated_at"
  ).bind(ig, name, phone || "", now, now).run();
}
// Personal verify + login code, like "H26-K7M4QX". Guests DM it to @perugiaparty to prove the Instagram is theirs.
const VC_ALPH = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newVcode(tag) {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return `${tag || "PP"}-${Array.from(b, (x) => VC_ALPH[x % VC_ALPH.length]).join("")}`;
}
async function isBlocked(env, ig) {
  if (!ig) return false;
  const p = await env.DB.prepare("SELECT blocked FROM people WHERE ig = ?").bind(ig).first();
  return !!(p && Number(p.blocked));
}
const BLOCKED_MSG = "We can't accept a request from this Instagram. DM @perugiaparty if you think this is a mistake.";
async function personVerified(env, ig) {
  if (!ig) return false;
  const p = await env.DB.prepare("SELECT verified FROM people WHERE ig = ?").bind(ig).first();
  return !!(p && Number(p.verified));
}
// Someone proved the account: other unconfirmed requests with that Instagram for this party were made by someone else.
async function dropUnconfirmed(env, tag, ig, keepToken) {
  await env.DB.prepare("UPDATE guests SET removed_from = status, status = 'removed', removed_reason = 'Used this Instagram without confirming it. The real owner confirmed by DM.', removed_at = ? WHERE event = ? AND lower(ig) = ? AND verified = 0 AND token <> ? AND status IN ('requested','waitlist','approved')")
    .bind(Date.now(), tag, ig, keepToken || "").run();
}
async function markVerified(env, g, igsid) {
  const ig = normIg(g.ig), now = Date.now();
  if (ig) await dropUnconfirmed(env, g.event, ig, g.token);
  await env.DB.prepare("UPDATE guests SET verified = 1, verified_at = ?, ig_mismatch = NULL WHERE token = ?").bind(now, g.token).run();
  if (ig) await env.DB.prepare("UPDATE people SET verified = 1, igsid = COALESCE(?, igsid), updated_at = ? WHERE ig = ?").bind(igsid || null, now, ig).run();
}
// Short personal links: perugiaparty.com/t/k7m4qxp2ab (10 characters, rate-limited against guessing)
const SHORT_RE = /^[a-z2-9]{10}$/;
async function shortFor(env, g) {
  if (g.short) return g.short;
  for (let i = 0; i < 5; i++) {
    const c = newToken().slice(0, 10);
    try { const r = await env.DB.prepare("UPDATE guests SET short = ? WHERE token = ? AND short IS NULL").bind(c, g.token).run(); if (r.meta && r.meta.changes) { g.short = c; return c; } } catch (e) { continue; }
    const again = await env.DB.prepare("SELECT short FROM guests WHERE token = ?").bind(g.token).first();
    if (again && again.short) { g.short = again.short; return again.short; }
  }
  return null;
}
const shortUrl = (code, token) => code ? `https://perugiaparty.com/t/${code}` : `https://perugiaparty.com/ticket.html?t=${token}`;
async function shortRedirect(url, env) {
  const c = url.pathname.slice(3).toLowerCase().replace(/\/$/, "");
  if (!SHORT_RE.test(c)) return null;
  const g = await env.DB.prepare("SELECT token, lang FROM guests WHERE short = ?").bind(c).first();
  if (!g) return null;
  // Italian guests land straight on the Italian page, so they never see an English flash
  const page = g.lang === "it" ? "/biglietto.html" : "/ticket.html";
  return new Response(null, { status: 302, headers: { location: `${page}?t=${g.token}`, "cache-control": "no-store" } });
}
function inviteLimit(ev) { const n = Number(ev.invites_per_guest ?? 1); return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 1; }
async function invitesUsed(env, ev, ig) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM guests WHERE event = ? AND invited_by = ? AND status NOT IN ('declined','removed')").bind(ev.tag, ig).first();
  return r?.n || 0;
}
async function inviteCode(env, ig) {
  let p = await env.DB.prepare("SELECT invite_code FROM people WHERE ig = ?").bind(ig).first();
  if (!p) return null;
  let code = p.invite_code;
  for (let i = 0; !code && i < 5; i++) {
    const c = newToken().slice(0, 8);
    try { await env.DB.prepare("UPDATE people SET invite_code = ? WHERE ig = ? AND invite_code IS NULL").bind(c, ig).run(); } catch (e) { continue; }
    code = (await env.DB.prepare("SELECT invite_code FROM people WHERE ig = ?").bind(ig).first())?.invite_code;
  }
  return code || null;
}
async function inviteFor(env, ev, ig) {
  const limit = inviteLimit(ev);
  if (!limit) return null;
  const code = await inviteCode(env, ig);
  if (!code) return null;
  const used = await invitesUsed(env, ev, ig);
  return { url: `https://perugiaparty.com/?invite=${code}`, limit, left: Math.max(0, limit - used) };
}
// ---- bring new friends: when N friends who never came before have paid, your ticket is free ----
const refOn = (ev) => Number(ev.ref_on) === 1 && Number(ev.ref_need) > 0;
async function refStats(env, ev) {
  const rows = (await env.DB.prepare("SELECT ig, invited_by FROM guests WHERE event = ? AND invited_by IS NOT NULL AND status IN ('paid','in')").bind(ev.tag).all()).results || [];
  const seen = new Set(), per = {};
  for (const r of rows) {
    const f = normIg(r.ig);
    if (!f || seen.has(f) || f === r.invited_by) continue;
    seen.add(f);
    if (await isReturner(env, f, ev.tag)) continue; // only friends who never came before count
    per[r.invited_by] = (per[r.invited_by] || 0) + 1;
  }
  const need = Number(ev.ref_need);
  return { per, need, earned: Object.values(per).filter((n) => n >= need).length, max: Number(ev.ref_max) > 0 ? Number(ev.ref_max) : null };
}
async function hasPlace(env, ev, ig) {
  return !!(await env.DB.prepare("SELECT 1 FROM guests WHERE event = ? AND lower(ig) = ? AND status IN ('approved','paid','in') LIMIT 1").bind(ev.tag, ig).first());
}
async function resolveInvite(env, ev, code) {
  if (!code || !/^[a-z0-9]{8}$/.test(code)) return null;
  const p = await env.DB.prepare("SELECT ig, name FROM people WHERE invite_code = ?").bind(code).first();
  if (!p || (await isBlocked(env, p.ig)) || !(await personVerified(env, p.ig))) return null;
  const first = String(p.name || "").split(" ")[0];
  // "bring friends" links work for anyone with a place, once early access is over
  if (refOn(ev) && !returnersOnly(ev) && (await hasPlace(env, ev, p.ig))) return { ig: p.ig, first, left: 999, ref: true };
  if (!(await isReturner(env, p.ig, ev.tag))) return null;
  const left = inviteLimit(ev) - (await invitesUsed(env, ev, p.ig));
  return { ig: p.ig, first, left };
}
function parseProgram(text) {
  return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(\d{1,2})[:.](\d{2})\s*[-–·:]?\s*(.+)$/);
    return m ? { time: `${m[1].padStart(2, "0")}:${m[2]}`, title: m[3].slice(0, 80) } : { time: "", title: l.slice(0, 80) };
  }).slice(0, 20);
}

// Log in on any phone with Instagram + personal code.
// party photos: only for people who signed up (confirmed on Instagram) for that party; the album link never sits in the page
async function apiPhotos(req, env) {
  let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  let ig = "";
  const t = String(body.t || "");
  if (TOKEN_RE.test(t)) {
    const g = await env.DB.prepare("SELECT ig FROM guests WHERE token = ?").bind(t).first();
    ig = g ? normIg(g.ig) : "";
  } else if (body.ig) {
    // the Instagram they signed up with
    ig = normIg(clean(body.ig, 40));
    const ok = ig ? await env.DB.prepare("SELECT 1 FROM guests WHERE lower(ig) = ? LIMIT 1").bind(ig).first() : null;
    if (!ok) { await sleep(800); return json({ error: "We can't find that Instagram on a guest list. Try your first and last name instead." }, 404); }
  } else {
    // or their name, the way they wrote it when they asked for a place
    const name = clean(body.name, 60).replace(/\s+/g, " ").trim();
    if (name.split(" ").length < 2) { await sleep(500); return json({ error: "Add your Instagram, or your first and last name." }, 400); }
    const g = await env.DB.prepare(
      "SELECT ig FROM guests WHERE lower(trim(name)) = ? AND status IN ('paid','in','approved') ORDER BY created_at DESC LIMIT 1"
    ).bind(name.toLowerCase()).first();
    if (!g) { await sleep(800); return json({ error: "We can't find that name on a guest list. Write it the way you wrote it when you asked for your place." }, 404); }
    ig = normIg(g.ig);
  }
  if (!ig) return json({ error: "We couldn't find you." }, 404);
  const blocked = await env.DB.prepare("SELECT 1 FROM people WHERE lower(ig) = ? AND blocked = 1").bind(ig).first();
  const rows = blocked ? [] : ((await env.DB.prepare(
    "SELECT h.name, h.site_title, h.photos_url, h.photos_until, h.closed_at FROM history h WHERE h.photos_url IS NOT NULL AND h.tag IN (SELECT event FROM guests WHERE lower(ig) = ? AND (verified = 1 OR status IN ('paid','in'))) ORDER BY h.closed_at DESC"
  ).bind(ig).all()).results || []);
  if (!rows.length) return json({ error: "No photos for you yet. Photos are only for people who signed up for that party." }, 403);
  // albums are online for a limited time (photos_until), then the link is gone
  const live = rows.filter((r) => !Number(r.photos_until) || Number(r.photos_until) > Date.now());
  if (!live.length) return json({ error: "The photos aren't online anymore. They were up for 7 days." }, 410);
  return json({ albums: live.map((r) => ({ title: r.site_title || r.name, url: r.photos_url, until: Number(r.photos_until) || null })) });
}
async function apiLogin(req, env) {
  let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const ig = normIg(clean(body.ig, 40));
  const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!ig || code.length < 7) { await sleep(500); return json({ error: "Add your Instagram and your code." }, 400); }
  const g = await env.DB.prepare("SELECT token FROM guests WHERE lower(ig) = ? AND replace(vcode, '-', '') = ? ORDER BY created_at DESC LIMIT 1").bind(ig, code).first();
  if (!g) { await sleep(800); return json({ error: "That Instagram and code don't match. Check the code in your DMs from @perugiaparty." }, 404); }
  return json({ ok: true, token: g.token });
}

// ---- Instagram: guests DM their code, we confirm the account is theirs and reply automatically ----
const igApi = (env) => env.IG_API || "https://graph.instagram.com/v23.0"; // overridable for local tests
async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}
function sameText(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
// Small diagnostics log for the Instagram connection (kept to the last 200 lines).
async function igLog(env, kind, detail) {
  try {
    await env.DB.prepare("INSERT INTO ig_log (at, kind, detail) VALUES (?, ?, ?)").bind(Date.now(), kind, String(detail || "").slice(0, 500)).run();
    await env.DB.prepare("DELETE FROM ig_log WHERE id < (SELECT MAX(id) - 200 FROM ig_log)").run();
  } catch (e) {}
}
async function igWebhookVerify(url, env) {
  const ev = await getEvent(env);
  const ok = ev && ev.ig_verify_token && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === ev.ig_verify_token;
  await igLog(env, ok ? "verify-ok" : "verify-fail", `mode=${url.searchParams.get("hub.mode")} token_match=${!!ok}`);
  return ok ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200 }) : new Response("Forbidden", { status: 403 });
}
async function igSend(env, ev, recipient, text) {
  try {
    const r = await fetch(`${igApi(env)}/me/messages`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ev.ig_token}` }, body: JSON.stringify({ recipient: { id: recipient }, message: { text } }) });
    await igLog(env, r.ok ? "reply-ok" : "reply-fail", r.ok ? "" : (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { await igLog(env, "reply-error", String(e)); return false; }
}
async function igUsername(env, ev, igsid) {
  try {
    const r = await fetch(`${igApi(env)}/${encodeURIComponent(igsid)}?fields=username&access_token=${encodeURIComponent(ev.ig_token)}`);
    const d = await r.json();
    if (!d || !d.username) await igLog(env, "username-fail", JSON.stringify(d).slice(0, 300));
    return d && d.username ? String(d.username) : null;
  } catch (e) { return null; }
}
// they wrote again, so the 24 h window is open: send the status messages Instagram refused before
async function retryBlockedDms(env, igsid) {
  const r = await env.DB.prepare("UPDATE guests SET ig_sent = 'retry' WHERE ig_fail = 1 AND lower(ig) IN (SELECT ig FROM people WHERE igsid = ?)").bind(igsid).run();
  if (r.meta && r.meta.changes) await igStatusDms(env);
}
async function igHandleDm(env, ev, igsid, text) {
  const found = [...String(text).toUpperCase().matchAll(/(?<![A-Z0-9])([A-Z0-9]{1,5})[-\s]?([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/g)];
  // crew sign-up codes (CREW-XXXXXX) are handled by the crew module
  const crewCode = found.find((m) => m[1] === "CREW");
  if (crewCode) { await crewDm(env, ev, igsid, `CREW-${crewCode[2]}`, { igSend, igUsername, igLog }); return; }
  let g = null;
  for (const m of found) {
    g = await env.DB.prepare("SELECT * FROM guests WHERE vcode = ?").bind(`${m[1]}-${m[2]}`).first();
    if (g) break;
  }
  if (!g && ev && ev.tag && found.some((m) => m[1] === String(ev.tag).toUpperCase())) {
    await igLog(env, "bad-code", found.map((m) => m[0]).join(","));
    await igSend(env, ev, igsid, "Code not found. Copy it again and send it here.");
    return;
  }
  if (!g) { // not a code: Matt answers this DM himself
    await env.DB.prepare("UPDATE people SET last_dm_at = ? WHERE igsid = ?").bind(Date.now(), igsid).run();
    await retryBlockedDms(env, igsid);
    await igLog(env, "no-code", String(text).slice(0, 80)); return;
  }
  const username = await igUsername(env, ev, igsid);
  await igLog(env, "dm", `code=${g.vcode} sender=${igsid} username=${username}`);
  if (username) await env.DB.prepare("UPDATE people SET igsid = ?, last_dm_at = ? WHERE ig = ?").bind(igsid, Date.now(), normIg(username)).run();
  if (username) await retryBlockedDms(env, igsid);
  if (!username) return;
  const first = String(g.name || "").split(" ")[0];
  if (normIg(username) === normIg(g.ig)) {
    // one request per Instagram per party: a second code from the same account points to the request already confirmed
    const active = await env.DB.prepare("SELECT * FROM guests WHERE event = ? AND lower(ig) = ? AND verified = 1 AND token <> ? AND status IN ('requested','waitlist','approved','paid','in') ORDER BY verified_at LIMIT 1")
      .bind(g.event, normIg(g.ig), g.token).first();
    if (active || g.status === "removed") {
      const keep = active || g;
      if (active && g.status !== "removed") {
        await env.DB.prepare("UPDATE guests SET removed_from = status, status = 'removed', removed_reason = 'Double request: this Instagram already has a confirmed request for this party.', removed_at = ? WHERE token = ?").bind(Date.now(), g.token).run();
      }
      await igSend(env, ev, igsid, active
        ? `You already have a request for this party, ${String(active.name || "").split(" ")[0]}.`
        : "This request was cancelled. DM us if you need help.");
      return;
    }
    await markVerified(env, g, igsid);
    const back = Number(g.is_returning) === 1 || (await isReturner(env, normIg(g.ig), ev && ev.tag));
    await igSend(env, ev, igsid, [
      isIt(g)
        ? (back
            ? ita(nameGender(g.name),
                `Bentornata su @perugiaparty, ${first}! La tua richiesta è arrivata.`,
                `Bentornato su @perugiaparty, ${first}! La tua richiesta è arrivata.`,
                `Di nuovo qui, ${first}! La tua richiesta su @perugiaparty è arrivata.`)
            : ita(nameGender(g.name),
                `Benvenuta su @perugiaparty, ${first}! La tua richiesta è arrivata.`,
                `Benvenuto su @perugiaparty, ${first}! La tua richiesta è arrivata.`,
                `Ciao ${first}! La tua richiesta su @perugiaparty è arrivata.`))
        : (back ? `Welcome back to @perugiaparty, ${first}! Your request is received.`
                : `Welcome to @perugiaparty, ${first}! Your request is received.`),
      ``,
      `Link: ${shortUrl(await shortFor(env, g), g.token)}`,
    ].join("\n"));
  } else {
    await env.DB.prepare("UPDATE guests SET ig_mismatch = ? WHERE token = ?").bind(normIg(username), g.token).run();
    await igSend(env, ev, igsid, "This code belongs to another account");
  }
}
async function igWebhook(req, env) {
  const raw = await req.text();
  const ev = await getEvent(env);
  if (!ev || !ev.ig_app_secret || !ev.ig_token) { await igLog(env, "not-set-up", ""); return new Response("Not set up", { status: 503 }); }
  const sig = req.headers.get("x-hub-signature-256") || "";
  if (!sameText(sig, "sha256=" + (await hmacHex(ev.ig_app_secret, raw)))) { if (!(await tooMany(req, env, "badhook"))) await igLog(env, "bad-signature", ""); return new Response("Bad signature", { status: 401 }); }
  await igLog(env, "post", raw.slice(0, 400));
  let body; try { body = JSON.parse(raw); } catch { return new Response("ok"); }
  for (const entry of body.entry || []) {
    // Meta sends messages either as entry.messaging[] or as entry.changes[{ field: "messages", value }]
    const items = [...(entry.messaging || []), ...(entry.changes || []).filter((c) => c.field === "messages" && c.value).map((c) => c.value)];
    for (const m of items) {
      if (!m.message || m.message.is_echo || !m.message.text || !m.sender) continue;
      try { await igHandleDm(env, ev, String(m.sender.id), m.message.text); } catch (e) { await igLog(env, "handle-error", String(e)); }
    }
  }
  return new Response("ok");
}
// Turn on message webhooks for the @perugiaparty account itself (needed once, retried every 10 minutes until it works).
async function igEnsureSubscribed(env, force) {
  const ev = await getEvent(env);
  if (!ev || !ev.ig_token || ev.ig_subscribed_at) return;
  if (!force && new Date().getMinutes() % 2 !== 0) return; // every 2 minutes until it works
  try {
    const r = await fetch(`${igApi(env)}/me/subscribed_apps?subscribed_fields=messages&access_token=${encodeURIComponent(ev.ig_token)}`, { method: "POST" });
    const t = await r.text();
    await igLog(env, r.ok ? "subscribe-ok" : "subscribe-fail", t.slice(0, 300));
    if (r.ok && /"success"\s*:\s*true/.test(t)) await env.DB.prepare("UPDATE event SET ig_subscribed_at = ? WHERE id = 1").bind(Date.now()).run();
  } catch (e) { await igLog(env, "subscribe-error", String(e)); }
}

// Instagram tokens last 60 days: refresh every few weeks.
async function refreshIgToken(env) {
  const ev = await getEvent(env);
  if (!ev || !ev.ig_token) return;
  if (ev.ig_token_at && Date.now() - Number(ev.ig_token_at) < 20 * 864e5) return;
  try {
    const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(ev.ig_token)}`);
    const d = await r.json();
    if (d && d.access_token) await env.DB.prepare("UPDATE event SET ig_token = ?, ig_token_at = ? WHERE id = 1").bind(d.access_token, Date.now()).run();
  } catch (e) {}
}

async function apiInvite(url, env) {
  const ev = await getEvent(env);
  if (!ev || !ev.published || !ev.tag) return json({ ok: false });
  const inv = await resolveInvite(env, ev, url.searchParams.get("c") || "");
  if (!inv) return json({ ok: false, error: "This invite link isn't valid anymore." });
  if (inv.left <= 0) return json({ ok: false, error: `${inv.first}'s invite has already been used.` });
  return json({ ok: true, from: inv.first, ig: inv.ig });
}

async function apiEvent(env) {
  const ev = await getEvent(env);
  const splash = ev && Number(ev.splash) === 1 ? { splash: true, splash_title: ev.splash_title || "", splash_text: ev.splash_text || "" } : { splash: false };
  if (!ev || !ev.published) return json({ published: false, ...splash });
  return json({
    returners_only: returnersOnly(ev),
    returners_until: ev.returners_until || null,
    published: true,
    name: ev.name,
    starts_at: ev.starts_at,
    date_label: ev.date_label,
    doors: ev.doors,
    price: priceRange(ev),
    // what the next person to be approved pays right now (rounds move on numbers, not dates)
    price_now: tierTotal(ev, await tierNow(env, ev)),
    fee_now: feeOf(ev, await tierNow(env, ev)),
    pr_on: prOn(ev) ? 1 : 0,
    pr_need: prOn(ev) ? Number(ev.pr_need) : null,
    pr_off: prOn(ev) ? Number(ev.pr_off) : null,
    tier_now: await tierNow(env, ev),
    requests_open: !!ev.requests_open,
    sold_out: await soldOut(env, ev),
    pair_free: Number(ev.pair_free) || 0,
    // real number of places left at the current price (tier name is never sent)
    spots_left: await spotsLeft(env, ev),
    // people already coming (set in admin) + everyone who signed up on the website
    signed_up: Math.max(0, Number(ev.offline_going) || 0) + (((await env.DB.prepare("SELECT COUNT(*) AS n FROM guests WHERE event = ? AND status IN ('requested','waitlist','approved','paid','in') AND COALESCE(ticket,'') <> 'crew'").bind(ev.tag).first()) || {}).n || 0),
    poster: ev.poster ? (String(ev.poster).startsWith("data:") ? `/api/poster?v=${ev.updated_at || 0}` : ev.poster) : null,
    turnstile: ev.turnstile_site_key || null,
    ...splash,
  });
}

async function verifyTurnstile(env, ev, token, req) {
  if (!ev.turnstile_site_key || !ev.turnstile_secret) return env.TEST_MODE === "on"; // no keys: only a test site may skip this
  if (!token) return false;
  const form = new FormData();
  form.append("secret", ev.turnstile_secret);
  form.append("response", token);
  const ip = req.headers.get("CF-Connecting-IP"); if (ip) form.append("remoteip", ip);
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const d = await r.json();
    return !!d.success;
  } catch { return false; } // no answer is not a yes
}

// where the request was sent from: Cloudflare's approximate city and country for the connection
// Request-form answers in the language of the page they used
const IT_MSG = {
  "Send the form again.": "Invia di nuovo il modulo.",
  "Requests aren't open right now. Follow @perugiaparty on Instagram for the next date.":
    "Le richieste non sono aperte adesso. Segui @perugiaparty su Instagram per la prossima data.",
  "Please complete the human check above the button and try again.":
    "Completa la verifica sopra il pulsante e riprova.",
  "Add your full name.": "Aggiungi nome e cognome.",
  "Add your Instagram handle, like @yourname.": "Aggiungi il tuo profilo Instagram, tipo @iltuonome.",
  "Confirm you're 18+ and accept the house rules.": "Conferma di avere 18+ anni e accetta le regole della casa.",
  "This Instagram already has a confirmed request for this party. Log in with your code on your ticket page, or DM us.":
    "Questo Instagram ha già una richiesta confermata per questa serata. Entra con il tuo codice sulla pagina del biglietto, o scrivici.",
  "This invite link has already been used or isn't valid anymore.":
    "Questo link di invito è già stato usato o non è più valido.",
  "Right now only guests who came before, and the friends they invite, can request a place. Requests open for everyone soon.":
    "Per ora possono richiedere un posto solo chi è già venuto e gli amici che invitano. Le richieste aprono per tutti a breve.",
};
const say = (msg, lang) => (lang === "it" && IT_MSG[msg]) || msg;

async function apiRequest(req, env) {
  let body;
  try { body = await req.json(); } catch { return json({ error: "Send the form again." }, 400); }
  const lang = String((body && body.lang) || "").slice(0, 2).toLowerCase() === "it" ? "it" : "en";
  if (body.website) return json({ ok: true, token: newToken() }); // honeypot: pretend success
  const ev = await getEvent(env);
  if (!ev || !ev.published || !ev.requests_open || !ev.tag) {
    return json({ error: say("Requests aren't open right now. Follow @perugiaparty on Instagram for the next date.", lang) }, 409);
  }
  if (!(await verifyTurnstile(env, ev, body.turnstile, req))) return json({ error: say("Please complete the human check above the button and try again.", lang) }, 400);
  const name = clean(body.name, 80);
  let ig = clean(body.ig, 40).replace(/^@+/, "");
  const phone = clean(body.phone, 30);
  const note = clean(body.intro, 500);
  let withIg = clean(body.with, 40).replace(/^@+/, "").toLowerCase();
  withIg = /^[a-z0-9._]{1,30}$/.test(withIg) ? "@" + withIg : null;
  if (name.length < 2) return json({ error: say("Add your full name.", lang) }, 400);
  if (!/^[A-Za-z0-9._]{1,30}$/.test(ig)) return json({ error: say("Add your Instagram handle, like @yourname.", lang) }, 400);
  if (body.age !== true || body.rules !== true) return json({ error: say("Confirm you're 18+ and accept the house rules.", lang) }, 400);
  ig = "@" + ig.toLowerCase();
  if (await isBlocked(env, ig)) { await sleep(400); return json({ error: BLOCKED_MSG }, 403); }
  // an unconfirmed request doesn't lock the handle: whoever proves the account by DM keeps it
  const dup = await env.DB.prepare("SELECT 1 FROM guests WHERE event = ? AND lower(ig) = ? AND verified = 1 AND status IN ('requested','waitlist','approved','paid','in')")
    .bind(ev.tag, ig).first();
  if (dup) return json({ error: say("This Instagram already has a confirmed request for this party. Log in with your code on your ticket page, or DM us.", lang) }, 409);
  const returning = await isReturner(env, ig, ev.tag);
  let inviter = null;
  if (body.invite) {
    const inv = await resolveInvite(env, ev, String(body.invite));
    if (inv && inv.left > 0 && inv.ig !== ig) inviter = inv.ig;
    else if (returnersOnly(ev) && !returning) return json({ error: say("This invite link has already been used or isn't valid anymore.", lang) }, 409);
  }
  if (!inviter && body.pr) {
    const row = await env.DB.prepare("SELECT ig FROM pr WHERE event = ? AND slug = ? AND status = 'ok'").bind(ev.tag, prSlugify(body.pr)).first();
    if (row && normIg(row.ig) !== ig) inviter = normIg(row.ig);
  }
  if (returnersOnly(ev) && !returning && !inviter) {
    return json({ error: say("Right now only guests who came before, and the friends they invite, can request a place. Requests open for everyone soon.", lang) }, 409);
  }
  const status = (await soldOut(env, ev)) ? "waitlist" : "requested";
  const token = newToken(), vcode = newVcode(ev.tag);
  if (withIg === ig) withIg = null;
  await env.DB.prepare("INSERT INTO guests (token, event, name, ig, phone, note, status, created_at, invited_by, is_returning, vcode, verified, with_ig, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)")
    .bind(token, ev.tag, name, ig, phone, note, status, Date.now(), inviter, returning ? 1 : 0, vcode, withIg, lang).run();
  await upsertPerson(env, ig, name, phone);
  // signed up for an earlier event: five euro off, once. If this fails they still have their request
  await giveOffer(env, ig, ev.tag).catch(() => {});
  // asked to be a PR on the same form: their place is requested first, Miltiad decides after
  let prAsked = false;
  if (body.pr_ask && prOn(ev)) {
    await prApply(env, ev, ig, name, body.bring, body.who);
    prAsked = true;
  }
  return json({ ok: true, token, vcode, ig, waitlist: status === "waitlist", pr_asked: prAsked });
}

// One tap from an old ticket page: request a place for the current edition with the same details.
async function apiRerequest(req, env) {
  let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const t = String(body.t || "");
  if (!TOKEN_RE.test(t)) return json({ error: "This link isn't valid." }, 404);
  const g = await env.DB.prepare("SELECT * FROM guests WHERE token = ?").bind(t).first();
  if (!g) return json({ error: "We couldn't find your details." }, 404);
  const ev = await getEvent(env);
  if (!ev || !ev.published || !ev.requests_open || !ev.tag) return json({ error: "Requests aren't open right now." }, 409);
  if (g.event === ev.tag) return json({ ok: true, token: g.token });
  const ig = normIg(g.ig);
  if (!ig) return json({ error: "Request with the form on the homepage." }, 409);
  if (await isBlocked(env, ig)) return json({ error: BLOCKED_MSG }, 403);
  const proven = g.status === "in" || Number(g.verified) === 1;
  const existing = await env.DB.prepare("SELECT token, verified FROM guests WHERE event = ? AND lower(ig) = ? AND status IN ('requested','waitlist','approved','paid','in') ORDER BY verified DESC LIMIT 1").bind(ev.tag, ig).first();
  // an old request nobody confirmed proves nothing: it must never open a ticket that may be someone else's
  if (existing && !proven) return json({ error: "This Instagram already has a request for this party. Log in with your code on your ticket page, or DM us." }, 409);
  if (existing && Number(existing.verified) === 1) return json({ ok: true, token: existing.token });
  const returning = await isReturner(env, ig, ev.tag);
  if (returnersOnly(ev) && !returning) return json({ error: "Early access is for guests who came before. Requests open for everyone soon." }, 409);
  const status = (await soldOut(env, ev)) ? "waitlist" : "requested";
  const token = newToken();
  // the old personal link proves it's them when that ticket was used at the door or confirmed by DM
  if (proven) await dropUnconfirmed(env, ev.tag, ig, null);
  await env.DB.prepare("INSERT INTO guests (token, event, name, ig, phone, note, status, created_at, is_returning, vcode, verified, verified_at) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)")
    .bind(token, ev.tag, g.name, ig, g.phone || "", status, Date.now(), returning ? 1 : 0, newVcode(ev.tag), proven ? 1 : 0, proven ? Date.now() : null).run();
  if (proven) await env.DB.prepare("UPDATE people SET verified = 1 WHERE ig = ?").bind(ig).run();
  await upsertPerson(env, ig, g.name, g.phone);
  await giveOffer(env, ig, ev.tag).catch(() => {});
  return json({ ok: true, token, waitlist: status === "waitlist" });
}

// optional tip for the crew, chosen on the pay screen (whole euros, 0–50); only while the guest still has to pay
async function apiTip(req, env) {
  let b; try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const t = String(b.t || ""), tip = Math.round(Number(b.tip));
  if (!TOKEN_RE.test(t) || !Number.isFinite(tip) || tip < 0 || tip > 50) return json({ error: "Bad request" }, 400);
  const r = await env.DB.prepare("UPDATE guests SET tip = ? WHERE token = ? AND status = 'approved'").bind(tip, t).run();
  return json({ ok: !!(r.meta && r.meta.changes), tip });
}
/* ---- PR: asking to become one, from the ticket or from /pr ---- */
/* no approval needed: the link works at once (Matt, 24 Dec 2026). Someone the crew removed stays removed */
async function prApply(env, ev, ig, name, bring, who) {
  for (let i = 0; i < 5; i++) { // two people with the same first name at the same moment never share a link
    const slug = i < 4 ? await prFreeSlug(env, ev, name, ig) : newToken().slice(0, 12), r = await env.DB.prepare(
    "INSERT INTO pr (event, name, ig, bring, who, status, slug, created_at, decided_at) SELECT ?1, ?2, ?3, ?4, ?5, 'ok', ?6, ?7, ?7 WHERE NOT EXISTS (SELECT 1 FROM pr WHERE event = ?1 AND slug = ?6 AND ig <> ?3) " +
      "ON CONFLICT (event, ig) DO UPDATE SET name = excluded.name, bring = excluded.bring, who = excluded.who, status = 'ok', slug = COALESCE(pr.slug, excluded.slug), decided_at = excluded.decided_at WHERE pr.status = 'asked'"
    ).bind(ev.tag, name, ig, clean(bring || "", 20), clean(who || "", 120), slug, Date.now()).run();
    if (r.meta.changes || (await prRow(env, ev, ig))) return;
  }
}
async function prAsk(req, env) {
  const ev = await getEvent(env);
  if (!ev || !prOn(ev)) return json({ error: "Not open right now." }, 409);
  let body = {};
  try { body = await req.json(); } catch (e) { return json({ error: "Bad request." }, 400); }
  const lang = body.lang === "it" ? "it" : "en";
  let ig = "", name = "", token = null;
  // from the ticket we already know who they are
  if (body.token && TOKEN_RE.test(String(body.token))) {
    const g = await env.DB.prepare("SELECT token, name, ig FROM guests WHERE token = ?").bind(String(body.token)).first();
    if (g) { ig = normIg(g.ig); name = clean(g.name, 60); token = g.token; }
  }
  // only with your own ticket link: an Instagram name is public, so it must never open a ticket or apply for someone else
  if (!token || !ig || !name) return json({ need_place: true, error: say("Request your place first, then you can be a marketeer.", lang) }, 409);
  const here = await env.DB.prepare("SELECT 1 FROM guests WHERE token = ? AND event = ? AND status IN ('requested','waitlist','approved','paid','in')").bind(token, ev.tag).first();
  if (!here) return json({ need_place: true, error: say("Request your place first, then you can be a marketeer.", lang) }, 409);
  const row = await prRow(env, ev, ig);
  if (row && row.status === "no") return json({ error: say("You can’t be a marketeer for this event. DM us with questions.", lang) }, 409);
  if (row && row.status === "ok") return json({ ok: true, token, state: "ok" });
  await prApply(env, ev, ig, name, body.bring, body.who);
  return json({ ok: true, token, state: "ok" });
}
/* a PR link: /pr/<slug> drops you on the form with their name attached */
async function prLink(url, env) {
  const slug = prSlugify(url.pathname.slice(4));
  const ev = await getEvent(env);
  if (!ev || !slug) return Response.redirect("https://perugiaparty.com/", 302);
  const row = await env.DB.prepare("SELECT slug FROM pr WHERE event = ? AND slug = ? AND status = 'ok'").bind(ev.tag, slug).first();
  const to = row ? `/?pr=${row.slug}#request` : "/";
  return new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store" } });
}
/* the name behind a PR link, so the form can say who sent you */
async function prWho(url, env) {
  const ev = await getEvent(env);
  const slug = prSlugify(url.searchParams.get("pr") || "");
  if (!ev || !slug) return json({ ok: false });
  const row = await env.DB.prepare("SELECT name FROM pr WHERE event = ? AND slug = ? AND status = 'ok'").bind(ev.tag, slug).first();
  if (!row) return json({ ok: false });
  return json({ ok: true, first: String(row.name || "").split(" ")[0], slug });
}

async function apiTicket(url, env) {
  const t = url.searchParams.get("t") || "";
  if (!TOKEN_RE.test(t)) return json({ error: "This link isn't valid." }, 404);
  const g = await env.DB.prepare("SELECT * FROM guests WHERE token = ?").bind(t).first();
  if (!g) return json({ error: "We couldn't find this request." }, 404);
  const ev = (await getEvent(env)) || {};
  const sameEvent = ev.tag === g.event;
  if (!g.vcode) { g.vcode = newVcode(g.event); await env.DB.prepare("UPDATE guests SET vcode = ? WHERE token = ? AND vcode IS NULL").bind(g.vcode, g.token).run(); }
  // an accepted PR keeps the price they were given: nothing steps up for them
  const prHere = sameEvent ? await prStateFor(env, ev, g.ig) : null;
  const prOk = !!(prHere && prHere.state === "ok");
  const out = { lang: g.lang === "it" ? "it" : "en", status: g.status, name: g.name, event: sameEvent ? ev.name : g.event, ig: g.ig, vcode: g.vcode, link: shortUrl(await shortFor(env, g), g.token), verified: Number(g.verified) === 1, mismatch: !!g.ig_mismatch, ig_auto: !!(ev.ig_token && ev.ig_app_secret) };
  if (g.status === "approved") {
    Object.assign(out, {
      code: g.code, price: g.price, ticket: g.ticket, fee: sameEvent && Number(g.price) > 0 ? feeOf(ev, g.ticket) : 0,
      discount: 0,
      offer: sameEvent ? await offerOff(env, g) : 0, // 5 euro for who signed up before
      door_due: Number(g.door_due) > 0 ? Number(g.door_due) : 0,
      g: nameGender(g.name),
      iban: sameEvent ? ev.iban : null, beneficiary: sameEvent ? ev.beneficiary : null,
      reference: `${g.name} ${g.code}`,
      approved_at: g.approved_at,
      deadline: Number(g.deadline) || null,
      price_held: prOk,
      // why they pay what they pay, when Matt gave them a price of their own
      price_note: g.ticket === "special" && g.price_note ? String(g.price_note).slice(0, 80) : null,
      date_label: sameEvent ? ev.date_label : null,
      tiers: sameEvent ? { early: ev.price_early, normal: ev.price_normal, late: ev.price_late } : null, // expiry dates stay admin-only
    });
  }
  if (g.status === "paid" || g.status === "in") {
    Object.assign(out, {
      code: g.code, price: g.price, crew: g.ticket === "crew",
      price_note: g.ticket === "special" && g.price_note ? String(g.price_note).slice(0, 80) : null,
      location: sameEvent ? ev.location : null,
      date_label: sameEvent ? ev.date_label : null,
      doors: sameEvent ? ev.doors : null,
      starts_at: sameEvent ? ev.starts_at : null,
      qr: `${PANEL_URL}#${g.code}`,
      in_at: g.in_at,
      program: sameEvent ? parseProgram(ev.program) : [],
    });
  }
  // the PR programme: their own link, who they brought, and what it has earned them
  if (sameEvent && prOn(ev)) {
    const st = await prStateFor(env, ev, g.ig);
    if (st) out.pr = st.state === "ok" ? { ...st, back: prBack(st), friends: st.friends.map(({ ig, ...f }) => f) } : st;
    out.pr_rules = { need: Number(ev.pr_need), off: Number(ev.pr_off) };
  }
  // returning guests: early access, one-tap request for the next edition, and an invite for a friend
  const ig = normIg(g.ig);
  const returner = await isReturner(env, ig, ev.tag);
  const trusted = out.verified; // only this request's own proof counts, never someone else's earlier confirmation
  out.returner = returner;
  if (sameEvent && g.status === "requested") out.five = await offerOff(env, { ...g, price: 1 });
  out.priority = returner && trusted;
  if (ev.published && ev.tag && !sameEvent) {
    const mine = ig ? await env.DB.prepare("SELECT token FROM guests WHERE event = ? AND lower(ig) = ? AND verified = 1 AND status IN ('requested','waitlist','approved','paid','in')").bind(ev.tag, ig).first() : null;
    out.next = {
      event: ev.name, date_label: ev.date_label,
      open: !!ev.requests_open && (!returnersOnly(ev) || returner),
      early: returnersOnly(ev) && returner,
      token: mine ? mine.token : null,
    };
  }
  // invite link only for confirmed returning guests whose place for this party is approved
  const placed = trusted && sameEvent && ["approved", "paid", "in"].includes(g.status) && ev.published && ig;
  if (placed && refOn(ev) && !returnersOnly(ev)) {
    const code = await inviteCode(env, ig);
    if (code) {
      const st = await refStats(env, ev), done = st.per[ig] || 0;
      out.ref = { url: `https://perugiaparty.com/?invite=${code}`, need: st.need, done: Math.min(done, st.need), earned: done >= st.need, full: done < st.need && st.max != null && st.earned >= st.max, refund: g.price ?? null };
    }
  } else if (placed && returner) out.invite = await inviteFor(env, ev, ig);
  return json(out);
}

// ---- door scanner (perugiaparty.com/door), protected by the door password set in the admin panel ----
async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// only wrong passwords count, so a busy door is never slowed down. A connection that opened the scanner with the right
// password in the last 12 hours gets more room: one phone with an old password must not shut out the team on that wifi
async function doorLimit(req, env) {
  try { return (await env.DB.prepare("SELECT 1 FROM hits WHERE k = ? AND reset > ?").bind(await hitKey(req, "doorok"), Date.now()).first()) ? "doorteam" : "door"; } catch (e) { return "door"; }
}
async function doorKnown(req, env) {
  const until = Date.now() + 12 * 3600 * 1000;
  try { await env.DB.prepare("INSERT INTO hits (k, n, reset) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET reset = ?2").bind(await hitKey(req, "doorok"), until).run(); } catch (e) {}
}
const DOOR = "__Host-pp_door";
// until 14 hours after the start, so nobody is thrown out during the night. Opened long before the event: two days, to try it out
function doorUntil(ev, now) {
  const start = Date.parse(ev.starts_at || ""), H = 36e5;
  return start > now + 72 * H ? now + 48 * H : Math.max(start + 14 * H || 0, now + 14 * H);
}
async function doorAuth(body, env, req, action) {
  const ev = await getEvent(env);
  if (!fromHere(req)) return { error: json({ error: "Not allowed." }, 403) };
  if (!ev || !ev.door_hash) return { error: json({ error: "No door password is set. Set one in the admin panel under Event & website." }, 403) };
  // the password only opens the scanner. After that every call uses the cookie
  if (action !== "login") {
    const k = cookie(req, DOOR), h = /^[0-9a-f]{64}$/.test(k) && fromHere(req, true) ? await sha(k) : "";
    const s = h && (await env.DB.prepare("SELECT * FROM door_sess WHERE hash = ? AND expires_at > ?").bind(h, Date.now()).first());
    if (!s || s.event !== ev.tag || !sameText(s.door_hash, String(ev.door_hash))) return { error: json({ error: "Log in to the door again." }, 401) };
    return { ev, s };
  }
  const pw = String(body.password || "");
  const limit = await doorLimit(req, env);
  if (await isLocked(req, env, limit)) return { error: slowDown() };
  if (!pw || !sameText(await sha256hex(pw), String(ev.door_hash))) { const over = await tooMany(req, env, limit); await sleep(800); return { error: over ? slowDown() : json({ error: "Wrong door password." }, 401) }; }
  return { ev };
}
function codeFrom(text) {
  const m = String(text || "").toUpperCase().match(/PP-?[A-Z0-9]{1,5}-?[A-Z0-9]{4}/);
  if (!m) return null;
  const raw = m[0].replace(/-/g, "");
  return raw;
}
async function doorStats(env, tag) {
  const ev = await getEvent(env).catch(() => null);
  const r = await env.DB.prepare("SELECT SUM(status='in') AS inside, SUM(status='paid') AS waiting FROM guests WHERE event = ?").bind(tag).first();
  return { inside: r?.inside || 0, waiting: r?.waiting || 0, max: ev && Number(ev.venue_max) > 0 ? Number(ev.venue_max) : null };
}
async function findByCode(env, tag, text) {
  const norm = codeFrom(text) || String(text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!norm || norm.length < 4) return null;
  const rows = await env.DB.prepare("SELECT * FROM guests WHERE code IS NOT NULL AND (replace(code,'-','') = ? OR (event = ? AND substr(replace(code,'-',''), -4) = ?)) ORDER BY event = ? DESC LIMIT 2")
    .bind(norm, tag, norm.slice(-4), tag).all();
  const list = rows.results || [];
  if (list.length === 2 && norm.length <= 4) return { ambiguous: true };
  return list[0] || null;
}
// the amount the venue rings up for one entry: the set amount for everyone, never more than the guest paid.
// Paid less (e.g. €15) -> that amount, marked "non beve". Crew or free -> €0, "omaggio". Never shows what anyone paid above the set amount.
const receiptFor = (g, ev) => ({ ...receiptBase(g, ev), door_due: Number(g.door_due) > 0 ? Number(g.door_due) : 0 });
const receiptBase = (g, ev) => {
  const base = ev.receipt_price == null || ev.receipt_price === "" ? null : Number(ev.receipt_price);
  if (base == null) return { receipt: null, receipt_note: "" };
  // agreed with the venue: €20 per guest who drinks, €15 non beve, €0 omaggio
  if (g.receipt_kind === "omaggio") return { receipt: 0, receipt_note: "Omaggio" };
  if (g.receipt_kind === "nonbeve") return { receipt: Math.min(base, 15), receipt_note: "Non beve" };
  if (g.receipt_kind === "beve") return { receipt: base, receipt_note: "" };
  const paid = g.price == null || g.price === "" ? base : Number(g.price);
  if (g.ticket === "crew" || paid <= 0) return { receipt: 0, receipt_note: "Omaggio" };
  if (paid < base) return { receipt: paid, receipt_note: "Non beve" };
  return { receipt: base, receipt_note: "" };
};
function doorView(g, ev) {
  // no prices or ticket rounds at the door: whoever checks tickets only needs to know they have paid
  return { name: g.name, code: g.code, status: g.status, crew: g.ticket === "crew", ...receiptFor(g, ev), paid_at: g.paid_at, in_at: g.in_at, removed_reason: g.status === "removed" ? g.removed_reason || "" : "", event: g.event, current: g.event === ev.tag, sign: ev.sign || "" };
}
async function apiDoor(req, env, action) {
  let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const { ev, s, error } = await doorAuth(body, env, req, action);
  if (error) return error;
  if (action === "login") {
    const k = newKey(), now = Date.now(), until = doorUntil(ev, now), old = cookie(req, DOOR);
    await doorKnown(req, env);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM door_sess WHERE expires_at < ? OR door_hash <> ? OR hash = ?").bind(now, ev.door_hash, old ? await sha(old) : ""),
      env.DB.prepare("INSERT INTO door_sess (hash, event, door_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(await sha(k), ev.tag, ev.door_hash, now, until),
    ]);
    return withCookie(json({ ok: true, event: ev.name, sign: ev.sign || "", until, stats: await doorStats(env, ev.tag) }), DOOR, k, (until - now) / 1000);
  }
  if (action === "logout") {
    await env.DB.prepare("DELETE FROM door_sess WHERE hash = ?").bind(s.hash).run();
    return withCookie(json({ ok: true }), DOOR, "", 0);
  }
  if (action === "me") return json({ ok: true, event: ev.name, sign: ev.sign || "", until: s.expires_at, stats: await doorStats(env, ev.tag) });
  if (action === "stats") return json({ stats: await doorStats(env, ev.tag) });
  // the guest list for this party, so the door keeps working when the internet drops
  if (action === "list") {
    const rows = (await env.DB.prepare("SELECT code, name, ig, status, ticket, price, receipt_kind, door_due, paid_at, in_at FROM guests WHERE event = ? AND code IS NOT NULL").bind(ev.tag).all()).results || [];
    return json({ tag: ev.tag, at: Date.now(), guests: rows.map((g) => ({ code: g.code, name: g.name, ig: g.ig || "", status: g.status, crew: g.ticket === "crew", ...receiptFor(g, ev), paid_at: g.paid_at, in_at: g.in_at })), stats: await doorStats(env, ev.tag) });
  }
  // check-ins made offline, sent when the connection is back
  if (action === "sync") {
    const items = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
    const out = [];
    for (const it of items) {
      const g = await findByCode(env, ev.tag, it && it.code);
      if (!g || g.ambiguous || g.event !== ev.tag) { out.push({ code: it && it.code, result: "unknown" }); continue; }
      if (g.status === "paid") {
        const at = Math.min(Date.now(), Number(it.at) || Date.now());
        const c = await env.DB.prepare("UPDATE guests SET status='in', in_at=? WHERE token=? AND status='paid'").bind(at, g.token).run();
        out.push({ code: g.code, name: g.name, result: c.meta && c.meta.changes ? "in" : "already" });
      } else out.push({ code: g.code, name: g.name, result: g.status === "in" ? "already" : g.status });
    }
    return json({ results: out, stats: await doorStats(env, ev.tag) });
  }
  const g = await findByCode(env, ev.tag, body.code);
  if (!g) return json({ found: false, stats: await doorStats(env, ev.tag) });
  if (g.ambiguous) return json({ found: false, ambiguous: true, stats: await doorStats(env, ev.tag) });
  // undo a check-in made by mistake (only shortly after)
  if (action === "undo") {
    if (g.event === ev.tag && g.status === "in" && Date.now() - Number(g.in_at || 0) < 15 * 60 * 1000) {
      await env.DB.prepare("UPDATE guests SET status='paid', in_at=NULL WHERE token=? AND status='in'").bind(g.token).run();
      g.status = "paid"; g.in_at = null;
      return json({ found: true, undone: true, guest: doorView(g, ev), stats: await doorStats(env, ev.tag) });
    }
    return json({ found: true, undone: false, guest: doorView(g, ev), stats: await doorStats(env, ev.tag) });
  }
  if (action === "checkin") {
    if (g.event === ev.tag && g.status === "paid") {
      const now = Date.now();
      const c = await env.DB.prepare("UPDATE guests SET status='in', in_at=? WHERE token=? AND status='paid'").bind(now, g.token).run();
      g.status = "in"; g.in_at = now;
      // another scanner was first: this ticket is already used
      if (!(c.meta && c.meta.changes)) return json({ found: true, guest: doorView(g, ev), stats: await doorStats(env, ev.tag) });
      return json({ found: true, fresh: true, guest: doorView(g, ev), stats: await doorStats(env, ev.tag) });
    }
  }
  return json({ found: true, guest: doorView(g, ev), stats: await doorStats(env, ev.tag) });
}

// Search engines: describe the next party as a schema.org Event inside the homepage HTML.
function eventJsonLd(ev) {
  if (!ev || !ev.published || !ev.name || !ev.starts_at) return null;
  const start = new Date(ev.starts_at);
  if (!(start > new Date())) return null;
  const end = new Date(start.getTime() + 6 * 36e5);
  const prices = ["early", "normal", "late"].map((t) => Number(ev["price_" + t])).filter((n) => n > 0);
  const org = { "@type": "Organization", "@id": "https://perugiaparty.com/#org", name: "PerugiaParty", url: "https://perugiaparty.com/" };
  const data = {
    "@context": "https://schema.org",
    "@type": "Event",
    "@id": "https://perugiaparty.com/#event",
    name: `${ev.name} · PerugiaParty`,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    description: `${ev.name}: a private student and Erasmus party in Perugia${ev.date_label ? " on " + ev.date_label : ""}${ev.doors ? ", doors " + ev.doors : ""}. Request your place on the guest list. 18+.`,
    image: [ev.poster && /^https?:/.test(ev.poster) ? ev.poster : "https://perugiaparty.com/og-image.png?v=2", "https://perugiaparty.com/logo.png"],
    url: "https://perugiaparty.com/",
    inLanguage: "en",
    isAccessibleForFree: false,
    location: { "@type": "Place", name: ev.area ? `${ev.area}, Perugia` : "Perugia", address: { "@type": "PostalAddress", addressLocality: "Perugia", addressRegion: "PG", addressCountry: "IT" } },
    organizer: org,
    performer: org,
    typicalAgeRange: "18-",
    audience: { "@type": "PeopleAudience", suggestedMinAge: 18, audienceType: "University and Erasmus students" },
  };
  if (prices.length) data.offers = {
    "@type": "AggregateOffer", priceCurrency: "EUR",
    lowPrice: String(Math.min(...prices)), highPrice: String(Math.max(...prices)), offerCount: String(prices.length),
    url: "https://perugiaparty.com/#request",
    availability: ev.requests_open ? "https://schema.org/InStock" : "https://schema.org/PreOrder",
    validFrom: new Date(Number(ev.updated_at) || Date.now() - 864e5).toISOString(),
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
async function homepage(req, env) {
  // "Coming soon" switch in the admin panel: show the holding screen instead of the homepage.
  // Only the secret preview link from the admin panel works (?preview=<key>).
  const u = new URL(req.url);
  let ev0 = null; try { ev0 = await getEvent(env); } catch (e) {}
  const pv = u.searchParams.get("preview");
  // email accounts are on: the full new homepage, with sign-up, payment, ticket and profile. The splash switch still covers it during an open event
  const own = { "/italian": "it", "/erasmus": "er" }[u.pathname] || "en";
  if (accountsOn(env) && !(ev0 && Number(ev0.published) === 1 && Number(ev0.splash) === 1)) {
    const page = await env.ASSETS.fetch(new Request(new URL("/home/app-" + own, u), { method: req.method }));
    if (page.ok) { const h = new Headers(page.headers); h.set("cache-control", "no-cache"); return new Response(page.body, { status: 200, headers: h }); }
  }
  // no event is open: the new homepage. As soon as an event is published, the pages with the request form are back
  if (!(ev0 && Number(ev0.published) === 1)) {
    const page = await env.ASSETS.fetch(new Request(new URL("/home/" + own, u), { method: req.method }));
    if (page.ok) { const h = new Headers(page.headers); h.set("cache-control", "no-cache"); return new Response(page.body, { status: 200, headers: h }); }
  }
  if (!(ev0 && ev0.preview_key && pv && pv === ev0.preview_key)) {
    if (ev0 && Number(ev0.splash) === 1) {
      const soon = await env.ASSETS.fetch(new Request(new URL("/soon", u), req));
      const h = new Headers(soon.headers); h.set("cache-control", "no-store");
      return new Response(soon.body, { status: 200, headers: h });
    }
  }
  // one event read (reused from above), and the page + past nights fetched at the same time
  const [res, nights] = await Promise.all([env.ASSETS.fetch(req), pastNightsHtml(env, u.pathname === "/italian" ? "it" : "en").catch(() => null)])
  if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return res;
  let ld = null; const ev1 = ev0;
  try { if (ev1) ld = eventJsonLd(ev1); } catch (e) {}
  const closed = !(ev1 && ev1.published && ev1.requests_open);
  let rw = new HTMLRewriter();
  // "Nights you missed": every party closed in the admin panel, newest first, colours cycling black / red / cream
  if (nights) rw = rw.on("#nights-track", { element(el) { el.setInnerContent(nights, { html: true }); } });
  // no party taking requests: mark the page so the request form is hidden from the first paint
  if (closed) rw = rw.on("html", { element(el) { el.setAttribute("data-closed", ""); } });
  // a party is out: show it right under the top, before everything else
  if (ev1 && ev1.published) rw = rw.on("html", { element(el) { el.setAttribute("data-live", ""); } });
  if (ld) rw = rw.on("head", { element(el) { el.append(`<script type="application/ld+json">${ld}</script>`, { html: true }); } });
  return (closed || ld || nights || (ev1 && ev1.published)) ? rw.transform(res) : res;
}
// Past parties: one shared list for the homepage slider, the /nights/<slug> pages and the sitemap
async function pastNights(env) {
  const rows = (await env.DB.prepare("SELECT name, site_title, site_line, site_line_it, site_seo, starts_at, closed_at FROM history ORDER BY closed_at DESC LIMIT 40").all()).results || [];
  return rows.map((h) => {
    let t = h.site_title;
    if (!t) {
      let n = String(h.name || "").trim();
      if (n && n === n.toUpperCase()) n = n.charAt(0) + n.slice(1).toLowerCase(); // HALCOWEEN -> Halcoween
      const d = new Date(h.starts_at || Number(h.closed_at) || Date.now());
      t = `${n} ’${String(d.getUTCFullYear()).slice(2)}`;
    }
    const slug = t.toLowerCase().replace(/’(\d\d)\b/g, "20$1").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const when = new Date(h.starts_at || Number(h.closed_at) || Date.now());
    return { title: t, slug, line: h.site_line || "", line_it: h.site_line_it || h.site_line || "", seo: h.site_seo || "", when, exact: !!h.starts_at, closed: Number(h.closed_at) || 0 };
  });
}
const escH = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
async function pastNightsHtml(env, lang = "en") {
  const rows = await pastNights(env);
  if (!rows.length) return null;
  return rows.map((h, i) => `<a class="night n${(i % 3) + 1}" href="https://www.instagram.com/perugiaparty/" target="_blank" rel="noopener"><p class="when">${lang === "it" ? (i === 0 ? "Ultima edizione" : "Edizione passata") : (i === 0 ? "Last edition" : "Past edition")}</p><div><h3>${escH(h.title)}</h3></div></a>`).join("");
}
async function nightPage(env, slug) {
  const rows = await pastNights(env);
  const h = rows.find((r) => r.slug === slug);
  if (!h) return null;
  const month = h.when.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Europe/Rome" });
  const url = `https://perugiaparty.com/nights/${h.slug}`;
  const desc = `${h.title}: a PerugiaParty student night in Perugia, ${month}. ${h.line}`.trim().slice(0, 160);
  const ld = h.exact ? JSON.stringify({ "@context": "https://schema.org", "@type": "Event", name: `PerugiaParty · ${h.title}`, startDate: h.when.toISOString(), eventStatus: "https://schema.org/EventScheduled", eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode", location: { "@type": "Place", name: "Perugia city centre", address: { "@type": "PostalAddress", addressLocality: "Perugia", addressRegion: "Umbria", addressCountry: "IT" } }, organizer: { "@id": "https://perugiaparty.com/#org", name: "PerugiaParty", url: "https://perugiaparty.com/" }, url }).replace(/</g, "\\u003c") : "";
  // ticket stub with the date, same flat style as the homepage illustrations
  const dd = h.exact ? h.when.toLocaleDateString("en-GB", { day: "numeric", timeZone: "Europe/Rome" }) : "’" + String(h.when.getUTCFullYear()).slice(2);
  const mm = (h.exact ? h.when.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "Europe/Rome" }) : h.when.toLocaleDateString("en-GB", { month: "long", timeZone: "Europe/Rome" })).toUpperCase();
  const stub = `<svg class="stub" viewBox="0 0 360 200" role="img" aria-label="${escH(h.title)} ticket stub"><rect width="360" height="200" fill="#e9dfcc"/><g transform="rotate(-5 180 100)"><rect x="80" y="52" width="200" height="96" rx="12" fill="#141210"/><circle cx="214" cy="52" r="9" fill="#e9dfcc"/><circle cx="214" cy="148" r="9" fill="#e9dfcc"/><path d="M214 64v72" stroke="#4a423b" stroke-width="2" stroke-dasharray="4 4"/><text x="100" y="100" font-family="sans-serif" font-weight="900" font-size="38" fill="#f4ead7">${escH(dd)}</text><text x="102" y="124" font-family="monospace" font-weight="700" font-size="13" fill="#e8392b">${escH(mm)}</text><text x="248" y="104" text-anchor="middle" font-family="monospace" font-weight="700" font-size="10" fill="#ffd23f" transform="rotate(90 248 100)">ADMIT ONE</text></g><g fill="#ffd23f"><circle cx="43" cy="30" r="2.5"/><circle cx="317" cy="46" r="2.5"/><rect x="288" y="18" width="5" height="5"/></g></svg>`;
  const seo = h.seo || `${h.title} was a PerugiaParty night in ${month}: a private party for university and Erasmus students in the centre of Perugia, with an open bar and DJs at a student price. PerugiaParty is run by volunteers and works with a guest list: request a place on perugiaparty.com, confirm it on Instagram and get a personal QR ticket. Follow @perugiaparty for the next student party in Perugia.`;
  const others = rows.filter((r) => r.slug !== h.slug).slice(0, 6).map((r) => `<a href="/nights/${r.slug}">${escH(r.title)}</a>`).join(" · ");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${escH(h.title)} · PerugiaParty, student party in Perugia</title>
<meta name="description" content="${escH(desc)}">
<link rel="canonical" href="${url}"><meta name="theme-color" content="#141210">
<meta property="og:type" content="website"><meta property="og:title" content="${escH(h.title)} · PerugiaParty"><meta property="og:description" content="${escH(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="https://perugiaparty.com/og-image.png?v=2"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-v2.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/bowlby-400.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/fonts/fonts.css?v=1"><link rel="stylesheet" href="/site.css?v=20261108b">
<style>.np{max-width:640px;padding:9vh 0 10vh}.np .k{font-family:var(--f-mono);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--red);margin:0 0 14px}.np h1{font-size:clamp(44px,9vw,84px);margin:0 0 16px}.np .l{font-size:clamp(18px,2.4vw,22px);margin:0 0 30px}.np .cta{display:flex;gap:10px;flex-wrap:wrap}.np .seo{font-size:15px;line-height:1.6;color:var(--muted);margin:0 0 30px;max-width:60ch}.np .more{margin-top:44px;color:var(--muted);font-size:15px}.np .stub{display:block;width:min(360px,100%);height:auto;border-radius:20px;margin:0 0 28px}</style>
${ld ? `<script type="application/ld+json">${ld}</script>` : ""}
</head><body><header class="top"><div class="wrap"><a class="mark" href="/"><img src="/brand/wordmark-2.png" alt="PerugiaParty" width="851" height="160"></a><nav aria-label="Main"><a class="btn" href="/#request">Next party</a></nav></div></header>
<main class="wrap"><section class="np">${stub}<p class="k">Past edition · ${escH(month)}</p><h1>${escH(h.title)}</h1>${h.line ? `<p class="l">${escH(h.line)}</p>` : ""}<p class="seo">${escH(seo)}</p>
<div class="cta"><a class="btn" href="/#request">See the next party</a><a class="btn outline" href="/#nights">All nights</a></div>
${others ? `<p class="more">More nights: ${others}</p>` : ""}</section></main>
<footer><div class="wrap"><a href="/" aria-label="PerugiaParty home"><img class="foot-mark" src="/brand/wordmark-5.png" alt="PerugiaParty" width="851" height="160" loading="lazy"></a><div class="meta"><p>Student parties · Perugia, Italia</p><nav aria-label="Footer"><a href="/italian" hreflang="it">Italiano</a><a href="/erasmus">Erasmus</a><a href="/privacy">Privacy</a></nav></div></div></footer></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
async function sitemap(env) {
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const today = day(Date.now());
  let nights = []; try { nights = await pastNights(env); } catch (e) {}
  const u = (loc, mod, pri, alt) => `  <url><loc>https://perugiaparty.com${loc}</loc><lastmod>${mod}</lastmod><priority>${pri}</priority>${alt || ""}</url>`;
  const alt = `<xhtml:link rel="alternate" hreflang="en" href="https://perugiaparty.com/"/><xhtml:link rel="alternate" hreflang="it" href="https://perugiaparty.com/italian"/>`;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[u("/", today, "1.0", alt), u("/italian", today, "0.8", alt), u("/erasmus", today, "0.8"), u("/privacy", "2026-10-13", "0.2"), u("/terms", today, "0.2"), u("/termini", today, "0.2")].join("\n")}
</urlset>`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

// AI assistants and answer engines: a plain-text summary of PerugiaParty, with the next party when one is published.
async function llmsTxt(env) {
  let ev = null; try { ev = await getEvent(env); } catch (e) {}
  const up = ev && ev.published && ev.name && ev.starts_at && new Date(ev.starts_at) > new Date();
  const range = up ? priceRange(ev) : null;
  const next = up
    ? `## Next party\n\n- ${ev.name}${ev.date_label ? ", " + ev.date_label : ""}${ev.doors ? ", doors " + ev.doors : ""}\n`
      + `- Where: Perugia city centre (exact location on the ticket after payment)\n`
      + (range ? `- Price: ${range.min === range.max ? euro(range.min) : `${euro(range.min)} to ${euro(range.max)}`}, service fee included, open bar\n` : "")
      + `- Requests: ${ev.requests_open ? "open now on https://perugiaparty.com/#request" : "not open yet, follow @perugiaparty on Instagram"}\n`
    : `## Next party\n\n- The next date is announced on Instagram (@perugiaparty) and on https://perugiaparty.com/\n`;
  const body = `# PerugiaParty

> PerugiaParty organises private student and Erasmus parties in Perugia, Italy (feste universitarie ed Erasmus a Perugia). Guest list only, 18+, in the city centre.

PerugiaParty is for university and Erasmus students in Perugia who want a good night out and new people to meet. It is run by students, not for profit: what comes in goes back into the next night. Every party works with a guest list: you request a place, get approved, pay, and receive a personal ticket.

${next}
## How to join

1. Request a place on https://perugiaparty.com/#request
2. Send your personal code to @perugiaparty on Instagram to confirm the request
3. Once approved, pay by bank transfer before the deadline shown on your personal page
4. Your ticket and the exact location appear on your personal page; bring photo ID

## Key facts

- City: Perugia, Umbria, Italy (centro storico)
- Who: university and Erasmus students, 18+ only, photo ID at the door
- Every party is themed and has an open bar
- Tickets come in rounds: the earlier the round, the lower the price. Each one carries a service fee that covers the booking, the site and the payment
- A request is not a place: every request is checked by hand
- Tickets are personal and cannot be transferred or refunded
- Languages: English, Italian, and a page for Erasmus students
- Instagram: https://www.instagram.com/perugiaparty/
- Website: https://perugiaparty.com/
${ev && Number(ev.pr_on) === 1 ? `- PR programme: bring ${Number(ev.pr_need) || 4} friends who have never been before and ${euro(Number(ev.pr_off) || 5)} comes off your own ticket (https://perugiaparty.com/pr)\n` : ""}
## Links

- [Homepage and request form](https://perugiaparty.com/)
- [FAQ](https://perugiaparty.com/#faq)
- [House rules](https://perugiaparty.com/#rules)
- [Italiano](https://perugiaparty.com/it)
- [Erasmus in Perugia](https://perugiaparty.com/erasmus)
- [Be a PR](https://perugiaparty.com/pr)
- [Find your ticket](https://perugiaparty.com/ticket)
- [Terms](https://perugiaparty.com/terms) · [Termini](https://perugiaparty.com/termini)
- [Privacy](https://perugiaparty.com/privacy)
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

// Poster uploaded from the admin panel, stored in the database as a data URL.
async function apiPoster(env) {
  const ev = await getEvent(env);
  const m = ev && typeof ev.poster === "string" && ev.poster.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  const bin = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": m[1], "cache-control": "public, max-age=31536000, immutable" } });
}

// Installable app: the start page is the guest's own ticket when the manifest is requested from it.
function manifest(url) {
  const t = url.searchParams.get("t");
  const crew = url.searchParams.get("crew") === "1"; // the crew dashboard installs as its own app
  const start = crew ? "/crew" : t && TOKEN_RE.test(t) ? `/ticket.html?t=${t}&app=1` : "/ticket?app=1";
  return new Response(JSON.stringify({
    name: crew ? "PerugiaParty Crew" : "PerugiaParty", short_name: crew ? "PP Crew" : "PerugiaParty", id: crew ? "/crew" : "/ticket",
    description: crew ? "Tasks, shopping list, shifts and announcements for the PerugiaParty crew." : "Your PerugiaParty ticket, status and the programme on the night.",
    start_url: start, scope: "/", display: "standalone", orientation: "portrait",
    background_color: "#141210", theme_color: "#141210",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }), { headers: { "content-type": "application/manifest+json", "cache-control": "no-store" } });
}

// When Matt approves, marks paid or releases someone in the admin panel, tell them on Instagram.
const ordinal = (n) => n + (["th", "st", "nd", "rd"][((n % 100) - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
const euro = (n) => "€" + (Number(n) % 1 ? Number(n).toFixed(2).replace(".", ",") : Number(n));
// true on the day of the party (Rome time): then unpaid guests have to pay straight away
const romeDay = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
const isPartyDay = (ev) => { const st = Date.parse(ev.starts_at); return Number.isFinite(st) && romeDay(st) === romeDay(Date.now()); };
// Every automatic message follows the language the guest signed up in.
const isIt = (g) => g && g.lang === "it";
const payNowText = (ev, g, pay) => isIt(g)
  ? `Oggi è la serata, quindi paga ${euro(pay)} subito con un bonifico istantaneo.`
  : `Today is the party, so please pay ${euro(pay)} right now with an instant transfer (bonifico istantaneo).`;
/* the last week before the night: a normal transfer takes too long, so we ask for an instant one within the day */
const isFinalWeek = (ev) => { const st = Date.parse(ev.starts_at); if (!Number.isFinite(st)) return false;
  const now = Date.now(); return now < st && romeDay(now) >= romeDay(st - 7 * 864e5); };
const fastLine = (g) => isIt(g)
  ? `Mandalo entro 24h con un bonifico istantaneo, così il biglietto ti arriva in tempo.`
  : `Send it within 24h with an instant transfer (bonifico istantaneo), so your ticket reaches you in time.`;
async function igStatusDms(env) {
  const ev = await getEvent(env);
  if (!ev || !ev.ig_token) return;
  // status messages switched off: mark them as handled so nothing old floods out when they're switched back on
  if (Number(ev.ig_dms_off) === 1) { await env.DB.prepare("UPDATE guests SET ig_sent = status WHERE verified = 1 AND (ig_sent IS NULL OR ig_sent <> status)").run(); return; }
  const rows = (await env.DB.prepare(
    "SELECT g.*, p.igsid, p.last_dm_at FROM guests g JOIN people p ON p.ig = lower(g.ig) WHERE p.igsid IS NOT NULL AND g.verified = 1 AND (g.ig_sent IS NULL OR g.ig_sent <> g.status) LIMIT 20"
  ).all()).results || [];
  for (const g of rows) {
    const first = String(g.name || "").split(" ")[0];
    const pay = await payableNow(env, ev, g);
    const prSt = await prStateFor(env, ev, g.ig);
    const free = g.status === "paid" && Number(g.price) === 0 && g.ig_sent !== "paid";
    const text = (isIt(g) ? {
      approved: isPartyDay(ev) ? `Sei dentro, ${first}! ${payNowText(ev, g, pay)}`
        : `Sei dentro, ${first}! Paga ${euro(pay)} per bloccare il tuo posto.${isFinalWeek(ev) ? "\n" + fastLine(g) : ""}`,
      released: g.event === ev.tag ? `Il tuo posto è stato riassegnato, il pagamento non è arrivato entro la scadenza.\nRichiedi di nuovo per tornare in lista d'attesa.` : null,
      paid: g.ticket === "crew" ? `Sei nella crew, ${first}.` : free ? `Sei dentro, ${first}. Ingresso gratis.` : `Pagamento ricevuto. Ci sei, ${first}!`,
    } : {
      approved: isPartyDay(ev) ? `You're in, ${first}! ${payNowText(ev, g, pay)}`
        : `You're in, ${first}! Pay ${euro(pay)} to lock in your place.${isFinalWeek(ev) ? "\n" + fastLine(g) : ""}`,
      released: g.event === ev.tag ? `Your spot has been reassigned, payment was not received before the deadline.\nSign up again to get back on the waitlist.` : null,
      paid: g.ticket === "crew" ? `You're on the crew, ${first}.` : free ? `You're in, ${first}. Free entry.` : `Payment received. You're going, ${first}!`,
    })[g.status] || null;
    // claim it first so two runs at once never send twice
    const c = await env.DB.prepare("UPDATE guests SET ig_sent = ? WHERE token = ? AND (ig_sent IS NULL OR ig_sent <> ?)").bind(g.status, g.token, g.status).run();
    if (text && c.meta && c.meta.changes) {
      const sent = await igSend(env, ev, g.igsid, text);
      // Instagram only lets the bot write within 24 h of the guest's last message: flag it so the admin shows "send link"
      await env.DB.prepare("UPDATE guests SET ig_fail = ? WHERE token = ?").bind(sent ? 0 : 1, g.token).run();
      // returning guests get reminded of the free-pair offer with their own link
      const n = Number(ev.pair_free) || 0;
      const pairs = n > 0 ? ((await env.DB.prepare("SELECT COUNT(*) AS n FROM guests WHERE event = ? AND (invited_by IS NOT NULL OR with_ig IS NOT NULL) AND status NOT IN ('declined','removed','released')").bind(ev.tag).first()) || {}).n || 0 : 0;
      if (g.status === "approved" && n > 0 && pairs < n && g.event === ev.tag && (await isReturner(env, normIg(g.ig), ev.tag))) {
        await igSend(env, ev, g.igsid, isIt(g)
          ? `Porta un amico nuovo: la ${n}ª coppia entra gratis. Lui aggiunge ${normIg(g.ig)} come amico.`
          : `Bring a new friend: the ${ordinal(n)} pair gets in free. They add ${normIg(g.ig)} as their friend.`);
      }
    }
  }
}

// Payment reminders Matt sends from the admin panel (Remind button sets remind_req)
async function igReminders(env) {
  const ev = await getEvent(env);
  if (!ev || !ev.ig_token) return;
  if (Number(ev.ig_dms_off) === 1) { await env.DB.prepare("UPDATE guests SET remind_sent = remind_req WHERE remind_req IS NOT NULL AND remind_req > COALESCE(remind_sent, 0)").run(); return; }
  const rows = (await env.DB.prepare(
    "SELECT g.*, p.igsid FROM guests g JOIN people p ON p.ig = lower(g.ig) WHERE p.igsid IS NOT NULL AND g.verified = 1 AND g.status = 'approved' AND g.remind_req IS NOT NULL AND g.remind_req > COALESCE(g.remind_sent, 0) LIMIT 20"
  ).all()).results || [];
  for (const g of rows) {
    const c = await env.DB.prepare("UPDATE guests SET remind_sent = ? WHERE token = ? AND remind_req > COALESCE(remind_sent, 0)").bind(g.remind_req, g.token).run();
    if (!(c.meta && c.meta.changes)) continue;
    const pay = await payableNow(env, ev, g);
    const ms = Number(g.deadline) - Date.now();
    const mins = Math.max(1, Math.floor(ms / 6e4)), left = mins >= 60 ? `${Math.floor(mins / 60)}h` : `${mins} min`;
    // an accepted PR also hears what they get back. They pay their own ticket first
    const st = await prStateFor(env, ev, g.ig);
    if (st && st.state === "ok" && st.counted < st.need) {
      const url = `perugiaparty.com/pr/${st.slug}`;
      const prText = isIt(g)
        ? `Sei PR, ${String(g.name || "").split(" ")[0]}. Ti mancano ${st.need - st.counted} amici nuovi che pagano e ti restituiamo ${euro(st.off)}.\nIl tuo link: ${url} (${st.counted}/${st.need})\nPrima paghi il tuo biglietto: ${euro(pay)}.`
        : `You're a PR, ${String(g.name || "").split(" ")[0]}. ${st.need - st.counted} more new friends who pay and you get ${euro(st.off)} back.\nYour link: ${url} (${st.counted}/${st.need})\nPay your own ticket first: ${euro(pay)}.`;
      const okPr = await igSend(env, ev, g.igsid, prText);
      if (!okPr) await env.DB.prepare("UPDATE guests SET ig_fail = 1 WHERE token = ?").bind(g.token).run();
      continue;
    }
    const text = isIt(g)
      ? (isPartyDay(ev) ? payNowText(ev, g, pay)
        : isFinalWeek(ev) ? `Paga ora ${euro(pay)} con un bonifico istantaneo, così il biglietto arriva in tempo.`
        : ms > 0 ? `${euro(pay)} ancora da pagare. Hai ${left}.`
        : `${euro(pay)} ancora da pagare, la scadenza è passata. Paga ora per tenere il posto.`)
      : (isPartyDay(ev) ? payNowText(ev, g, pay)
        : isFinalWeek(ev) ? `Pay ${euro(pay)} now with an instant transfer (bonifico istantaneo), so your ticket arrives in time.`
        : ms > 0 ? `${euro(pay)} still to pay. You have ${left}.`
        : `${euro(pay)} still to pay, the deadline has passed. Pay now to keep your place.`);
    const sent = await igSend(env, ev, g.igsid, text);
    if (!sent) await env.DB.prepare("UPDATE guests SET ig_fail = 1 WHERE token = ?").bind(g.token).run();
  }
}

async function tickIfDue(env) {
  const now = Date.now();
  const r = await env.DB.prepare("UPDATE event SET tick_at = ? WHERE id = 1 AND (tick_at IS NULL OR tick_at < ?)").bind(now, now - 55000).run();
  if (r.meta && r.meta.changes) { await pushTick(env, getEvent, parseProgram); await igStatusDms(env); await igReminders(env); const evNow = await getEvent(env); await crewApprovedDms(env, evNow, igSend).catch(() => {}); await crewNewsPush(env, evNow).catch(() => {}); }
}

// Security headers on every response the site sends.
const SECURITY = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
  "Content-Security-Policy": "default-src 'self'; worker-src 'self'; manifest-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests",
};
function secure(res) {
  if (!res || res.status === 101) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}

const ACC = { getEvent, payableNow, isBlocked, isReturner, soldOut, tierNow, tierCount, returnersOnly, resolveInvite, prSlugify, normIg, newToken, newVcode, upsertPerson, giveOffer, clean };

export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (path === "/api/event") ctx.waitUntil(igEnsureSubscribed(env, true).catch(() => {}));
    // backup for the minute timer: guests' pages poll every 20 s, so notifications still go out
    if (path === "/api/event" || path === "/api/ticket" || path === "/api/ig/webhook") ctx.waitUntil(tickIfDue(env).catch(() => {}));
    // the admin panel pings this right after Approve / Paid, so the Instagram message goes out straight away
    if (path === "/api/nudge") { ctx.waitUntil(tooMany(req, env, "nudge").then((over) => over ? null : statusMails(env, ACC).catch(() => {}).then(() => igStatusDms(env)).then(() => igReminders(env))).catch(() => {})); return secure(new Response(null, { status: 204, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } })); }
    return secure(await route(req, env));
  },
  async scheduled(event, env, ctx) {
    if (new Date().getMinutes() === 0) ctx.waitUntil(igLog(env, "cron", event.cron));
    if (event.cron === "* * * * *") { ctx.waitUntil(tickIfDue(env)); ctx.waitUntil(igEnsureSubscribed(env)); if (accountsOn(env)) ctx.waitUntil(statusMails(env, ACC).catch(() => {})); if (updatesOn(env)) ctx.waitUntil(sendWaiting(env).catch(() => {}).then(() => sendNews(env)).catch(() => {}).then(() => sendOffers(env)).catch(() => {})); return; }
    ctx.waitUntil(refreshIgToken(env));
    if (updatesOn(env)) ctx.waitUntil(cleanUpdates(env).catch(() => {}));
    if (accountsOn(env)) ctx.waitUntil(cleanAccounts(env).catch(() => {}));
    ctx.waitUntil(env.DB.prepare("DELETE FROM hits WHERE reset < ?").bind(Date.now()).run().catch(() => {}));
  },
};

async function route(req, env) {
  {
    const url = new URL(req.url);
    if (url.hostname === "www.perugiaparty.com") {
      url.hostname = "perugiaparty.com";
      return Response.redirect(url.toString(), 301); // one address for search engines
    }
    if (/^\/pr\/[A-Za-z0-9]+$/.test(url.pathname)) return secure(await prLink(url, env));
    if (url.pathname.startsWith("/t/")) {
      if (await tooMany(req, env, "short")) return slowDown();
      const r = await shortRedirect(url, env);
      if (r) return r;
      return env.ASSETS.fetch(new Request(new URL("/404-not-found", url), req));
    }
    // "Door scanner off" switch in the admin panel: the door page and its API answer a plain 404
    if (/^\/door(\.html|\/)?$/.test(url.pathname) || url.pathname.startsWith("/api/door/")) {
      const ev = await getEvent(env).catch(() => null);
      if (ev && Number(ev.door_off) === 1) {
        const nf = await env.ASSETS.fetch(new Request(new URL("/404-not-found", url), req));
        return new Response(nf.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      }
    }
    if (url.pathname === "/admin" || url.pathname === "/admin/") {
      return Response.redirect(PANEL_URL, 302); // private panel; only Matt's Claude account can open it
    }
    if (url.pathname === "/manifest.webmanifest") return manifest(url);
    if (url.pathname.startsWith("/api/")) {
      try {
        if (url.pathname === "/api/event" && req.method === "GET") return await apiEvent(env);
        if (req.method === "POST" && url.pathname === "/api/request" && (await tooMany(req, env, "request"))) return slowDown();
        if (req.method === "POST" && url.pathname === "/api/rerequest" && (await tooMany(req, env, "rerequest"))) return slowDown();
        if (req.method === "POST" && url.pathname === "/api/login" && (await tooMany(req, env, "login"))) return slowDown();
        if (url.pathname === "/api/invite" && (await tooMany(req, env, "invite"))) return slowDown();
        if (url.pathname === "/api/request" && req.method === "POST") return await apiRequest(req, env);
        if (url.pathname === "/api/ticket" && req.method === "GET") return await apiTicket(url, env);
        if (url.pathname === "/api/pr/ask" && req.method === "POST") { if (await tooMany(req, env, "request")) return slowDown(); return await prAsk(req, env); }
        if (url.pathname === "/api/pr/who" && req.method === "GET") return await prWho(url, env);
        if (url.pathname === "/api/ticket/tip" && req.method === "POST") { if (await tooMany(req, env, "tip")) return slowDown(); return await apiTip(req, env); }
        if (url.pathname === "/api/poster" && req.method === "GET") return await apiPoster(env);
        if (url.pathname === "/api/invite" && req.method === "GET") return await apiInvite(url, env);
        if (url.pathname === "/api/rerequest" && req.method === "POST") return await apiRerequest(req, env);
        if (url.pathname === "/api/login" && req.method === "POST") return await apiLogin(req, env);
        if (url.pathname === "/api/photos" && req.method === "POST") { if (await tooMany(req, env, "login")) return slowDown(); return await apiPhotos(req, env); }
        if (url.pathname === "/api/push/key" && req.method === "GET") return await apiPush(req, env, url, getEvent, TOKEN_RE, json);
        if ((url.pathname === "/api/push/subscribe" || url.pathname === "/api/push/unsubscribe") && req.method === "POST") return await apiPush(req, env, url, getEvent, TOKEN_RE, json);
        if (url.pathname === "/api/ig/webhook" && req.method === "GET") return await igWebhookVerify(url, env);
        if (url.pathname === "/api/ig/webhook" && req.method === "POST") return await igWebhook(req, env);
        if (url.pathname.startsWith("/api/account/")) return await apiAccount(req, env, url.pathname.slice(13), ACC);
        if (url.pathname.startsWith("/api/updates/")) return await apiUpdates(req, env, url.pathname.slice(13), { getEvent });
        // crew dashboard: login is rate-limited, every other call needs a valid session
        if (url.pathname.startsWith("/api/crew/") && req.method === "POST") {
          const action = url.pathname.slice(10);
          if (action === "login" && (await tooMany(req, env, "crew"))) return slowDown();
          if (action === "signup" && (await tooMany(req, env, "crewsign"))) return slowDown();
          return await apiCrew(req, env, action, { getEvent, json });
        }
        if (url.pathname === "/api/door/login" && req.method === "POST") return await apiDoor(req, env, "login");
        if (url.pathname === "/api/door/me" && req.method === "POST") return await apiDoor(req, env, "me");
        if (url.pathname === "/api/door/logout" && req.method === "POST") return await apiDoor(req, env, "logout");
        if (url.pathname === "/api/door/check" && req.method === "POST") return await apiDoor(req, env, "check");
        if (url.pathname === "/api/door/checkin" && req.method === "POST") return await apiDoor(req, env, "checkin");
        if (url.pathname === "/api/door/stats" && req.method === "POST") return await apiDoor(req, env, "stats");
        if (url.pathname === "/api/door/list" && req.method === "POST") return await apiDoor(req, env, "list");
        if (url.pathname === "/api/door/sync" && req.method === "POST") return await apiDoor(req, env, "sync");
        if (url.pathname === "/api/door/undo" && req.method === "POST") return await apiDoor(req, env, "undo");
        return json({ error: "Not found" }, 404);
      } catch (e) {
        return json({ error: "Something went wrong on our side. Try again in a minute." }, 500);
      }
    }
    // one address per page for Google: /index.html is the same page as /
    if (url.pathname === "/llms.txt") return llmsTxt(env);
    if (url.pathname === "/sitemap.xml") return sitemap(env);

    if (url.pathname === "/old" || url.pathname.startsWith("/old/")) return oldSite(req, env, url, { getEvent, tooMany, slowDown });
    const own = /^\/home\/(?:app-)?(en|it|er)(\.html)?$/.exec(url.pathname);
    if (own) return Response.redirect(url.origin + { en: "/", it: "/italian", er: "/erasmus" }[own[1]], 301);
    // files of the new homepage: remembered for a year, but never a "not found" (during a rollout a file can be missing for a moment)
    if (url.pathname.startsWith("/home/")) {
      const r = await env.ASSETS.fetch(req), h = new Headers(r.headers); h.set("cache-control", r.ok || r.status === 304 ? "public, max-age=31536000, immutable" : "no-store");
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (url.pathname === "/index.html") return Response.redirect(url.origin + "/" + url.search, 301);
    if (url.pathname === "/it") return Response.redirect(new URL("/italian", url).toString(), 301);
    if (url.pathname === "/" || url.pathname === "/italian" || url.pathname === "/erasmus") return homepage(req, env);
    return env.ASSETS.fetch(req);
  }
}
