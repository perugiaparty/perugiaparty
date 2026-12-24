// Text that someone typed never becomes part of a page. Hostile text in every field, in a real browser, on every page that shows it. TOOLS=... node tests/typed.browser.mjs
import { execFile } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { start } from "../tools/test-site.mjs";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", HERE = path.dirname(fileURLToPath(import.meta.url)), PORT = 8814, CREW = "k".repeat(32);
const BAD = `<img src=x onerror="top.HIT=(top.HIT||0)+1">'"><b id=pwn>x`, T = { requested: "r2".repeat(12), waitlist: "w2".repeat(12), approved: "a2".repeat(12), paid: "p2".repeat(12), in: "n2".repeat(12), declined: "d2".repeat(12), removed: "m2".repeat(12) };
const script = async (T, CREW) => {
  const L = [], w = (n) => new Promise((r) => setTimeout(r, n)), one = async (name, url, set, more) => {
    for (const [k, v] of Object.entries(set)) localStorage.setItem(k, v);
    const f = document.createElement("iframe"); f.style.cssText = "border:0;width:390px;height:844px"; document.body.append(f); f.src = url; let d, t = "";
    for (let i = 0; i < 40; i++) { await w(100); try { d = f.contentDocument; t = d.body.innerText; if (d.readyState === "complete" && t.includes("onerror")) break; } catch {} }
    if (more) await more(d); await w(300); t = d.body.innerText; const seen = t.includes("onerror"), bad = window.HIT || d.querySelector("#pwn, img[src=x]");
    L.push((bad ? "FAIL " : "ok ") + name + (bad ? " runs or shows typed HTML" : seen ? " shows it as plain text" : " does not show it")); if (seen) L.seen = (L.seen || 0) + 1; f.remove(); window.HIT = 0; };
  try {
    await Promise.all(Object.entries(T).flatMap(([s, t]) => [["ticket", "en"], ["biglietto", "it"]].map(([p]) => one(p + " " + s, `/${p}.html?t=${t}`, {}))));
    await Promise.all(Object.entries(T).map(([s, t]) => one("new site " + s, "/?x=" + s + "#t." + t, {})));
    await one("pr page", "/pr.html", { pp_token: T.approved }); await one("pr page, paid", "/pr.html", { pp_token: T.paid });
    await one("crew", "/crew.html", { pp_crew_dev: CREW }, async (d) => { for (const b of [...d.querySelectorAll("#tabs button")]) { b.click(); await w(250); for (const x of d.querySelectorAll("#view details")) x.open = true; if (d.querySelector("#pwn, img[src=x]")) window.HIT = 1; if (d.body.innerText.includes("onerror")) L.crew = 1; } });
    L.push((L.seen > 5 ? "ok " : "FAIL ") + "the hostile text really was on " + (L.seen || 0) + " pages"); L.push((L.crew ? "ok " : "FAIL ") + "and on the crew page");
  } catch (e) { L.push("FAIL stopped " + e.message); }
  await fetch("/test/result", { method: "POST", body: JSON.stringify([...L]) });
};
let done; const got = new Promise((r) => { done = r; });
const s = await start({ port: PORT, quiet: true, extra: { page: `<!doctype html><meta charset=utf-8><body><script>(${script})(${JSON.stringify(T)},"${CREW}")</script>`, result: done } }), run = (q, ...a) => s.DB.prepare(q).bind(...a).run();
for (const q of fs.readFileSync(path.join(HERE, "crew.schema.sql"), "utf8").replace(/--.*$/gm, "").split(";")) if (q.trim()) await run(q);
await run("UPDATE event SET requests_open = 1, pr_on = 1, pr_need = 5, pr_off = 10");
for (const [st, t] of Object.entries(T)) await run("INSERT INTO guests (token, code, event, name, ig, phone, note, status, ticket, price, created_at, vcode, removed_reason, price_note, invited_by) VALUES (?1, ?2, 'TEST', ?3, ?4, ?3, ?3, ?5, 'early', 10, 1, ?2, ?3, ?3, ?6)", t, "PP-TEST-" + t.slice(0, 2).toUpperCase() + "XX", BAD, "@bad." + st, st, st === "approved" ? null : "@bad.approved");
await run("INSERT INTO pr (event, name, ig, slug, status, bring, who) VALUES ('TEST', ?1, '@bad.approved', 'x', 'ok', ?1, ?1)", BAD); await run("INSERT INTO pr (event, name, ig, status, bring, who) VALUES ('TEST', ?1, '@bad.requested', 'asked', ?1, ?1)", BAD);
await run("INSERT INTO crew (id, name, user, lead) VALUES (1, ?, 'x', 1)", BAD); await run("INSERT INTO crew_party (crew_id, event, role, arrive, going) VALUES (1, 'TEST', ?1, ?1, 'yes')", BAD); await run("INSERT INTO crew_sess (token, crew_id, event, expires) VALUES (?, 1, 'TEST', 9e15)", CREW);
for (const q of ["crew_need (event, item, qty, shop, cat, owner, created_by) VALUES ('TEST', ?1, ?1, ?1, ?1, 1, 1)", "crew_need (event, kind, phase, item, created_by) VALUES ('TEST', 'todo', 'prep', ?1, 1)", "crew_news (event, body, author, pushed) VALUES ('TEST', ?1, ?1, 1)", "crew_risk (event, risk, plan) VALUES ('TEST', ?1, ?1)", "crew_decision (event, body, author) VALUES ('TEST', ?1, ?1)", "crew_shift (event, crew_id, role, start) VALUES ('TEST', 1, ?1, '21:00')", "crew_spend (event, crew_id, item, amount, cat, shop) VALUES ('TEST', 1, ?1, 5, ?1, ?1)", "crew_note (crew_id, body) VALUES (1, ?1)", "crew_retro (crew_id, event, good, bad, change) VALUES (1, 'TEST', ?1, ?1, ?1)", "plan (id, name, venue, venue_note, shared, doors) VALUES (1, ?1, ?1, ?1, 1, ?1)", "plan_job (plan_id, title, who, note, done_by) VALUES (1, ?1, ?1, ?1, ?1)"]) await run("INSERT INTO " + q, BAD);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-")), e = execFile(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--user-data-dir=" + dir, "--window-size=1366,900", "--remote-debugging-port=0", `http://localhost:${PORT}/test/run`], () => {});
const L = await Promise.race([got, new Promise((r) => setTimeout(() => r(["FAIL no answer in 60 s"]), 6e4))]); e.kill(); await s.mf.dispose().catch(() => {});
for (const l of L) if (!l.startsWith("ok") || process.argv.includes("-v")) console.log(l); console.log(L.filter((l) => l.startsWith("ok")).length + " ok, " + L.filter((l) => !l.startsWith("ok")).length + " fail"); process.exit(L.some((l) => !l.startsWith("ok")) ? 1 : 0);
