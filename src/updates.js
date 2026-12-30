// "Get notified": people leave their email, confirm it with one tap, and can stop with one tap.
// Off unless UPDATES_MAIL = "on". Fails closed: no secret, no Gmail or no human check means nothing is saved or sent.
// Nothing here may log an email address or a key.
import { sendMail, mailReady } from "./mail.js";
import PIC from "./mail-pictures.js";

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const PER_DAY = 200; // of the 300 a day the Gmail part allows: the rest stays free for login codes
export const updatesOn = (env) => env.UPDATES_MAIL === "on";

const te = new TextEncoder(), hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", te.encode(s)));
async function mac(env, s) {
  const k = await crypto.subtle.importKey("raw", te.encode(env.AUTH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, te.encode(s)));
}
const out = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const no = (error, status = 400) => out({ error }, status);
export function normEmail(v) {
  const e = (typeof v === "string" && v.length <= 300 ? v : "").trim().toLowerCase();
  return e.length <= 254 && /^[a-z0-9_%+'-]+(?:\.[a-z0-9_%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(e) && e.indexOf("@") <= 64 ? e : "";
}
/* counted in one atomic statement, same table and keys as the login; an error here stops the request */
async function over(env, key, max, ms) {
  const now = Date.now();
  const r = await env.DB.prepare("INSERT INTO hits (k, n, reset) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN hits.reset <= ?3 THEN 1 ELSE hits.n + 1 END, reset = CASE WHEN hits.reset <= ?3 THEN ?2 ELSE hits.reset END RETURNING n").bind("a:" + key, now + ms, now).first();
  return r.n > max;
}
async function human(env, ev, token, req) {
  if (!ev || !ev.turnstile_site_key || !ev.turnstile_secret) return env.TEST_MODE === "on"; // the live site never skips this
  if (typeof token !== "string" || !token || token.length > 4096) return false;
  try {
    const f = new FormData(); f.append("secret", ev.turnstile_secret); f.append("response", token);
    const ip = req.headers.get("CF-Connecting-IP"); if (ip) f.append("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: f, signal: AbortSignal.timeout(8000) });
    return (await r.json()).success === true;
  } catch { return false; }
}

/* ---- the emails ---- */
const T = {
  en: { sub: "Confirm your email", l: "Confirm to get the next theme.", b: "Confirm my email", up: "Sign up", d: "Date", o: "Doors", at: " at ", f: "Not you? Ignore this email.", s: "Stop emails", p: "Open bar, dress up, DJs till late, meet new people. See the website",
    pre1: "One click and the next theme comes to you first.", pre2: "One click, then your details.", look: "Have a look", off: "5€ off, a thank you from us", offl: "A small thank you for signing up before.", offc: "We are a non-profit started by students, for students. We want Italians and internationals in Perugia to meet, enjoy the music and share a good night out. You are part of that, so this 5€ is from us.", offb: "I’ll take the 5€", conf: "PerugiaParty. Confirm my email" },
  it: { sub: "Conferma la tua email", l: "Conferma e ricevi il prossimo tema.", b: "Conferma la mia email", up: "Iscriviti", d: "Data", o: "Apertura", at: " alle ", f: "Non sei stato tu? Ignora questa email.", s: "Basta email", p: "Open bar, vestiti a tema, DJ fino a tardi, gente nuova. Vai al sito",
    pre1: "Un clic e il prossimo tema arriva prima a te.", pre2: "Un clic, poi i tuoi dati.", look: "Guarda", off: "5€ di sconto, il nostro grazie", offl: "Un piccolo grazie, perché ci conosci già.", offc: "Siamo un’iniziativa non-profit nata da studenti, per gli studenti. Vogliamo che italiani e internazionali a Perugia si conoscano, con la musica e una bella serata insieme. Ne fai parte anche tu, quindi questi 5€ sono da parte nostra.", offb: "Mi prendo i 5€", conf: "PerugiaParty. Conferma la mia email" },
};
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"), FONT = "Arial,Helvetica,sans-serif";
// Four emails in the look of the website. The pictures are inside the email, facts are real text.
//   confirmMail   someone leaves their email and there is no theme yet
//   signupMail    someone leaves their email and a theme is out
//   newsMail      "the next theme is out", to everyone on the list
//   discountMail  five euro off for people who signed up for an earlier event
// Matt wants them empty: a poster (photo with the title in our own letters), one line, one button, the same four photos and "Stop emails". Do not add rows.
// The poster comes from the admin panel (public/mail-title.js). Without one the photo is used and the title is real text.
const RED = "#b90000", DARK = "#090909", CSS = "u+.body .gs{background:#000;mix-blend-mode:screen}u+.body .gd{background:#000;mix-blend-mode:difference}a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}";
const solid = (c) => `background-color:${c};background-image:linear-gradient(${c},${c})`; // Gmail's dark mode changes colours, but not gradients
const white = (html) => `<div class="gs"><div class="gd">${html}</div></div>`; // only around white or light text on a solid() colour
const img = (id, alt, link) => `<tr><td style="padding:0"><a href="${link}" style="display:block;color:#ffffff;text-decoration:none"><img src="cid:${id}" width="600" alt="${alt}" style="display:block;width:100%;height:auto;border:0;background:#4a0000;color:#ffffff;font:bold 26px ${FONT}"></a></td></tr>`;
const line = (t, extra = "") => white(`<p style="margin:0;font-family:${FONT};font-size:17px;line-height:1.55;color:#d6d6d6;${extra}">${t}</p>`);
// every button has the PerugiaParty letters: a see-through picture on the colour, with the words as alt text when pictures are off
const btn = (link, t, bg = RED) => `<a href="${link}" style="display:block;${solid(bg)};color:#ffffff;text-decoration:none;text-align:center"><img src="cid:go" width="534" alt="${t}" style="display:block;width:100%;height:auto;border:0;color:#ffffff;font:bold 24px/60px ${FONT}"></a>`;
const go = (m, kind) => ({ id: "go", data: PIC[`btn_${kind}_${m === T.it ? "it" : "en"}`] });
const BIG = "HelveticaNeue-CondensedBlack,'Avenir Next Condensed','Arial Narrow Bold',Impact,sans-serif-condensed," + FONT;
// no poster: the title in real letters, as big as the longest word allows
function big(t) {
  const w = Math.max(...t.split(/\s+/).map((x) => x.length), 1), top = t.length > 24 ? 0.6 : 1, px = (room, max) => Math.max(26, Math.min(Math.round(max * top), Math.floor(room / (w * 0.6))));
  return { css: `@media(min-width:560px){.t{font-size:${px(530, 100)}px!important}}`, html: white(`<p class="t" style="margin:0 0 20px;font-family:${BIG};font-size:${px(300, 68)}px;line-height:1.02;font-weight:bold;text-transform:uppercase;color:#ffffff">${esc(t)}</p>`) };
}
const head = (t) => white(`<h1 style="margin:0;font-family:${FONT};font-size:19px;line-height:1.4;font-weight:bold;color:#ffffff">${t}</h1>`);
const row = (html, bg, pad) => `<tr><td align="left" bgcolor="${bg}" style="${solid(bg)};padding:${pad};font-family:${FONT}">${html}</td></tr>`;
const tab = (inner, style = "") => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="${style}">${inner}</table>`;
const page = (m, { title, pre, css = "", rows, foot, stop, back = DARK }) => { const lang = m === T.it ? "it" : "en"; return `<!doctype html><html lang="${lang}" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${title}</title><style>${CSS + css}</style></head><body class="body" style="margin:0;padding:0;background:${back}"><div lang="${lang}" dir="ltr" style="${solid(back)}"><div style="display:none;max-height:0;overflow:hidden">${pre}${"&#8199;&#65279;&#847; ".repeat(50)}</div>${tab(`<tr><td align="center">${tab(`${rows.join("")}<tr><td align="left" style="padding:26px 5.5% 40px">${white(`<p style="margin:0;font-family:${FONT};font-size:14px;line-height:1.9;color:#b5b5b5">${foot ? foot + " &nbsp; " : ""}${stop ? `<a href="${stop}" style="color:#b5b5b5;white-space:nowrap">${m.s}</a>` : ""}</p>`)}</td></tr>`, "max-width:600px;margin:0 auto")}</td></tr>`)}</div></body></html>`; };

// the open event, only when it is on the site, open for sign-ups and still to come
export function openEvent(ev, now = Date.now()) {
  const at = ev && Number(ev.published) === 1 && Number(ev.requests_open) === 1 && ev.name ? /^(\d{4})-(\d\d)-(\d\d)/.exec(ev.starts_at || "") : null;
  if (!at || !(Date.parse(ev.starts_at) > now)) return null;
  return { name: String(ev.name), date: `${at[3]}/${at[2]}/${at[1]}`, doors: /^\d\d?[:.]\d\d$/.test(String(ev.doors || "").trim()) ? String(ev.doors).trim() : "" };
}
const facts = (m, e) => [[m.d, e.date], e.doors && [m.o, e.doors]].filter(Boolean);
// date and doors in one line. No price: Matt took it out
const when = (m, e) => `${e.date}${e.doors ? m.at + esc(e.doors) : ""}`;
const said = (m, e) => facts(m, e).map(([k, v]) => `${k}: ${v}`).join("\n");
const unsub = (site, key) => [`List-Unsubscribe: <${site}/api/updates/stop?k=${key}>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click"];
const mail = (m, site, key, o) => { const stop = `${site}/updates#stop.${key}`; return { subject: o.subject, text: `${o.text}\n\n${o.foot ? o.foot + "\n" : ""}${m.s}: ${stop}\n\nPerugiaParty\n`, html: page(m, { ...o, rows: [...o.rows, img("night", m.p, site + "/")], title: esc(o.subject), stop }), pictures: [...o.pictures, { id: "night", data: o.night || (m === T.it ? PIC.grid_it : PIC.grid_en) }], headers: unsub(site, key) }; }; // unsub: the "Unsubscribe" link that Gmail shows next to the sender
const pad = (html, p) => `<div style="padding:${p}">${html}</div>`;
const PAD = "8px 5.5% 40px", under = (html) => pad(html, "8px 0 0"), act = (html) => pad(html, "24px 0 0");
export function confirmMail(site, key, lang, yes = `${site}/updates#confirm.${key}`) {
  const m = T[lang] || T.en;
  return mail(m, site, key, { subject: m.sub, pre: m.pre1, foot: m.f, text: `${m.l}\n\n${m.b}: ${yes}`,
    rows: [img("hero", m.conf, yes), row(head(m.l) + act(btn(yes, m.b)), DARK, PAD)], pictures: [{ id: "hero", data: PIC.hero }, go(m, "confirm")] });
}
export function signupMail(site, key, lang, e, poster, yes = `${site}/updates#confirm.${key}`) {
  const m = T[lang] || T.en, t = poster ? { css: "", html: "" } : big(e.name);
  return mail(m, site, key, { subject: `${m.sub} · ${e.name}`, pre: m.pre2, css: t.css, foot: m.f, text: `${e.name}\n${said(m, e)}\n\n${m.b}: ${yes}`,
    rows: [img("hero", `${esc(e.name)}. ${m.b}`, yes), row(t.html + head(when(m, e)) + act(btn(yes, m.b)), DARK, PAD)], pictures: [{ id: "hero", data: poster || PIC.sign }, go(m, "confirm")] });
}
// the theme is the big word on the poster. If the title already says the theme, the title is
export const newsTitle = (lang, n, e) => { const title = (lang === "it" && n.title_it) || n.title; return e && !title.toLowerCase().includes(e.name.toLowerCase()) ? e.name : title; };
// art: a photo in the colour of the theme with the name above it, from the admin panel. Without it the name is real text above the red photo
// yes: only for who never confirmed. The button then says yes to the list and opens the sign-up at once
export function newsMail(site, key, lang, n, e, art, yes) {
  const m = T[lang] || T.en, it = m === T.it, title = (it && n.title_it) || n.title, text = (it && n.text_it) || n.text, b = e ? m.up : m.look, link = yes || site + "/", word = newsTitle(lang, n, e), back = art ? art.back : DARK, t = art ? { css: "", html: "" } : big(word), body = esc(text).replace(/\n/g, "<br>");
  return mail(m, site, key, { night: art && (it ? art.night_it : art.night_en), subject: title, pre: esc(text), css: t.css, foot: yes ? m.f : "", back, text: `${title}\n\n${text}\n\n${e ? (word !== title ? e.name + "\n" : "") + said(m, e) + "\n\n" : ""}${b}: ${link}`,
    rows: [t.html && row(t.html, back, "28px 5.5% 6px"), img("hero", `${esc(word)}. ${b}`, link), row((e ? head(when(m, e)) + under(line(body)) : line(body)) + act(btn(link, b, art ? art.color : RED)), back, PAD)].filter(Boolean), pictures: [{ id: "hero", data: art ? art.jpg : PIC.news }, go(m, e ? "up" : "look")] });
}
// the link only opens the form with a note. The five euro itself belongs to their Instagram, so there is nothing to pass on
export function discountMail(site, key, lang, e, poster) {
  const m = T[lang] || T.en, it = m === T.it, link = `${site}/${it ? "italian" : ""}#off`, t = poster ? { css: "", html: "" } : big(e.name);
  return mail(m, site, key, { subject: m.off, pre: `${m.offl} ${m.offc}`, css: t.css, foot: "", text: `${m.off}.\n\n${m.offl} ${m.offc}\n\n${e.name}\n${said(m, e)}\n\n${m.offb}: ${link}`,
    rows: [img("hero", `${m.off}. ${esc(e.name)}. ${m.offb}`, link), row(t.html + head(when(m, e)) + under(line(`<strong style="color:#ffffff">${m.offl}</strong>`, "padding-top:10px") + line(m.offc, "padding-top:6px")) + act(btn(link, m.offb)), DARK, PAD)], pictures: [{ id: "hero", data: poster || (it ? PIC.off_it : PIC.off_en) }, go(m, "five")] });
}
// the poster that the admin panel made for exactly this title. None: the email uses the photo and real letters
export async function poster(env, kind, title) {
  const r = await env.DB.prepare("SELECT jpg FROM updates_posters WHERE kind = ?1 AND title = ?2").bind(kind, title).first().catch(() => null);
  return r ? jpeg(r.jpg) : "";
}
const jpeg = (b) => /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(b) && b.length < 500e3 ? b.replace(/.{76}/g, "$&\r\n") : "";
export async function theme(env, name) {
  const r = await env.DB.prepare("SELECT jpg, color, back FROM updates_posters WHERE kind = 'theme' AND title = ?").bind(name).first().catch(() => null), ok = (c) => /^#[0-9a-f]{6}$/.test(c || "");
  return r && jpeg(r.jpg) && ok(r.color) && ok(r.back) ? { jpg: jpeg(r.jpg), color: r.color, back: r.back, night_en: await poster(env, "night_en", name), night_it: await poster(env, "night_it", name) } : null;
}

/* ---- news to everyone who confirmed ----
   The admin panel only writes a row in updates_news. This runs every minute and sends the oldest unfinished news, 20 people at a time.
   Each person is claimed first, so two runs at once can never mail someone twice. */
/* ---- who left an email while no event was open (Matt, 30 Dec 2026) ----
   They get no "Confirm your email". They wait on the list, and the first invitation to an open event is what they confirm with.
   One email only, until they click or sign up again themselves: a row in updates_sent that is newer than their sign-up.
   News 0 is not a news item, it stands for the sign-up or confirm email. */
const MAILED = "EXISTS (SELECT 1 FROM updates_sent s WHERE s.email = updates_list.email AND s.at >= updates_list.created_at";
const mark = (env, email, now) => env.DB.prepare("INSERT OR REPLACE INTO updates_sent (news_id, email, at) SELECT 0, email, ?2 FROM updates_list WHERE email = ?1 AND confirmed_at IS NULL").bind(email, now);
const yesLink = (env, site, key) => env.ACCOUNTS === "on" ? `${site}/#confirm.${key}` : `${site}/updates#confirm.${key}`; // the new homepage answers itself, no extra page
const BATCH = 20, NEWS_DAY = 250; // keeps 50 a day free for login codes
export async function sendNews(env) {
  if (!mailReady(env) || String(env.AUTH_SECRET || "").length < 32) return 0;
  const n = await env.DB.prepare("SELECT * FROM updates_news WHERE done_at IS NULL ORDER BY id LIMIT 1").first();
  if (!n) return 0;
  const day = "mails:" + new Date().toISOString().slice(0, 10), used = await env.DB.prepare("SELECT n FROM hits WHERE k = ?").bind("a:" + day).first();
  const room = Math.min(BATCH, NEWS_DAY - ((used && used.n) || 0));
  if (room <= 0) return 0; // the rest goes out tomorrow
  const e = openEvent(await env.DB.prepare("SELECT * FROM event WHERE id = 1").first());
  const { results } = await env.DB.prepare(`SELECT email, lang, confirmed_at FROM updates_list WHERE stopped_at IS NULL AND NOT EXISTS (SELECT 1 FROM updates_sent s WHERE s.news_id = ?2 AND s.email = updates_list.email)
    AND (confirmed_at <= ?1 OR (?4 = 1 AND confirmed_at IS NULL AND created_at <= ?1 AND key_hash NOT LIKE 'wait:%' AND NOT ${MAILED})))
    ORDER BY confirmed_at IS NULL, confirmed_at, created_at LIMIT ?3`).bind(n.created_at, n.id, room, e ? 1 : 0).all();
  if (!results.length) { await env.DB.prepare("UPDATE updates_news SET done_at = ?1 WHERE id = ?2").bind(Date.now(), n.id).run(); return 0; }
  const art = { en: await theme(env, newsTitle("en", n, e)), it: await theme(env, newsTitle("it", n, e)) };
  let sent = 0;
  for (const u of results) {
    const got = await env.DB.prepare("INSERT OR IGNORE INTO updates_sent (news_id, email, at) SELECT ?1, email, ?3 FROM updates_list WHERE email = ?2 AND stopped_at IS NULL").bind(n.id, u.email, Date.now()).run();
    if (!got.meta.changes) continue; // another run has this person, or they just stopped
    try { const site = env.SITE || "https://perugiaparty.com", key = await mac(env, "updates|" + u.email); await sendMail(env, u.email, newsMail(site, key, u.lang, n, e, art[u.lang], u.confirmed_at ? undefined : yesLink(env, site, key))); await over(env, day, NEWS_DAY, 2 * DAY); sent++; } catch (e) {
      console.error("news failed:", /^(google token|gmail send) \d+$/.test(e.message) ? e.message : "network");
      if (e.message === "gmail send 400") continue; // Gmail refuses this one address: go on with the others
      await env.DB.prepare("DELETE FROM updates_sent WHERE news_id = ?1 AND email = ?2").bind(n.id, u.email).run(); // Gmail is down or full: try again next minute
      break;
    }
  }
  return sent;
}

/* ---- people who left their email before this version was on (key_hash "wait:...") ----
   and people whose email Gmail did not take. With an open event they get one "Confirm your email", claimed first so nobody gets it twice.
   Without one they just join the list and wait for the first invitation. */
export async function sendWaiting(env) {
  if (!mailReady(env) || String(env.AUTH_SECRET || "").length < 32) return 0;
  const day = "mails:" + new Date().toISOString().slice(0, 10), used = await env.DB.prepare("SELECT n FROM hits WHERE k = ?").bind("a:" + day).first(), room = Math.min(BATCH, PER_DAY - ((used && used.n) || 0));
  if (room <= 0) return 0;
  const { results } = await env.DB.prepare("SELECT email, lang, key_hash FROM updates_list WHERE key_hash LIKE 'wait:%' AND stopped_at IS NULL ORDER BY created_at LIMIT ?").bind(room).all();
  const e = results.length && openEvent(await env.DB.prepare("SELECT * FROM event WHERE id = 1").first());
  let sent = 0;
  for (const u of results) {
    const now = Date.now(), key = await mac(env, "updates|" + u.email), site = env.SITE || "https://perugiaparty.com";
    const got = await env.DB.prepare("UPDATE updates_list SET key_hash = ?1, created_at = ?2 WHERE email = ?3 AND key_hash = ?4").bind(await sha(key), now, u.email, u.key_hash).run();
    if (!got.meta.changes || !e) continue;
    await mark(env, u.email, now).run();
    try { await sendMail(env, u.email, confirmMail(site, key, u.lang, yesLink(env, site, key))); await over(env, day, PER_DAY, 2 * DAY); sent++; } catch (e) {
      console.error("waiting failed:", /^(google token|gmail send) \d+$/.test(e.message) ? e.message : "network");
      if (e.message === "gmail send 400") continue;
      await env.DB.prepare("UPDATE updates_list SET key_hash = ?1 WHERE email = ?2 AND confirmed_at IS NULL").bind(u.key_hash, u.email).run(); break; // Gmail is down: next minute again
    }
  }
  return sent;
}

/* ---- five euro off, once per person ----
   Matt, 24 Dec 2026: everyone who ever signed up for an earlier event gets it by itself, once, on the next event they sign up for.
   It belongs to the person: found by their Instagram, email, WhatsApp or full name (Matt, 25 Dec 2026), because the old lists have no email.
   No place in the end: it moves along to the next event. Came or paid: gone for good. */
const USED = "EXISTS (SELECT 1 FROM guests g WHERE g.event = updates_offers.event AND (lower(g.ig) = updates_offers.ig OR g.token = updates_offers.token) AND g.status IN ('in','paid') AND COALESCE(g.price, 0) > 0)";
const digits = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length >= 9 ? d.slice(-9) : ""; }; // the last nine: with or without +39
const plain = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]+/g, " ").replace(/ +/g, " ").trim();
// the name this person's 5 euro is kept under, or "" when they never signed up before
export async function knownAs(env, event, { ig, email, phone, name }) {
  const h = String(ig || "").toLowerCase();
  if (h && (await env.DB.prepare("SELECT 1 FROM guests WHERE lower(ig) = ?1 AND event <> ?2 UNION SELECT 1 FROM people WHERE ig = ?1 AND came_before = 1 LIMIT 1").bind(h, event).first())) return h;
  const { results } = await env.DB.prepare("SELECT ig, phone, name, CASE WHEN email_verified_at IS NOT NULL THEN email END AS email FROM guests WHERE event <> ? ORDER BY created_at DESC").bind(event).all();
  const d = digits(phone), n = plain(name), full = n.includes(" ") ? n : "";
  const r = (email && results.find((g) => g.email === email)) || (d && results.find((g) => digits(g.phone) === d)) || (full && results.find((g) => plain(g.name) === full));
  return !r ? "" : r.ig ? r.ig.toLowerCase() : r.email ? "@~" + (await sha("mail|" + r.email)).slice(0, 20) : "";
}
export async function giveOfferTo(env, who, event, token) {
  if (!updatesOn(env) || !event) return;
  const key = await knownAs(env, event, who); if (!key) return;
  // the same event again only after their earlier place there ended, so one person never gets it twice
  await env.DB.prepare(`INSERT INTO updates_offers (ig, event, created_at, token) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (ig) DO UPDATE SET event = ?2, token = ?4 WHERE used_at IS NULL AND NOT ${USED}
    AND (event <> ?2 OR NOT EXISTS (SELECT 1 FROM guests g WHERE g.event = ?2 AND g.token <> ?4 AND (g.token = updates_offers.token OR lower(g.ig) = updates_offers.ig) AND g.status IN ('requested','waitlist','approved','paid','in')))`).bind(key, event, Date.now(), token).run();
}
export async function giveOffer(env, ig, event) {
  if (!updatesOn(env) || !ig || !event) return;
  await env.DB.prepare(`INSERT INTO updates_offers (ig, event, created_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM guests WHERE lower(ig) = ?1 AND event <> ?2) OR EXISTS (SELECT 1 FROM people WHERE ig = ?1 AND came_before = 1)
    ON CONFLICT (ig) DO UPDATE SET event = ?2, token = NULL WHERE event <> ?2 AND used_at IS NULL AND NOT ${USED}`).bind(ig.toLowerCase(), event, Date.now()).run();
}
// tells everyone on the list who signed up before, one time ever, when an event is open and they have not signed up for it yet
export async function sendOffers(env) {
  if (!mailReady(env) || String(env.AUTH_SECRET || "").length < 32) return 0;
  const ev = await env.DB.prepare("SELECT * FROM event WHERE id = 1").first(), e = openEvent(ev);
  if (!e || !ev.tag) return 0; // waits until people can sign up
  const day = "mails:" + new Date().toISOString().slice(0, 10), used = await env.DB.prepare("SELECT n FROM hits WHERE k = ?").bind("a:" + day).first(), room = Math.min(BATCH, NEWS_DAY - ((used && used.n) || 0));
  if (room <= 0) return 0;
  // the email must be proven to belong to that Instagram
  const { results } = await env.DB.prepare(`SELECT u.email, u.lang FROM updates_list u WHERE u.confirmed_at IS NOT NULL AND u.stopped_at IS NULL AND NOT EXISTS (SELECT 1 FROM updates_offer_sent s WHERE s.email = u.email)
    AND EXISTS (SELECT 1 FROM guests m WHERE m.email = u.email AND m.email_verified_at IS NOT NULL AND m.verified = 1 AND m.event <> ?1 AND NOT EXISTS (SELECT 1 FROM updates_offers o WHERE o.ig = lower(m.ig) AND (o.used_at IS NOT NULL OR o.event = ?1))) ORDER BY u.confirmed_at LIMIT ?2`).bind(ev.tag, room).all();
  if (!results.length) return 0;
  const pics = { en: await poster(env, "off_en", e.name), it: await poster(env, "off_it", e.name) }, site = env.SITE || "https://perugiaparty.com";
  let sent = 0;
  for (const u of results) {
    const id = await mac(env, "offer|" + u.email); // unreadable, stays when the address goes, so nobody gets this email twice
    const got = await env.DB.prepare("INSERT OR IGNORE INTO updates_offer_sent (id, email, at) VALUES (?1, ?2, ?3)").bind(id, u.email, Date.now()).run();
    if (!got.meta.changes) { await env.DB.prepare("UPDATE updates_offer_sent SET email = ?2 WHERE id = ?1").bind(id, u.email).run(); continue; } // another run has them, or they left and came back
    try { await sendMail(env, u.email, discountMail(site, await mac(env, "updates|" + u.email), u.lang, e, pics[u.lang])); await over(env, day, NEWS_DAY, 2 * DAY); sent++; } catch (x) {
      console.error("offer failed:", /^(google token|gmail send) \d+$/.test(x.message) ? x.message : "network");
      if (x.message === "gmail send 400") continue;
      await env.DB.prepare("DELETE FROM updates_offer_sent WHERE id = ?").bind(id).run();
      break;
    }
  }
  return sent;
}
// what this guest gets off. A site without the table yet has no offers
export async function offerOff(env, g) {
  if (!g || !(Number(g.price) > 0) || g.ticket === "crew" || g.ticket === "special") return 0; // a price Matt typed is the price
  try { const r = await env.DB.prepare("SELECT off FROM updates_offers WHERE event = ?2 AND (token = ?3 OR (?1 <> '' AND ig = ?1 AND token IS NULL)) LIMIT 1").bind(String(g.ig || "").toLowerCase(), g.event, g.token || "").first(); return r ? Number(r.off) || 0 : 0; }
  catch (e) { if (/no such (table|column)/.test(e.message)) return 0; throw e; }
}
/* ---- routes ---- */
export async function apiUpdates(req, env, action, { getEvent, later }) {
  if (!updatesOn(env)) return no("not_found", 404);
  if (String(env.AUTH_SECRET || "").length < 32) return no("unavailable", 503);
  if (req.method !== "POST") return no("not_found", 404);
  const url = new URL(req.url);
  // a mail program may post "stop" by itself, so that one has no check on where it comes from: the key is enough
  if (action === "stop" && url.searchParams.has("k")) return stop(env, url.searchParams.get("k"));
  const origin = req.headers.get("origin");
  if (origin ? origin !== url.origin : req.headers.get("sec-fetch-site") !== "same-origin") return no("forbidden", 403);
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) return no("bad_request", 415);
  let b; try { const t = await req.text(); if (t.length > 8192) return no("bad_request", 413); b = JSON.parse(t); } catch { return no("bad_request"); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return no("bad_request");
  if (action === "join") return join(req, env, b, getEvent, later);
  if (action === "confirm") return confirm(env, b.k, getEvent);
  if (action === "stop") return stop(env, b.k);
  return no("not_found", 404);
}

// Cloudflare stops work 30 seconds after the answer: give up just before that, so the retry is always written down
const inTime = (p) => { let t; return Promise.race([p, new Promise((_, x) => { t = setTimeout(() => x(new Error("slow")), 26e3); })]).finally(() => clearTimeout(t)); };
async function join(req, env, b, getEvent, later) {
  const email = normEmail(b.email), lang = b.lang === "it" ? "it" : "en";
  if (!email) return no("email");
  if (!mailReady(env)) return no("unavailable", 503);
  if (env.TEST_MODE === "on" && env.MAIL_ONLY_TO !== "*" && !String(env.MAIL_ONLY_TO || "").toLowerCase().split(/[\s,]+/).includes(email)) return no("test_only", 403);
  const ip = (await mac(env, "ip|" + (req.headers.get("CF-Connecting-IP") || "local"))).slice(0, 24), who = (await mac(env, "email|" + email)).slice(0, 24);
  if ((await over(env, "upd:" + ip, 10, 10 * MIN)) || (await over(env, "updday:" + ip, 60, DAY))) return no("slow", 429); // many students share one wifi address
  const ev = await getEvent(env), e = openEvent(ev);
  if (!(await human(env, ev, b.turnstile, req))) return no("human");
  const cool = "updcool:" + (e ? "" : "list:") + who; // sign-ups that open within that minute still send their email
  if (await over(env, cool, 1, MIN)) return out({ ok: true, open: !!e }); // a double tap: already done
  if (await over(env, "updmail:" + who, 3, DAY)) return no("slow", 429);
  const day = new Date().toISOString().slice(0, 10);
  if (await over(env, (e ? "mails:" : "joins:") + day, PER_DAY, 2 * DAY)) return no("full", 503); // no event, no email: that has its own limit

  const key = await mac(env, "updates|" + email); // always the same for one address, so old stop links keep working
  const now = Date.now(), hash = await sha(key);
  // who stopped is never put back by a form anyone can fill in: they stay stopped until they click in the email, also when only the unreadable code was left
  const gone = await env.DB.prepare("DELETE FROM updates_list WHERE key_hash = ? AND email LIKE 'gone:%' RETURNING email").bind(hash).first();
  const u = await env.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at, stopped_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(email) DO UPDATE SET lang = ?2, key_hash = ?3, created_at = CASE WHEN confirmed_at IS NULL THEN ?4 ELSE created_at END, stopped_at = COALESCE(stopped_at, ?5) RETURNING stopped_at").bind(email, lang, hash, now, gone ? now : null).first();
  const done = out({ ok: true, open: !!e }); // the same answer for a new, a known and a stopped address
  if (!e && (!u.stopped_at || (await over(env, "mails:" + day, PER_DAY, 2 * DAY)))) return done; // no event open: nothing to confirm now, the first invitation does that
  await mark(env, email, now).run();
  // the visitor gets the answer now, the email leaves right after. If Gmail fails, sendWaiting tries again every minute
  later((async () => { try { const site = env.SITE || "https://perugiaparty.com", here = yesLink(env, site, key);
    await inTime(sendMail(env, email, e ? signupMail(site, key, lang, e, await poster(env, "sign", e.name), here) : confirmMail(site, key, lang, here))); } catch (e) {
    console.error("mail failed:", /^(google token|gmail send) \d+$/.test(e.message) ? e.message : "network");
    await env.DB.prepare("DELETE FROM hits WHERE k = ?").bind("a:" + cool).run(); // they may try again at once
    if (e.message !== "gmail send 400") await env.DB.prepare("UPDATE updates_list SET key_hash = ?1 WHERE email = ?2 AND confirmed_at IS NULL AND stopped_at IS NULL").bind("wait:" + crypto.randomUUID(), email).run();
  } })());
  return done;
}
const KEY = /^[0-9a-f]{64}$/;
// who has a paid ticket also hears about the next events (terms, point 4; privacy, 2.10). Never who stopped before, also not after their address is gone
export async function addCustomer(env, email, lang) {
  if (!updatesOn(env) || !normEmail(email)) return;
  const now = Date.now(); await env.DB.prepare("INSERT INTO updates_list (email, lang, key_hash, created_at, confirmed_at) SELECT ?1, ?2, ?3, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM updates_list WHERE key_hash = ?3 AND stopped_at IS NOT NULL) ON CONFLICT(email) DO UPDATE SET confirmed_at = COALESCE(confirmed_at, ?4) WHERE stopped_at IS NULL").bind(email, lang === "it" ? "it" : "en", await sha(await mac(env, "updates|" + email)), now).run();
}
async function confirm(env, k, getEvent) {
  if (typeof k !== "string" || !KEY.test(k)) return no("link");
  const r = await env.DB.prepare("UPDATE updates_list SET confirmed_at = CASE WHEN confirmed_at IS NULL OR stopped_at IS NOT NULL THEN ?2 ELSE confirmed_at END, stopped_at = NULL WHERE key_hash = ?1 AND email NOT LIKE 'gone:%' RETURNING lang").bind(await sha(k), Date.now()).first();
  return r ? out({ ok: true, lang: r.lang, open: !!openEvent(await getEvent(env)) }) : no("link", 404);
}
async function stop(env, k) {
  if (typeof k !== "string" || !KEY.test(k)) return no("link");
  const r = await env.DB.prepare("UPDATE updates_list SET stopped_at = COALESCE(stopped_at, ?2) WHERE key_hash = ?1 RETURNING lang").bind(await sha(k), Date.now()).first();
  return out({ ok: true, lang: r ? r.lang : null }); // no longer on the list is also "stopped"
}
/* every night: forget who never confirmed 30 days after the email they got (or after a year without one), and who stopped after 30 days */
export async function cleanUpdates(env) {
  const old = Date.now() - 30 * DAY;
  await env.DB.batch([env.DB.prepare(`DELETE FROM updates_list WHERE confirmed_at IS NULL AND stopped_at IS NULL AND key_hash NOT LIKE 'wait:%' AND (created_at < ?2 OR ${MAILED} AND s.at < ?1))`).bind(old, Date.now() - 365 * DAY),
    // who stopped: the address goes, an unreadable code stays, so a next ticket never puts them back on the list
    env.DB.prepare("UPDATE updates_list SET email = 'gone:' || key_hash WHERE stopped_at < ?1 AND email NOT LIKE 'gone:%'").bind(old),
    env.DB.prepare("DELETE FROM updates_sent WHERE news_id IN (SELECT id FROM updates_news WHERE done_at < ?1)").bind(old),
    env.DB.prepare("DELETE FROM updates_sent WHERE news_id = 0 AND email NOT IN (SELECT email FROM updates_list WHERE confirmed_at IS NULL)"),
    // came in, or paid for a night that is over: the five euro is used for good
    env.DB.prepare("UPDATE updates_offers SET used_at = ?1 WHERE used_at IS NULL AND EXISTS (SELECT 1 FROM guests g WHERE g.event = updates_offers.event AND (lower(g.ig) = updates_offers.ig OR g.token = updates_offers.token) AND COALESCE(g.price, 0) > 0 AND (g.status = 'in' OR (g.status = 'paid' AND g.event <> COALESCE((SELECT tag FROM event WHERE id = 1), ''))))").bind(Date.now()),
    // no longer on the list: the address goes, the unreadable id stays
    env.DB.prepare("UPDATE updates_offer_sent SET email = NULL WHERE email NOT IN (SELECT email FROM updates_list)")]);
}
// the account emails and routes use the same building blocks
export { T, PIC, DARK, sha, mac, over, human, out, no, page, img, row, head, line, under, act, btn, big, when, esc, PAD, KEY };
