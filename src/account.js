// Account by email and password. The email is confirmed once, with one click; after that you log in with the password (Matt, 24 Dec 2026).
// Forgot it: the same email, then a new password. Nobody proves their Instagram any more (Matt, 24 Dec 2026),
// so guests.verified stays 0 here, and an Instagram that someone typed never opens anything: only the email does.
// Off unless ACCOUNTS = "on". Nothing here may log an email address or a key.
import { sendMail, mailReady } from "./mail.js";
import { crewHash, same } from "./crew.js";
import { giveOfferTo, addCustomer } from "./updates.js";
import { qrPicture, qrText } from "./qr.js";
import { T, PIC, DARK, sha, mac, over, human, out, no, normEmail, openEvent, poster, page, img, row, head, line, under, act, btn, big, when, esc, PAD, KEY } from "./updates.js";

const MIN = 60e3, DAY = 864e5, STAY = 180 * DAY, LINK = 30 * MIN;
export const accountsOn = (env) => env.ACCOUNTS === "on";
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
const cookie = (v, s) => ({ "set-cookie": `pp_in=${v}; Path=/; Max-Age=${s}; HttpOnly; Secure; SameSite=Lax` });
const withCookie = (r, v, s) => { r.headers.set("set-cookie", cookie(v, s)["set-cookie"]); return r; };
const site = (env) => env.SITE || "https://perugiaparty.com";
const ACTIVE = "('requested','waitlist','approved','paid','in')";

/* ---- the emails ---- */
const W = {
  en: { link: "Confirm your email", login: "Log in to PerugiaParty", enter: "Log in", newpw: "Choose a new password", forgot: "Forgot your password?", in: "You’re in", inl: (a, d) => `Pay ${a}${d ? ` before ${d}` : ""} to keep your place.`, pay: "Pay", free: "Your place is confirmed.", go: "You’re going", gol: "Show your ticket at the door, with your photo ID.", tick: "Open my ticket", code: "Your code",
    hi: "Hi", see: (e) => `see you at ${e}.`, glad: "good to have you with us.", back: "good to see you again.", backl: "Tap the button and you’re back in.", new: "Good to have you here.", newl: "One tap and your email is confirmed.", lost: "Forgot your password? It happens.", lostl: "Tap the button and choose a new one. The link works for 30 minutes." },
  it: { link: "Conferma la tua email", login: "Accedi a PerugiaParty", enter: "Accedi", newpw: "Scegli una nuova password", forgot: "Password dimenticata?", in: "Sei dentro", inl: (a, d) => `Paga ${a}${d ? ` entro il ${d}` : ""} per tenere il posto.`, pay: "Paga", free: "Il tuo posto è confermato.", go: "Ci sei", gol: "Mostra il biglietto all’ingresso, con un documento.", tick: "Apri il mio biglietto", code: "Il tuo codice",
    hi: "Ciao", see: (e) => `ci vediamo a ${e}.`, glad: "che bello averti con noi.", back: "che bello rivederti.", backl: "Tocca il pulsante e sei di nuovo dentro.", new: "Che bello averti qui.", newl: "Un tocco e la tua email è confermata.", lost: "Password dimenticata? Capita.", lostl: "Tocca il pulsante e scegline una nuova. Il link vale 30 minuti." },
};
export const money = (n) => (Number(n) % 1 ? Number(n).toFixed(2).replace(".", ",") : Number(n)) + "€";
// "Hi Anna, ..." with the first name of this guest. No name known: only the sentence itself, with a capital
const hello = (w, name, t) => { const n = String(name || "").trim().split(/\s+/)[0].slice(0, 30); return n ? `${w.hi} ${n}, ${t}` : t[0].toUpperCase() + t.slice(1); };
function build(lang, { subject, word, link, button, pic, lines, art, foot = "", only = "", own = [] }) {
  const l = lang === "it" ? "it" : "en", m = T[l], t = big(word);
  return { subject, text: `${[subject, ...lines].join("\n\n")}\n\n${button}: ${link}\n\nPerugiaParty\n`,
    html: page(m, { title: esc(subject), pre: esc(lines[0] || subject), css: art ? "" : t.css, foot, stop: "", rows: [img("hero", `${esc(word)}. ${esc(button)}`, link), row((art ? "" : t.html) + (only || (lines[0] ? head(esc(lines[0])) : "") + lines.slice(1).map((x) => under(line(esc(x)))).join("")) + act(btn(link, esc(button))), DARK, PAD), img("night", m.p, new URL(link).origin + "/")] }),
    pictures: [{ id: "hero", data: art || PIC.hero }, { id: "go", data: PIC[`btn_${pic}_${l}`] }, { id: "night", data: PIC["grid_" + l] }, ...own] };
}
export const linkMail = (s, key, lang, kind = "in", name = "") => { const w = W[lang] || W.en, t = kind === "pw" ? w.newpw : w.link; const h = kind === "pw" ? w.forgot : name ? w.login : t; /* a known name: they are logging in again */ return build(lang, { subject: h, word: h, link: `${s}/#${kind}.${key}`, button: kind !== "pw" && name ? w.enter : t, pic: kind === "pw" ? "newpw" : name ? "login" : "confirm", lines: kind === "pw" ? [name ? hello(w, name, w.lost[0].toLowerCase() + w.lost.slice(1)) : w.lost, w.lostl] : name ? [hello(w, name, w.back), w.backl] : [w.new, w.newl], art: PIC.hero, foot: (T[lang] || T.en).f }); };
export const inMail = (s, g, lang, e, pay, by) => { const w = W[lang] || W.en; return build(lang, { subject: `${w.in} · ${e.name}`, word: w.in, link: `${s}/#t.${g.token}`, button: pay > 0 ? w.pay : w.tick, pic: pay > 0 ? "pay" : "ticket", lines: [hello(w, g.name, w.glad), pay > 0 ? w.inl(money(pay), by) : w.free, `${e.name}, ${when(T[lang] || T.en, e)}`] }); };
// Matt wants only a line with the guest's name, the QR code and the button under it (29 Dec 2026). The facts stay in the plain text version. No QR picture for some reason: then the code in letters, never no ticket
export const ticketMail = async (s, g, lang, e, place) => {
  const w = W[lang] || W.en, m = T[lang] || T.en, code = esc(g.code), hi = hello(w, g.name, w.see(e.name)), qr = await qrPicture(qrText(g.code)).catch((x) => { console.error("qr:", x.message); return ""; });
  return build(lang, { subject: `${w.go} · ${e.name}`, word: w.go, link: `${s}/#t.${g.token}`, button: w.tick, pic: "ticket", lines: [hi, `${e.name}, ${when(m, e)}`, ...(place ? [place] : []), `${w.code}: ${g.code}`, w.gol], own: qr ? [{ id: "qr", data: qr, own: true }] : [],
    only: head(esc(hi)) + `<div style="height:20px;line-height:20px;font-size:20px">&nbsp;</div>` + (qr ? `<img src="cid:qr" width="300" alt="${esc(w.code)}: ${code}" style="display:block;width:100%;max-width:300px;height:auto;margin:0 auto;border:0;background:#ffffff;color:#141210;font:bold 20px/60px Arial,Helvetica,sans-serif;text-align:center">` : head(`${esc(w.code)}: ${code}`)) });
};

/* "You're in" and the ticket, to everyone who signed up with their email. Each one is claimed first, so nobody gets it twice */
export async function statusMails(env, { getEvent, payableNow }) {
  if (!accountsOn(env) || !mailReady(env)) return 0;
  const ev = await getEvent(env); if (!ev || !ev.tag) return 0;
  const at = /^(\d{4})-(\d\d)-(\d\d)/.exec(ev.starts_at || ""), e = { name: String(ev.name || ""), date: at ? `${at[3]}/${at[2]}/${at[1]}` : String(ev.date_label || ""), doors: String(ev.doors || "") };
  const { results } = await env.DB.prepare("SELECT * FROM guests WHERE event = ? AND email IS NOT NULL AND email_verified_at IS NOT NULL AND ((status = 'approved' AND approved_mailed_at IS NULL) OR (status = 'paid' AND ticket_mailed_at IS NULL)) ORDER BY created_at LIMIT 20").bind(ev.tag).all();
  let sent = 0;
  for (const g of results) {
    const col = g.status === "paid" ? "ticket_mailed_at" : "approved_mailed_at", lang = g.lang === "it" ? "it" : "en";
    const got = await env.DB.prepare(`UPDATE guests SET ${col} = ?1 WHERE token = ?2 AND ${col} IS NULL AND status = ?3`).bind(Date.now(), g.token, g.status).run();
    if (!got.meta.changes) continue;
    const by = Number(g.deadline) ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(Number(g.deadline))).replace(", ", lang === "it" ? " alle " : " at ") : "";
    try { await sendMail(env, g.email, g.status === "paid" ? await ticketMail(site(env), g, lang, e, ev.location) : inMail(site(env), g, lang, e, await payableNow(env, ev, g), by)); sent++; } catch (x) {
      console.error("status mail failed:", /^(google token|gmail send) \d+$/.test(x.message) ? x.message : "network");
      if (x.message === "gmail send 400") continue;
      await env.DB.prepare(`UPDATE guests SET ${col} = NULL WHERE token = ?`).bind(g.token).run(); break;
    }
    if (g.status === "paid" && g.ticket !== "crew") await addCustomer(env, g.email, lang).catch((x) => console.error("list:", x.message)); // outside the try: a mistake here can never send the ticket again
  }
  return sent;
}
export const cleanAccounts = (env) => env.DB.batch([env.DB.prepare("DELETE FROM login_links WHERE expires_at < ?").bind(Date.now()), env.DB.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").bind(Date.now())]);

/* ---- who is this ---- */
async function session(req, env) {
  const k = (/(?:^|;\s*)pp_in=([0-9a-f]{64})(?:;|$)/.exec(req.headers.get("cookie") || "") || [])[1];
  if (!k) return null;
  const hash = await sha(k), s = await env.DB.prepare("SELECT email, code_at FROM auth_sessions WHERE token_hash = ? AND expires_at > ?").bind(hash, Date.now()).first();
  return s ? { email: s.email, hash, code_at: s.code_at, account: await env.DB.prepare("SELECT id, name, ig, phone FROM accounts WHERE email = ?").bind(s.email).first() } : null;
}
async function me(env, s, ev) {
  if (!s) return { in: false };
  const mine = await env.DB.prepare(`SELECT g.token, g.event, g.status, g.code, g.in_at, COALESCE(h.name, CASE WHEN e.tag = g.event THEN e.name END, g.event) AS name, COALESCE(h.starts_at, CASE WHEN e.tag = g.event THEN e.starts_at END) AS starts_at
    FROM guests g LEFT JOIN history h ON h.tag = g.event LEFT JOIN event e ON e.id = 1 WHERE g.email = ? AND g.email_verified_at IS NOT NULL ORDER BY g.created_at DESC LIMIT 40`).bind(s.email).all().then((r) => r.results);
  const now = mine.filter((g) => ev && g.event === ev.tag), cur = now.find((g) => ACTIVE.includes(`'${g.status}'`)) || now[0], a = s.account;
  const p = a && (await env.DB.prepare("SELECT (SELECT jpeg FROM account_photos WHERE account_id = a.id) jpeg, a.pw_hash <> '' pw FROM accounts a WHERE a.id = ?").bind(a.id).first());
  // past events without you. Was there a guest with your Instagram but another or no email? Then we say nothing: only the owner of that email may see it
  const missed = a ? (await env.DB.prepare("SELECT h.name, h.starts_at FROM history h WHERE h.tag IS NOT NULL AND h.starts_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM guests g WHERE g.event = h.tag AND ((g.email = ?1 AND g.email_verified_at IS NOT NULL) OR (?2 <> '' AND lower(g.ig) = ?2 AND g.status IN ('paid','in')))) ORDER BY h.starts_at DESC LIMIT 40").bind(s.email, String(a.ig).toLowerCase()).all()).results.map((h) => ({ ...h, status: "missed", code: null, in_at: null })) : [];
  return { in: true, email: s.email, account: a ? { name: a.name, ig: a.ig, phone: a.phone || "", pw: !!(p && p.pw) } : null, photo: p ? p.jpeg : null, token: cur ? cur.token : null,
    events: mine.filter((g) => !ev || g.event !== ev.tag).map(({ name, starts_at, status, code, in_at }) => ({ name, starts_at, status, code, in_at })).concat(missed).sort((x, y) => (Date.parse(y.starts_at) || 0) - (Date.parse(x.starts_at) || 0)) };
}

/* ---- routes ---- */
export async function apiAccount(req, env, action, H) {
  if (!accountsOn(env)) return no("not_found", 404);
  if (String(env.AUTH_SECRET || "").length < 32) return no("unavailable", 503);
  const url = new URL(req.url);
  if (action === "me" && req.method === "GET") return out(await me(env, await session(req, env), await H.getEvent(env)));
  if (req.method !== "POST") return no("not_found", 404);
  const origin = req.headers.get("origin");
  if (origin ? origin !== url.origin : req.headers.get("sec-fetch-site") !== "same-origin") return no("forbidden", 403);
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return no("bad_request", 415);
  let b; try { const t = await req.text(); if (t.length > 2e5) return no("bad_request", 413); b = JSON.parse(t); } catch { return no("bad_request"); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return no("bad_request");
  if (action === "start") return start(req, env, b, H);
  if (action === "confirm") return confirm(req, env, b, H);
  if (action === "login") return login(req, env, b, H);
  const s = await session(req, env);
  if (action === "logout") {
    if (s) await (b.all ? env.DB.prepare("DELETE FROM auth_sessions WHERE email = ?").bind(s.email) : env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(s.hash)).run();
    return withCookie(out({ ok: true }), "", 0);
  }
  if (!s) return no("login", 401);
  if (action === "photos") return out(await H.photosOf(env, s.email));
  if (action === "request") return request(env, b, s, H);
  if (action === "password") return password(env, b, s);
  if (action === "photo") {
    if (!s.account) return no("login", 401);
    if (b.jpeg === null) await env.DB.prepare("DELETE FROM account_photos WHERE account_id = ?").bind(s.account.id).run();
    else if (typeof b.jpeg === "string" && b.jpeg.length >= 100 && b.jpeg.length <= 140000 && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(b.jpeg)) await env.DB.prepare("INSERT INTO account_photos (account_id, jpeg, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(account_id) DO UPDATE SET jpeg = ?2, updated_at = ?3").bind(s.account.id, b.jpeg, Date.now()).run();
    else return no("photo");
    return out({ ok: true });
  }
  return no("not_found", 404);
}
async function start(req, env, b, H) {
  const email = normEmail(b.email), lang = b.lang === "it" ? "it" : "en";
  if (!email) return no("email");
  if (!mailReady(env)) return no("unavailable", 503);
  if (env.TEST_MODE === "on" && env.MAIL_ONLY_TO !== "*" && !String(env.MAIL_ONLY_TO || "").toLowerCase().split(/[\s,]+/).includes(email)) return no("test_only", 403);
  const ip = (await mac(env, "ip|" + (req.headers.get("CF-Connecting-IP") || "local"))).slice(0, 24), who = (await mac(env, "email|" + email)).slice(0, 24);
  if ((await over(env, "in:" + ip, 20, 10 * MIN)) || (await over(env, "inday:" + ip, 200, DAY))) return no("slow", 429); // many students share one wifi address
  if (!(await human(env, await H.getEvent(env), b.turnstile, req))) return no("human");
  // this email has a password: ask for that, no new email (Matt, 24 Dec 2026). It does tell that the email has an account, so it comes after the limits and the spam check
  if (b.forgot !== true && (await env.DB.prepare("SELECT 1 FROM accounts WHERE email = ? AND pw_hash <> ''").bind(email).first())) return out({ ok: true, password: true });
  if ((await over(env, "incool:" + who, 1, 20e3)) && (await env.DB.prepare("SELECT 1 FROM login_links WHERE email = ? AND expires_at > ?").bind(email, Date.now()).first())) return out({ ok: true }); // a double tap: that email is already on its way
  if (await over(env, "inmail:" + who, 8, 60 * MIN)) return no("slow", 429);
  if (await over(env, "mails:" + new Date().toISOString().slice(0, 10), 300, 2 * DAY)) return no("full", 503);
  const key = random(), hash = await sha(key);
  await env.DB.prepare("INSERT INTO login_links (key_hash, email, expires_at) VALUES (?, ?, ?)").bind(hash, email, Date.now() + LINK).run();
  const known = await env.DB.prepare("SELECT name FROM accounts WHERE email = ?").bind(email).first(); // only the name in the account of this very email, never one that somebody typed
  try { await sendMail(env, email, linkMail(site(env), key, lang, b.forgot === true ? "pw" : "in", known?.name)); } catch (e) {
    console.error("mail failed:", /^(google token|gmail send) \d+$/.test(e.message) ? e.message : "network");
    await env.DB.batch([env.DB.prepare("DELETE FROM login_links WHERE key_hash = ?").bind(hash), env.DB.prepare("DELETE FROM hits WHERE k = ?").bind("a:incool:" + who)]);
    return no("mail", 502);
  }
  return out({ ok: true });
}
async function confirm(req, env, b, H) {
  if (typeof b.k !== "string" || !KEY.test(b.k)) return no("link");
  const l = await env.DB.prepare("DELETE FROM login_links WHERE key_hash = ? RETURNING email, expires_at").bind(await sha(b.k)).first(); // works once
  if (!l || l.expires_at < Date.now()) return no("link", 404);
  const k = random(), now = Date.now(), hash = await sha(k);
  await env.DB.prepare("INSERT INTO auth_sessions (token_hash, email, account_id, created_at, expires_at, code_at) SELECT ?1, ?2, (SELECT id FROM accounts WHERE email = ?2), ?3, ?4, ?3").bind(hash, l.email, now, now + STAY).run();
  const s = { email: l.email, hash, account: await env.DB.prepare("SELECT id, name, ig, phone FROM accounts WHERE email = ?").bind(l.email).first() };
  return withCookie(out(await me(env, s, await H.getEvent(env))), k, STAY / 1000);
}
/* ---- password: never stored or logged as typed, only as a salted PBKDF2 hash ---- */
const PW = { en: ["Choose a password of at least 8 characters.", "This password is too easy to guess. Choose another one."], it: ["Scegli una password di almeno 8 caratteri.", "Questa password è troppo facile da indovinare. Scegline un’altra."] };
const EASY = /^(.)\1+$|^(0?123456789?0?|87654321|password|passw0rd|qwerty|qwertyui|azerty|abcdefgh|abc123|iloveyou|perugia|perugiaparty|forzaperugia|sinterklaas|benvenuto|welcome|letmein|juventus|football)[\d!.?]*$/i;
const plain = (v) => (typeof v === "string" ? v.normalize("NFKC") : "");
function weak(v, lang, own = []) {
  const p = plain(v), w = PW[lang === "it" ? "it" : "en"];
  if (p.length < 8 || p.length > 200) return w[0];
  const low = p.toLowerCase(); return EASY.test(p) || own.some((x) => x && (low === x || low === x.replace(/\s+/g, "") || low === x.split("@")[0])) ? w[1] : "";
}
// slow hash with an own salt per account, then a second lock with AUTH_SECRET. That secret is not in the database, so a stolen database alone is not enough to guess passwords
const lock = async (env, p, salt) => mac(env, "pw|" + (await crewHash(p, salt)));
async function hashed(env, p) { const salt = random().slice(0, 32); return [salt, await lock(env, plain(p), salt)]; }
async function login(req, env, b, H) {
  const email = normEmail(b.email), p = plain(b.password); if (!email) return no("email");
  if (!p || p.length > 200) return no("wrong", 401);
  const ip = (await mac(env, "ip|" + (req.headers.get("CF-Connecting-IP") || "local"))).slice(0, 24), who = (await mac(env, "email|" + email)).slice(0, 24);
  // counted before looking, so many tries at the same moment do not help. If counting fails, nobody gets in
  if ((await over(env, "pwip:" + ip, 60, 10 * MIN)) || (await over(env, "pw:" + who + ip.slice(0, 12), 8, 15 * MIN)) || (await over(env, "pwall:" + who, 40, 60 * MIN))) return no("slow", 429);
  const a = await env.DB.prepare("SELECT id, name, ig, phone, pw_salt, pw_hash FROM accounts WHERE email = ?").bind(email).first(), has = !!(a && a.pw_hash);
  const h = await lock(env, p, has ? a.pw_salt : "0".repeat(32)); // just as much work for an email we do not know
  if (!has || !same(h, a.pw_hash)) return no("wrong", 401);
  const k = random(), now = Date.now(), hash = await sha(k);
  await env.DB.prepare("INSERT INTO auth_sessions (token_hash, email, account_id, created_at, expires_at, code_at) VALUES (?1, ?2, ?3, ?4, ?5, NULL)").bind(hash, email, a.id, now, now + STAY).run();
  return withCookie(out(await me(env, { email, hash, account: { id: a.id, name: a.name, ig: a.ig, phone: a.phone } }, await H.getEvent(env))), k, STAY / 1000);
}
async function password(env, b, s) { // the first one: whoever is logged in. A new one: only right after the click in the email, once. Every other device is logged out
  const first = !!s.account && !(await env.DB.prepare("SELECT pw_hash FROM accounts WHERE id = ?").bind(s.account.id).first()).pw_hash;
  if (!s.account || (!first && !(Number(s.code_at) > Date.now() - LINK))) return no("login", 401);
  const bad = weak(b.password, b.lang, [s.email, s.account.name.toLowerCase(), s.account.ig.replace(/^@/, "")]); if (bad) return out({ error: bad }, 409);
  const [salt, hash] = await hashed(env, b.password);
  if (first) { // two at the same moment: only one can be the first
    const f = await env.DB.prepare("UPDATE accounts SET pw_salt = ?1, pw_hash = ?2, pw_changed_at = ?3 WHERE id = ?4 AND pw_hash = ''").bind(salt, hash, Date.now(), s.account.id).run(); if (!f.meta.changes) return no("login", 401);
    await env.DB.prepare("DELETE FROM auth_sessions WHERE email = ? AND token_hash <> ?").bind(s.email, s.hash).run(); return out({ ok: true });
  }
  const r = await env.DB.prepare("UPDATE auth_sessions SET code_at = NULL WHERE token_hash = ? AND code_at IS NOT NULL").bind(s.hash).run(); if (!r.meta.changes) return no("login", 401);
  await env.DB.batch([env.DB.prepare("UPDATE accounts SET pw_salt = ?1, pw_hash = ?2, pw_changed_at = ?3 WHERE id = ?4").bind(salt, hash, Date.now(), s.account.id), env.DB.prepare("DELETE FROM auth_sessions WHERE email = ? AND token_hash <> ?").bind(s.email, s.hash), env.DB.prepare("DELETE FROM login_links WHERE email = ?").bind(s.email)]);
  return out({ ok: true });
}
/* Their Instagram photo as profile photo. Instagram only gives it for people who once sent us a message, and only through its official
   door. Asked once, when the account is made: whoever removes it later never gets it back by itself. Anything goes wrong = just their letter */
async function igPhoto(env, ev, email, ig) {
  if (!ev || !ev.ig_token) return;
  const p = await env.DB.prepare("SELECT igsid FROM people WHERE ig = ? AND igsid IS NOT NULL").bind(ig).first(); if (!p) return;
  const wait = () => AbortSignal.timeout(3000), api = env.IG_API || "https://graph.instagram.com/v23.0";
  const d = await (await fetch(`${api}/${encodeURIComponent(p.igsid)}?fields=username,profile_pic`, { headers: { authorization: `Bearer ${ev.ig_token}` }, signal: wait() })).json();
  if (!d.profile_pic || "@" + String(d.username || "").toLowerCase() !== ig) return; // they changed their name: that photo may be someone else's now
  const u = new URL(d.profile_pic); if (u.protocol !== "https:" || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname)) return;
  const f = await fetch(u, { signal: wait(), redirect: "manual" }); if (!f.ok || Number(f.headers.get("content-length")) > 104000) return;
  const x = new Uint8Array(await f.arrayBuffer()); if (x.length < 100 || x.length > 104000 || x[0] !== 255 || x[1] !== 216 || x[2] !== 255) return; // only a small real JPEG
  let bin = ""; for (let i = 0; i < x.length; i += 8192) bin += String.fromCharCode(...x.subarray(i, i + 8192));
  await env.DB.prepare("INSERT OR IGNORE INTO account_photos (account_id, jpeg, updated_at) SELECT id, ?1, ?2 FROM accounts WHERE email = ?3 AND ig = ?4").bind(btoa(bin), Date.now(), email, ig).run();
}
async function request(env, b, s, H) {
  const lang = b.lang === "it" ? "it" : "en", say = (en, it) => out({ error: lang === "it" ? it : en }, 409), ev = await H.getEvent(env);
  if (!ev || !ev.published || !ev.requests_open || !ev.tag) return say("Sign-ups are closed right now.", "Le iscrizioni sono chiuse adesso.");
  const a = s.account, name = a ? a.name : H.clean(b.name, 80), raw = a ? a.ig : H.clean(b.ig, 40), phone = a ? a.phone || "" : H.clean(b.phone, 30), handle = raw.replace(/^(https?:\/\/)?(www\.|m\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@+/, "").toLowerCase();
  if (name.length < 2) return say("Add your full name.", "Aggiungi nome e cognome.");
  // Instagram is a choice (Matt, 25 Dec 2026). Filled in = it has to be right
  if (handle && (!/^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}$/.test(handle) || /\.$/.test(handle) || !/[a-z0-9]/.test(handle))) return say("Check your Instagram, like @yourname. Or leave it empty.", "Controlla il tuo Instagram, tipo @iltuonome. Oppure lascialo vuoto.");
  if (b.rules !== true) return say("Please tick the box.", "Spunta la casella.");
  // a password is a choice, after the ticket. Without one the email link opens the account
  const noPw = !a && b.password && weak(b.password, lang, [s.email, name.toLowerCase(), handle]); if (noPw) return out({ error: noPw }, 409);
  if (await over(env, "ask:" + (await mac(env, "email|" + s.email)).slice(0, 24), 12, 60 * MIN)) return no("slow", 429);
  const ig = handle ? "@" + handle : "";
  // someone we blocked does not get in by leaving the Instagram empty
  if ((await H.isBlocked(env, ig)) || (await env.DB.prepare("SELECT 1 FROM guests g JOIN people p ON p.ig = lower(g.ig) WHERE g.email = ? AND g.email_verified_at IS NOT NULL AND p.blocked = 1 LIMIT 1").bind(s.email).first())) return say("We can’t accept a request from this Instagram. DM us if you think this is a mistake.", "Non possiamo accettare una richiesta da questo Instagram. Scrivici se pensi sia un errore.");
  const mine = await env.DB.prepare(`SELECT token FROM guests WHERE event = ? AND email = ? AND status IN ${ACTIVE} LIMIT 1`).bind(ev.tag, s.email).first();
  if (mine) return out({ ok: true, token: mine.token });
  const taken = ["This Instagram already signed up with another email. Log in with that email, or DM us.", "Questo Instagram è già iscritto con un’altra email. Entra con quella, o scrivici."];
  if (!a && ig && (await env.DB.prepare("SELECT 1 FROM accounts WHERE ig = ? AND email <> ?").bind(ig, s.email).first())) return say(...taken);
  const returning = (await H.isReturner(env, ig, ev.tag)) || !!(await env.DB.prepare("SELECT 1 FROM guests WHERE email = ? AND email_verified_at IS NOT NULL AND event <> ? AND status = 'in' LIMIT 1").bind(s.email, ev.tag).first());
  let by = null;
  if (b.invite) { const i = await H.resolveInvite(env, ev, String(b.invite)); if (i && i.left > 0 && i.ig !== ig) by = i.ig; }
  if (!by && b.pr) { const p = await env.DB.prepare("SELECT ig FROM pr WHERE event = ? AND slug = ? AND status = 'ok'").bind(ev.tag, H.prSlugify(b.pr)).first(); if (p && H.normIg(p.ig) !== ig) by = H.normIg(p.ig); }
  if (H.returnersOnly(ev) && !returning && !by) return say("For now only guests who came before can sign up. It opens for everyone soon.", "Per ora può iscriversi solo chi è già venuto. Apre per tutti a breve.");
  const token = H.newToken(), now = Date.now(), intro = H.clean(b.intro, 500); let r;
  // everyone is accepted at once and goes straight to paying (Matt, 24 Dec 2026). Full = waitlist. No price or bank details yet = we look at it ourselves
  for (let i = 0; i < 5; i++) {
    const full = await H.soldOut(env, ev), tier = await H.tierNow(env, ev), price = Number(ev["price_" + tier]), auto = !full && env.AUTO_ACCEPT !== "off" && price > 0 && !!ev.iban;
    const status = full ? "waitlist" : auto ? "approved" : "requested", hours = Number(ev["hours_" + tier]) || 72, start = Date.parse(ev.starts_at || ""), until = Math.min(now + hours * 36e5, start > now ? start : Infinity);
    // in one step, so two taps or two people with the same Instagram can never both get in, and the last place is never given twice
    try {
      r = await env.DB.prepare(`INSERT INTO guests (token, event, name, ig, phone, note, status, created_at, invited_by, is_returning, vcode, verified, lang, email, email_verified_at, code, ticket, price, approved_at, deadline)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?13, ?8, ?14, ?15, ?16, ?17, ?18 WHERE NOT EXISTS (SELECT 1 FROM guests WHERE event = ?2 AND ((?4 <> '' AND lower(ig) = ?4) OR email = ?13) AND status IN ${ACTIVE})
        AND (?7 <> 'approved' OR ((?19 <= 0 OR (SELECT COUNT(*) FROM guests WHERE event = ?2 AND status IN ('approved','paid','in') AND COALESCE(ticket,'') <> 'crew') < ?19)
          AND (?20 < 0 OR (SELECT COUNT(*) FROM guests WHERE event = ?2 AND status IN ('approved','paid','in') AND ticket = ?15) <= ?20)))`)
        .bind(token, ev.tag, name, ig, phone, intro, status, now, by, returning ? 1 : 0, H.newVcode(ev.tag), lang, s.email, ...(auto ? [`PP-${ev.tag}-${H.newVcode("").slice(-4)}`, tier, price, now, until] : [null, null, null, null, null]),
          Number(ev.capacity) > 0 ? Math.max(0.5, Number(ev.capacity) - Math.max(0, Number(ev.offline_going) || 0)) : 0, auto ? await H.tierCount(env, ev, tier) : -1).run();
    } catch (e) { if (/UNIQUE/.test(e.message) && i < 4) continue; throw e; } // that door code exists already: another one
    if (r.meta.changes || !auto || (await env.DB.prepare(`SELECT 1 FROM guests WHERE event = ?1 AND ((?2 <> '' AND lower(ig) = ?2) OR email = ?3) AND status IN ${ACTIVE}`).bind(ev.tag, ig, s.email).first())) break; // someone was just before you: look again at the price and the places
  }
  if (!r.meta.changes) { const again = await env.DB.prepare(`SELECT token FROM guests WHERE event = ? AND email = ? AND status IN ${ACTIVE} LIMIT 1`).bind(ev.tag, s.email).first(); return again ? out({ ok: true, token: again.token }) : ig ? say(...taken) : say("That didn’t work. Try again.", "Non ha funzionato. Riprova."); }
  await H.upsertPerson(env, ig, name, phone);
  await giveOfferTo(env, { ig, email: s.email, phone, name }, ev.tag, token).catch((e) => console.error("offer:", e.message)); // 5 euro off for who signed up before
  if (b.guest === true && !a) { // no account: this browser is logged out again, their email still opens the ticket
    await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(s.hash).run();
    return withCookie(out({ ok: true, token, guest: true }), "", 0);
  }
  const pw = a ? null : b.password ? await hashed(env, b.password) : ["", ""]; // empty = no password yet, nobody can log in with one
  if (!a) await env.DB.prepare("INSERT OR IGNORE INTO accounts (id, email, name, ig, phone, lang, pw_salt, pw_hash, created_at, pw_changed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?8, ?9, ?7, ?7)").bind(crypto.randomUUID(), s.email, name, ig, phone, lang, now, ...pw).run();
  if (!a && ig) await igPhoto(env, ev, s.email, ig).catch(() => {});
  return out({ ok: true, token });
}
