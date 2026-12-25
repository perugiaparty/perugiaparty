// The website on this computer with an empty database: http://localhost:8797. EVENT=open|soon|full also makes an invented event with invented guests.
import fs from "node:fs";
process.env.TOOLS ||= new URL("../../tools", import.meta.url).pathname.slice(1);
const { boot } = await import("../tests/launch.test.mjs"); const { DB } = await boot(8797), E = process.env.EVENT;
const run = (q, ...b) => DB.prepare(q).bind(...b).run();
await run(fs.readFileSync(new URL("../migrations/0000_updates_list.sql", import.meta.url), "utf8").replace(/--.*$/gm, "").trim().replace(/;$/, ""));
if (E) {
  await run("UPDATE event SET published = 1, splash = 0, requests_open = ?, name = 'Example Night', tag = 'EXAMPLE', starts_at = ?, date_label = 'example date', doors = '22:00', price_early = 11, turnstile_site_key = NULL, turnstile_secret = NULL, location = 'Via Esempio 1, Perugia', iban = 'IT00X0000000000000000000000', beneficiary = 'Example Name' WHERE id = 1", E === "soon" ? 0 : 1, new Date(Date.now() + 20 * 864e5).toISOString());
  const st = [["requested", 0], ["requested", 1], ["waitlist", 1], ["approved", 1], ["paid", 1], ["declined", 1], ["removed", 1], ["released", 1]];
  for (const [i, [s, v]] of st.entries()) { const t = String(i).padStart(2, "0").repeat(12); await run("INSERT INTO guests (token, code, event, name, ig, status, created_at, approved_at, price, ticket, verified, vcode, lang) VALUES (?, ?, 'EXAMPLE', 'Example Guest', ?, ?, ?, ?, 11, 'early', ?, ?, 'en')", t, "EX-" + (1000 + i), "example.guest" + i, s, Date.now(), Date.now(), v, "EXAMPLE-" + i); console.log(s, v, "/ticket.html?t=" + t); }
}
console.log("http://localhost:8797"); setInterval(() => {}, 1e6);
