// The new website on this computer, with real emails. Run it yourself: node tools/updates-site.mjs
// It asks for the Google client ID and secret (hidden), opens Google for one tap on Allow, and starts the site.
// Secrets stay in memory and are gone when you stop it. Nothing is written to a file.
// Without Google: node tools/updates-site.mjs --tryout. A pretend Gmail then shows the emails in this window.
// Only this computer can open the site. Mail only goes to ONLY_TO and the one address you type yourself. The database is empty and is thrown away.
import fs from "node:fs"; import path from "node:path"; import { randomBytes } from "node:crypto"; import { fileURLToPath, pathToFileURL } from "node:url";
import readline from "node:readline/promises";
import { getKey, hidden, openBrowser } from "./gmail-key.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), PAGE = path.join(HERE, "../../pp-mockups/share/index.html");
const ONLY_TO = "info.perugiaparty@gmail.com", PORT = 8792;
const TOKEN = "https://oauth2.googleapis.com/token", SEND = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const word = (t) => String(t || "").replace(/[^a-z0-9_]/gi, "").slice(0, 60);

// Lets through two Google addresses, and only mail to the test addresses. Reports status words, never contents.
export function realGoogle({ to = ONLY_TO, say = () => {}, send = fetch } = {}) {
  return async (req) => {
    const block = (why) => { say("Blocked: " + why); return { status: 403, body: "{}" }; };
    if (req.method !== "POST" || (req.url !== TOKEN && req.url !== SEND)) return block("another address");
    const body = await req.text();
    if (req.url === SEND) {
      let head = ""; try { head = Buffer.from(JSON.parse(body).raw, "base64url").toString().split("\r\n\r\n")[0]; } catch {}
      const rcpt = head.split("\r\n").filter((l) => /^(to|cc|bcc):/i.test(l));
      if (rcpt.length !== 1 || ![].concat(to).some((t) => rcpt[0] === `To: <${t}>`)) return block("mail to another person");
    }
    const headers = { "content-type": req.headers.get("content-type") };
    if (req.url === SEND) headers.authorization = req.headers.get("authorization");
    const r = await send(req.url, { method: "POST", headers, body, signal: AbortSignal.timeout(25000) }), text = await r.text();
    if (!r.ok) { let d = {}; try { d = JSON.parse(text); } catch {} say(`Google said no: ${r.status} ${word(d.error?.errors?.[0]?.reason || d.error?.status || d.error)}`); }
    else if (req.url === SEND) say("Email sent.");
    return { status: r.status, body: text };
  };
}
// A pretend Google for the tryout: nothing leaves this computer, the email text is shown instead.
export const pretendGoogle = (say) => async (url, o) => {
  if (url === TOKEN) return Response.json({ access_token: "pretend", expires_in: 3599 });
  const raw = Buffer.from(JSON.parse(o.body).raw, "base64url").toString();
  say("\nPretend email:\n" + Buffer.from(raw.split("base64\r\n\r\n")[1].split("\r\n--")[0], "base64").toString());
  return Response.json({ id: "1" });
};
// the mockup, with the script that really sends the address
export const page = () => fs.readFileSync(PAGE, "utf8").replace("</head>", () => '<script src="/updates.js"></script><script>window.ppNews=function(t,x){return fetch("/local-news",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:t,text:x})}).then(function(r){return r.json()})}</script></head>');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const say = (t) => console.log(t), tryout = process.argv[2] === "--tryout";
  try {
    let id = "tryout", secret = "tryout", key = "tryout", to = [ONLY_TO];
    if (!tryout) {
      console.log("Real PerugiaParty emails, tested on this computer.\nWhat you paste shows as stars and is not saved.\n");
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const mine = (await rl.question("1. Your own email, to receive the test (or just press Enter for the PerugiaParty Gmail): ")).trim().toLowerCase(); rl.close();
      if (mine) { if (!/^[^\s@<>,]+@[^\s@<>,]+\.[a-z]{2,}$/.test(mine)) throw new Error("That is not an email address."); to.unshift(mine); }
      id = (await hidden("2. Paste the Google client ID, then press Enter: ")).trim();
      if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error("That is not a client ID. It ends with .apps.googleusercontent.com");
      secret = await hidden("3. Paste the client secret, then press Enter: ");
      if (secret.includes("googleusercontent")) throw new Error("That is the client ID again. The secret usually starts with GOCSPX-");
      console.log("\n4. Google opens now. Choose the PerugiaParty Gmail and tap Allow.");
      key = await getKey({ id, secret, open: openBrowser });
      console.log("\nGmail is connected. Starting the website...");
    }
    process.env.TOOLS ||= path.join(HERE, "../../tools");
    const { boot } = await import("../tests/updates.server.mjs");
    let s;
    // "Send news" in the admin panel really sends here, from this page only
    const post = async (req, p) => {
      const no = (n) => new Response("{}", { status: n });
      if (p !== "/local-news") return no(404);
      if (req.headers.get("origin") !== `http://localhost:${PORT}`) return no(403);
      const b = await req.json().catch(() => ({})), t = String(b.title || "").trim().slice(0, 80), x = String(b.text || "").trim().slice(0, 1000);
      if (!t || !x) return no(400);
      const n = (await s.DB.prepare("SELECT COUNT(*) n FROM updates_list WHERE confirmed_at IS NOT NULL AND stopped_at IS NULL").first()).n;
      await s.DB.prepare("INSERT INTO updates_news (title, text, created_at) VALUES (?, ?, ?)").bind(t, x, Date.now()).run();
      setTimeout(async () => (await s.mf.getWorker()).scheduled({ cron: "* * * * *" }).catch(() => say("Sending the news did not work.")), 50);
      return Response.json({ ok: true, to: n });
    };
    s = await boot({ port: PORT, page, post, real: realGoogle(tryout ? { to, send: pretendGoogle(say) } : { to, say }), sql: "UPDATE event SET turnstile_site_key = NULL, turnstile_secret = NULL",
      vars: { AUTH_SECRET: randomBytes(32).toString("hex"), GMAIL_CLIENT_ID: id, GMAIL_CLIENT_SECRET: secret, GMAIL_REFRESH_TOKEN: key, GMAIL_FROM: ONLY_TO, MAIL_ONLY_TO: to.join(","), TEST_MODE: "on", SITE: `http://localhost:${PORT}` } });
    await s.mf.ready;
    const url = `http://localhost:${PORT}/new`;
    if (tryout) say("TRYOUT: no real email is sent. The email shows up in this window.");
    console.log(`\nThe website is open: ${url}\nUse this email address on the site: ${to[0]}\nOpen the email on this computer, not on your phone.\nKeep this window open. Press Ctrl + C to stop.\n`);
    // after a change in src the site picks it up by itself, so nobody has to paste the keys again
    let wait; fs.watch(path.join(HERE, "../src"), () => { clearTimeout(wait); wait = setTimeout(() => s.reload().then(() => say("Updated."), () => say("The change has a mistake in it, the old version keeps running.")), 600); });
    // the four emails, with a made-up event, to the address typed above. Always the newest design
    const send = pretendGoogle(say), all = async () => {
      const v = "?" + Date.now(), u = await import("../src/updates.js" + v), { sendMail } = await import("../src/mail.js");
      const e = { name: "Neon Night", date: "06/02/2027", doors: "23:00", price: "€10", from: true, less: "€5" }, site = `http://localhost:${PORT}`, k = "0".repeat(64);
      const env = { GMAIL_CLIENT_ID: id, GMAIL_CLIENT_SECRET: secret, GMAIL_REFRESH_TOKEN: key, GMAIL_FROM: ONLY_TO }, real = globalThis.fetch;
      if (tryout) globalThis.fetch = send;
      try { const X = JSON.parse(fs.readFileSync(new URL("./mail-pictures/example-posters.json", import.meta.url), "utf8")), pic = (kind) => X[kind + "|Neon Night"].replace(/.{76}/g, "$&\r\n"), fly = JSON.parse(fs.readFileSync(new URL("./mail-pictures/example-themes.json", import.meta.url), "utf8")).Halcoween; fly.jpg = fly.jpg.replace(/.{76}/g, "$&\r\n"); for (const m of [u.confirmMail(site, k, "en"), u.signupMail(site, k, "en", e, pic("sign")), u.newsMail(site, k, "en", { title: "The next theme is out", text: "Halcoween by PerugiaParty." }, { name: "Halcoween", date: "31/10/2026", doors: "22:00" }, fly), u.discountMail(site, k, "en", e, pic("off_en"))]) await sendMail(env, to[0], { ...m, subject: "Example: " + m.subject }); say("All four example emails are sent to " + to[0]); }
      catch (x) { say("That did not work: " + (/^(google token|gmail send) \d+$/.test(x.message) ? x.message : "no connection")); } finally { globalThis.fetch = real; }
    };
    console.log("Press Enter here to get all four emails as examples.");
    let busy = false; readline.createInterface({ input: process.stdin }).on("line", async () => { if (busy) return; busy = true; await all(); busy = false; });
    if (!process.argv.includes("--quiet")) openBrowser(url);
    process.on("SIGINT", async () => { await s.mf.dispose().catch(() => {}); console.log("Stopped."); process.exit(0); });
  } catch (e) { console.log("\nStopped: " + (e.code === "ERR_ADDRESS_IN_USE" || e.code === "EADDRINUSE" ? "the test site is already running." : e.message)); process.exit(1); }
}
