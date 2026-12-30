// Sends mail through the PerugiaParty Gmail (Gmail API, gmail.send scope only).
// Secrets: GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN. Setting: GMAIL_FROM.
const b64 = (s) => { let o = ""; for (const b of new TextEncoder().encode(s)) o += String.fromCharCode(b); return btoa(o); };
const lines = (s) => s.replace(/.{76}/g, "$&\r\n");

let cached = null; // access token, in memory only
async function accessToken(env) {
  if (cached && cached.until > Date.now() && cached.id === env.GMAIL_CLIENT_ID) return cached.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token" }),
  });
  if (!r.ok) throw new Error("google token " + r.status); // status only: the body can hold details we never log
  const d = await r.json();
  cached = { token: d.access_token, id: env.GMAIL_CLIENT_ID, until: Date.now() + Math.max(0, (Number(d.expires_in) || 0) - 120) * 1000 };
  return cached.token;
}

export const mailReady = (env) => !!(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN && env.GMAIL_FROM);

// pictures: [{ id, data }], base64 in lines, the kind follows from the first letters. They travel inside the email (<img src="cid:id">), so nothing has to load from a website.
const KIND = { iVBO: "png", R0lG: "gif", "/9j/": "jpeg" }, BOX = "inPerugiaPartyPictures";
const url64 = (s) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_"); // plain ASCII only
const part = (p) => { const t = KIND[p.data.slice(0, 4)] || "jpeg", f = `${p.id}.${t === "jpeg" ? "jpg" : t}`; return `--${BOX}\r\nContent-Type: image/${t}; name="${f}"\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <${p.id}>\r\nContent-Disposition: inline; filename="${f}"\r\n\r\n${p.data}\r\n`; };
// Most pictures are the same for everyone, so they are packed once and then reused: that keeps news to 20 people light.
let pack = { key: "", s: "" };
function packed(pictures) {
  const key = pictures.map((p) => p.id + p.data.length + p.data.slice(-60)).join("|");
  if (pack.key !== key) pack = { key, s: url64(pictures.map(part).join("") + `--${BOX}--\r\n`).replace(/=+$/, "") };
  return pack.s;
}
// own: a picture of one person only, such as the QR code of a ticket. It never goes into the pack, so it can never end up in the email of someone else.
export async function sendMail(env, to, { subject, text, html, headers = [], pictures = [] }) {
  const cut = "pp" + crypto.randomUUID().replace(/-/g, "");
  const raw = [
    `From: PerugiaParty <${env.GMAIL_FROM}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64(subject)}?=`,
    ...headers, "MIME-Version: 1.0", "Auto-Submitted: auto-generated",
    ...(pictures.length ? [`Content-Type: multipart/related; type="multipart/alternative"; boundary="${BOX}"`, "", `--${BOX}`] : []),
    `Content-Type: multipart/alternative; boundary="${cut}"`, "",
    `--${cut}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", lines(b64(text)),
    `--${cut}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", lines(b64(html)),
    `--${cut}--`, "",
  ].join("\r\n") + pictures.filter((p) => p.own).map(part).join("");
  // the first part is filled up with spaces to a multiple of three, so the two packed parts fit together
  const body = pictures.length ? url64(raw.slice(0, -2) + " ".repeat((3 - raw.length % 3) % 3) + "\r\n") + packed(pictures.filter((p) => !p.own)) : url64(raw).replace(/=+$/, "");
  const send = async () => fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", signal: AbortSignal.timeout(25000),
    headers: { authorization: "Bearer " + (await accessToken(env)), "content-type": "application/json" },
    body: `{"raw":"${body}"}`,
  });
  let r = await send();
  if (r.status === 401) { cached = null; r = await send(); }
  if (!r.ok) throw new Error("gmail send " + r.status);
}
