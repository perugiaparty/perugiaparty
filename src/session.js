// Login keys live in a cookie that scripts on the page cannot read and other websites cannot use.
const all = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
export const newKey = () => all(32);
export async function sha(text) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, "0")).join(""); }
// Who someone is on a guest list: their Instagram, or without one a made-up name that no real Instagram can have ("~") and that says nothing about their ticket
export async function whoKey(ig, token) { const h = String(ig || "").trim().replace(/^@+/, "").toLowerCase(); return h ? "@" + h : "@~" + (await sha("who|" + token)).slice(0, 20); }
export const showIg = (ig) => (/^@~/.test(String(ig || "")) ? "" : ig);
export function cookie(req, name) { const m = new RegExp("(?:^|; ?)" + name + "=([^;]+)").exec(req.headers.get("cookie") || ""); return m ? m[1] : ""; }
export function withCookie(res, name, value, seconds) { res.headers.append("set-cookie", `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.max(0, Math.floor(seconds))}`); return res; }
// a cookie travels by itself, so with a cookie the request must come from our own page. Browsers always say where a POST comes from
export function fromHere(req, strict) { const o = req.headers.get("origin"); return o ? o === new URL(req.url).origin : !strict; }
