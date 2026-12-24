// Makes the Gmail key (refresh token) for the email login. Run it yourself: node tools/gmail-key.mjs
// It asks for the client secret (hidden), and the client ID if you did not add it to the command, opens Google, and copies the key to the clipboard.
// Nothing secret is shown, logged or written to a file. Permission asked: gmail.send only.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

export const SCOPE = "https://www.googleapis.com/auth/gmail.send";
const HINT = "info.perugiaparty@gmail.com";

export function authUrl({ id, redirect, state, challenge, base = "https://accounts.google.com/o/oauth2/v2/auth" }) {
  return base + "?" + new URLSearchParams({
    client_id: id, redirect_uri: redirect, response_type: "code", scope: SCOPE, state,
    code_challenge: challenge, code_challenge_method: "S256", access_type: "offline", prompt: "consent", login_hint: HINT,
  });
}

// Waits on 127.0.0.1 for Google's answer, then swaps it for the key. Errors never hold secret values.
export async function getKey({ id, secret, open, tokenUrl = "https://oauth2.googleapis.com/token", waitMs = 300000 }) {
  const state = randomBytes(24).toString("base64url"), verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const server = http.createServer();
  await new Promise((ok, no) => server.once("error", no).listen(0, "127.0.0.1", ok));
  const redirect = `http://127.0.0.1:${server.address().port}`;
  let timer;
  try {
    const code = await new Promise((ok, no) => {
      timer = setTimeout(() => no(new Error("No answer from Google within 5 minutes.")), waitMs);
      server.on("request", (req, res) => {
        const u = new URL(req.url, redirect);
        const say = (n, t) => res.writeHead(n, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", connection: "close" }).end(t);
        if (u.pathname !== "/" || u.searchParams.get("state") !== state) return say(404, "Not found");
        if (u.searchParams.get("code")) { say(200, "Done. Close this tab and go back to the terminal."); return ok(u.searchParams.get("code")); }
        say(200, "Google did not give permission. Go back to the terminal.");
        no(new Error("Google said: " + (u.searchParams.get("error") || "unknown").replace(/[^a-z_]/gi, "").slice(0, 60)));
      });
      open(authUrl({ id, redirect, state, challenge }));
    });
    const r = await fetch(tokenUrl, {
      method: "POST", signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ client_id: id, client_secret: secret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error("Google refused the ID or secret: " + String(d.error || r.status).replace(/[^a-z0-9_]/gi, "").slice(0, 60));
    if (d.scope !== SCOPE) throw new Error("Google gave another permission than sending email. Key not kept.");
    if (!d.refresh_token) throw new Error("Google gave no lasting key.");
    return d.refresh_token;
  } finally { clearTimeout(timer); server.close(); server.closeAllConnections(); }
}

// Reads a line without showing it: a star per character. Ctrl+V reads the clipboard, as some terminals do not paste here.
export function hidden(label, { stdin, stdout } = process, clipboard = readClipboard) {
  return new Promise((ok, no) => {
    if (!stdin.isTTY) return no(new Error("Run this in a normal terminal window."));
    stdout.write(label);
    let v = "", over = false;
    const end = (f) => { over = true; stdin.off("data", on); stdin.setRawMode(false); stdin.pause(); stdout.write("\n"); f(); };
    const add = (t) => { const x = t.replace(/[^\x21-\x7e]/g, ""); v += x; stdout.write("*".repeat(x.length)); };
    const on = async (chunk) => {
      for (const c of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z_]/g, "")) {
        if (over) return;
        if (c === "\x03") return end(() => no(new Error("Stopped.")));
        if (c === "\x16") { const t = await clipboard(); if (!over) add(t); }
        else if (c === "\r" || c === "\n") { if (v) return end(() => ok(v)); }
        else if (c === "\x7f" || c === "\b") { if (v) { v = v.slice(0, -1); stdout.write("\b \b"); } }
        else add(c);
      }
    };
    stdin.setRawMode(true); stdin.setEncoding("utf8"); stdin.resume(); stdin.on("data", on);
  });
}
const readClipboard = () => new Promise((ok) => {
  const p = spawn("powershell", ["-NoProfile", "-Command", "Get-Clipboard -Raw"], { stdio: ["ignore", "pipe", "ignore"] });
  let o = ""; p.stdout.on("data", (d) => (o += d)); p.on("error", () => ok("")).on("close", () => ok(o));
});

export const openBrowser = (url) => spawn("rundll32", ["url.dll,FileProtocolHandler", url], { stdio: "ignore" });
const copy = (text) => new Promise((ok, no) => {
  const p = spawn("clip", { stdio: ["pipe", "ignore", "ignore"] });
  p.on("error", no).on("close", (n) => (n ? no(new Error("Could not copy the key.")) : ok()));
  p.stdin.end(text);
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log("Gmail key for the PerugiaParty login. What you paste stays hidden.\n");
    const id = (process.argv[2] || (await hidden("Paste the client ID, then press Enter: "))).trim();
    if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id)) throw new Error("That is not a client ID. It ends with .apps.googleusercontent.com");
    console.log("Client ID: OK (project " + id.split("-")[0] + ")");
    const secret = await hidden("Paste the client secret, then press Enter. You see stars: ");
    if (secret.includes("googleusercontent")) throw new Error("That is the client ID again. Paste the client secret, it usually starts with GOCSPX-");
    console.log("\nGoogle opens now. Choose the PerugiaParty Gmail and allow sending email.");
    await copy(await getKey({ id, secret, open: openBrowser }));
    console.log("\nIt worked. The key is on your clipboard. Paste it in your password manager now, as: Gmail refresh token.");
  } catch (e) { console.log("\nStopped: " + e.message); process.exitCode = 1; }
}
