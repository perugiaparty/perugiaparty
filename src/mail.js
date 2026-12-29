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

const M = {
  en: { sub: "Your PerugiaParty verification code", t: "Your code", l: "Type this code on perugiaparty.com. It works for 10 minutes.", f: "Didn't ask for this code? You can ignore this email. Never share the code with anyone.",
    psub: "Your PerugiaParty password was changed", pt: "Password changed", pl: "The password of your PerugiaParty profile was just changed. All other devices are logged out.", pf: "Was this not you? Log in with a code on perugiaparty.com and set a new password." },
  it: { sub: "Il tuo codice di verifica PerugiaParty", t: "Il tuo codice", l: "Scrivi questo codice su perugiaparty.com. Vale 10 minuti.", f: "Non hai chiesto tu questo codice? Puoi ignorare questa email. Non condividere il codice con nessuno.",
    psub: "La password PerugiaParty è stata cambiata", pt: "Password cambiata", pl: "La password del tuo profilo PerugiaParty è appena stata cambiata. Gli altri dispositivi sono stati scollegati.", pf: "Non sei stato tu? Entra con un codice su perugiaparty.com e scegli una nuova password." },
};
const shell = (title, mid, foot, lang) => `<!doctype html><html lang="${lang}"><body style="margin:0;padding:0;background:#f4ead7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4ead7"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#b90000;border-radius:18px"><tr><td align="center" style="padding:24px 16px 18px"><img src="https://perugiaparty.com/brand/wordmark-2.png" width="170" alt="PerugiaParty" style="display:block;border:0;color:#ffffff;font:bold 22px Arial,sans-serif"></td></tr><tr><td style="padding:0 14px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fffdfa;border-radius:16px"><tr><td align="center" style="padding:26px 20px;font-family:Arial,sans-serif;color:#141210"><div style="font-size:22px;font-weight:bold">${title}</div>${mid}<div style="font-size:14px;line-height:1.5;color:#6b5f52;padding-top:14px">${foot}</div></td></tr></table></td></tr></table></td></tr></table></body></html>`;

export function codeMail(code, lang) {
  const m = M[lang] || M.en;
  return { subject: m.sub, text: `${m.t}: ${code}\n\n${m.l}\n\n${m.f}\n\nPerugiaParty\n`,
    html: shell(m.t, `<div style="margin:16px 0;padding:14px 0;background:#fcf8f1;border:1px solid #efe7da;border-radius:14px;font-size:36px;font-weight:bold;letter-spacing:4px">${code}</div><div style="font-size:16px;line-height:1.5">${m.l}</div>`, m.f, m === M.it ? "it" : "en") };
}
export function passwordMail(lang) {
  const m = M[lang] || M.en;
  return { subject: m.psub, text: `${m.pl}\n\n${m.pf}\n\nPerugiaParty\n`, html: shell(m.pt, `<div style="font-size:16px;line-height:1.5;padding-top:12px">${m.pl}</div>`, m.pf, m === M.it ? "it" : "en") };
}
