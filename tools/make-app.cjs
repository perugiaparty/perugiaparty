// Matt's approved design (pp-mockups/share/index.html) -> the full homepage with sign-up, ticket and profile: public/home/app-{en,it,er}.html. Used as soon as ACCOUNTS = "on" (src/index.js).
// The admin, crew and scanner examples and all mockup buttons are taken out. Run after make-home.cjs. node tools/make-app.cjs [path to pp-mockups]
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const M = path.resolve(process.argv[2] || path.join(__dirname, "../../pp-mockups")), OUT = path.join(__dirname, "../public/home");
let h = fs.readFileSync(M + "/share/index.html", "utf8");
const cut = (a, b, to = "") => { const i = h.indexOf(a), j = h.indexOf(b, i + 1); if (i < 0 || j < 0) throw Error("cut " + a.slice(0, 60)); h = h.slice(0, i) + to + h.slice(j); };
const all = (re, to, min = 1) => { let n = 0; h = h.replace(re, (...a) => { n++; return typeof to === "function" ? to(...a) : to; }); if (n < min) throw Error("all " + re); };
cut(require(M + "/src/panel.cjs").js.slice(0, 60), "var at=0;");
cut('<dialog id="menu"', '<dialog id="req"', '<div id="pan" hidden><button id="undo" hidden></button><input type="file" id="avf" accept="image/*" hidden aria-label="Profile photo"></div>');
cut("/* direct links: #admin", "/* email screen:");
all(/<button class=(\\?")alt mu\1[^>]*>Mockup: [^<]*<\\?\/button>/g, "");
all(/"Mockup: [^"]*":"[^"]*",?/g, "");
all(/"This is a mockup\. It works on the real site\.":"[^"]*"/g, '"This is coming soon.":"Arriva presto."'); all(/This is a mockup\. It works on the real site\./g, "This is coming soon.");
cut('<div class="mk">', "<script", "");
cut('<section class="pc cwc open"><h3>Crew</h3>', '<section class="pc"><h3>Your events</h3>'); // the crew has its own page and login; a guest never sees this card
all(/else if\(k\[0\]==='a'\)\(k\[1\]==='scan'\?ppScan\(\):ppPanel\(k\[1\]\)\);?/g, "");
all(/Nessuna richiesta\? Richiedi un posto/g, "Nessuna richiesta? Iscriviti"); // the same word as the button
let css = /<style[^>]*>([^]*?)<\/style>/.exec(h)[1]; h = h.replace(/<style[^>]*>[^]*?<\/style>/, "<!--css-->");
const strip = (s) => { let r = "", i = 0; while (i < s.length) { const o = s.indexOf("{", i); if (o < 0) { r += s.slice(i); break; } let d = 1, e = o + 1; while (d && e < s.length) { if (s[e] === "{") d++; else if (s[e] === "}") d--; e++; }
  const sel = s.slice(i, o), body = s.slice(o + 1, e - 1); if (/^\s*@(media|supports)/.test(sel)) { const x = strip(body); if (x.trim()) r += sel + "{" + x + "}"; }
  else if (/^\s*@/.test(sel)) r += sel + "{" + body + "}"; else { let dep = 0, part = "", parts = []; for (const c of sel) { if (c === "(") dep++; if (c === ")") dep--; if (c === "," && !dep) { parts.push(part); part = ""; } else part += c; } parts.push(part);
    const keep = parts.filter((p) => !/#(pan|scn|menu)\b|\.mk\b/.test(p)); if (keep.length) r += keep.join(",") + "{" + body + "}"; } i = e; } return r; };
const files = (s) => s.replace(/data:(image|font|application)\/([a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)/g, (a, k, t, b) => { const buf = Buffer.from(b, "base64"), n = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12) + "." + ({ jpeg: "jpg", "svg+xml": "svg", "font-woff2": "woff2" }[t] || t); if (!fs.existsSync(OUT + "/" + n)) fs.writeFileSync(OUT + "/" + n, buf); return "/home/" + n + "?v=2"; });
css = files(strip(css.replace(/\/\*[^]*?\*\//g, ""))); fs.writeFileSync(OUT + "/app.css", css); const v = crypto.createHash("sha256").update(css).digest("hex").slice(0, 8);
const X = require("./app-texts.cjs"), body = X.body(files(h.slice(h.indexOf("<body"), h.lastIndexOf("</body>"))));
if (/ppPanel=|ppScan=|>Mockup:|This is a mockup|id="scn"|id="menu"/.test(body)) throw Error("mockup left: " + /.{60}(ppPanel=|ppScan=|>Mockup:|This is a mockup|id="scn"|id="menu").{40}/.exec(body)[0]);
for (const l of ["en", "it", "er"]) {
  const head = fs.readFileSync(M + "/seo/head-" + { en: "en", it: "it", er: "erasmus" }[l] + ".html", "utf8").trim().replace(/og-image\.png(\?v=\d+)?/g, "share-" + l + ".jpg"); // one picture per language for shared links
  fs.writeFileSync(OUT + "/app-" + l + ".html", `<!doctype html>
<html lang="${l === "it" ? "it" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#090909">
${head}
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-v2.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="stylesheet" href="/home/app.css?v=${v}">
${X.scripts()}${X.cover}</head>
${body}<script>ppLang(${JSON.stringify(l)})</script></body></html>
`);
}
console.log("app pages", Math.round(body.length / 1024) + " kB, css " + Math.round(css.length / 1024) + " kB");
