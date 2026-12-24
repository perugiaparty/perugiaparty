// The website as it was on 24 December 2026 (commit 3ee1a2c), every page with its own pictures and fonts, in public/old. Only opens with the preview key (src/old.js). node tools/make-old.cjs
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const R = path.join(__dirname, ".."), OUT = R + "/public/old", C = "3ee1a2c", git = (...a) => execFileSync("git", ["-C", R, ...a], { maxBuffer: 1e8 });
fs.rmSync(OUT, { recursive: true, force: true });
const list = git("ls-tree", "-r", "--name-only", C, "public").toString().trim().split("\n").map((f) => f.slice(7)).filter((f) => !/^(m-|_headers|robots|sw\.js)/.test(f));
const tops = [...new Set(list.map((f) => f.split("/")[0]))].concat("ticket", "biglietto", "erasmus", "italian", "pr", "door", "crew", "photos", "privacy", "terms", "termini").map((x) => x.replace(/[.]/g, "\\."));
const re = new RegExp("([\"'(`=])/(" + tops.sort((a, b) => b.length - a.length).join("|") + ")(?=[/?#\"')`])", "g");
// past events as the page showed them, newest first
const nights = [["Sinterklaas ’26"], ["Halcoween ’26"], ["Alcoholiday ’26"], ["The Final Night ’26"], ["Koningsdag ’26"]];
const cards = (it) => nights.map(([t], i) => `<a class="night n${(i % 3) + 1}" href="https://www.instagram.com/perugiaparty/" target="_blank" rel="noopener"><p class="when">${it ? (i ? "Edizione passata" : "Ultima edizione") : i ? "Past edition" : "Last edition"}</p><div><h3>${t}</h3></div></a>`).join("");
for (const f of list) {
  let b = git("show", C + ":public/" + f), to = OUT + "/" + (f === "index.html" ? "home.html" : f); fs.mkdirSync(path.dirname(to), { recursive: true });
  if (/\.(html|css|js)$/.test(f) && !f.startsWith("vendor/")) {
    let s = b.toString("utf8").replace(re, (a, q, t) => q + "/old/" + t).replace(/(href=["'])\/(?=["'#])/g, "$1/old/home");
    if (/^(index|italian|erasmus)\.html$/.test(f)) { const n = s.length; s = s.replace(/(<[a-z]+[^>]*id="nights-track"[^>]*>)[^]*?(<\/div>\s*<\/div>|<\/div>)/, (a, o, e) => o + cards(f === "italian.html") + e).replace(/<html /, "<html data-closed "); if (s.length === n) throw Error("nights " + f); }
    if (/\.html$/.test(f)) s = s.replace(/<meta name="robots"[^>]*>/g, "").replace(/<link rel="(canonical|alternate|manifest)"[^>]*>/g, "").replace("<head>", '<head><meta name="robots" content="noindex">');
    b = Buffer.from(s);
  }
  fs.writeFileSync(to, b);
}
const P = [["home", "Homepage"], ["italian", "Italian homepage"], ["erasmus", "Erasmus page"], ["soon", "Back soon page"], ["ticket", "Ticket"], ["biglietto", "Ticket in Italian"], ["pr", "PR page"], ["photos", "Photos"], ["crew", "Crew"], ["door", "Door"], ["privacy", "Privacy"], ["terms", "Terms"], ["termini", "Terms in Italian"], ["404", "Page not found"]];
for (const [p] of P) if (!fs.existsSync(OUT + "/" + p + ".html")) throw Error(p);
fs.writeFileSync(OUT + "/index.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Old website | PerugiaParty</title><link rel="icon" href="/favicon-v2.png">
<style>body{margin:0;background:#090909;color:#fff;font:18px/1.5 Arial,sans-serif}main{max-width:720px;margin:0 auto;padding:56px 24px}h1{font-size:34px;line-height:1.15;margin:0 0 8px}p{margin:0 0 32px;color:#ccc}a{display:block;padding:16px 0;border-top:1px solid #333;color:#fff;text-decoration:none}a:hover,a:focus-visible{color:#ff5a50}</style></head>
<body><main><h1>Old website</h1><p>Every page as it was on 24 December 2026. Only to look at: buttons and forms do nothing.</p>${P.map(([p, n]) => `<a href="/old/${p}">${n}</a>`).join("")}</main></body></html>`);
console.log(list.length + 1, "files");
