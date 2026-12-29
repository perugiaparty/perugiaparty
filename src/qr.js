// The QR code of a ticket, as a small picture that travels inside the ticket email.
import qrcode from "./qr-lib.js";

export const PANEL_URL = "https://claude.ai/artifact/9c9SN73G39oNZDCugxh9fx"; // Matt's admin panel, private
export const qrText = (code) => `${PANEL_URL}#${code}`; // the ticket on the site and the one in the email are the same

const TABLE = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = (b) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (name, data) => {
  const b = new Uint8Array(data.length + 12), v = new DataView(b.buffer);
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = name.charCodeAt(i);
  b.set(data, 8); v.setUint32(data.length + 8, crc(b.subarray(4, data.length + 8))); return b;
};
// black on white, with the empty edge of 4 blocks that a scanner needs. Gives base64 in lines, ready for an email
export async function qrPicture(text, px = 10, edge = 4) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), size = (n + 2 * edge) * px, wide = Math.ceil(size / 8) + 1, rows = new Uint8Array(wide * size).fill(255);
  for (let y = 0; y < size; y++) rows[y * wide] = 0; // no filter
  for (let r = 0; r < n; r++) {
    const at = (r + edge) * px * wide, one = rows.subarray(at, at + wide);
    for (let c = 0; c < n; c++) if (q.isDark(r, c)) for (let x = (c + edge) * px, end = x + px; x < end; x++) one[1 + (x >> 3)] &= ~(128 >> (x & 7));
    for (let k = 1; k < px; k++) rows.copyWithin(at + k * wide, at, at + wide);
  }
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, size); v.setUint32(4, size); head[8] = 1; // 1 bit, grey
  const data = new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  let s = ""; for (const part of [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", head), chunk("IDAT", data), chunk("IEND", new Uint8Array(0))]) for (const x of part) s += String.fromCharCode(x);
  return btoa(s).replace(/.{76}/g, "$&\r\n");
}
