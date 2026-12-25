// Matt's approved design (pp-mockups/share/index.html) -> three fixed pages for when no event is open: public/home/{en,it,er}.html, with the pictures and the script next to them.
// No example event, no example people, no panels. node tools/make-home.cjs [path to pp-mockups]
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const M = path.resolve(process.argv[2] || path.join(__dirname, "../../pp-mockups")), OUT = path.join(__dirname, "../public/home"), TMP = path.resolve(process.argv[3] || require("os").tmpdir());
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", IG = "https://www.instagram.com/perugiaparty/";
const src = fs.readFileSync(M + "/share/index.html", "utf8");
const inPage = (IG) => {
  const W = document.querySelector("iframe").contentWindow, D = W.document, all = {};
  const T = { en: { f: "Follow us", a: "Follow @perugiaparty", n: "We announce the theme and date on Instagram.", x: "Italiano" }, it: { f: "Seguici", a: "Segui @perugiaparty", n: "Annunciamo tema e data su Instagram.", x: "English" } }; T.er = T.en;
  W.ppHome("none");
  for (const l of ["en", "it", "er"]) {
    W.ppLang(l); const t = T[l], b = D.createElement("div"); let el = D.body.firstElementChild;
    for (; el && el.tagName !== "DIALOG"; el = el.nextElementSibling) if (!/SCRIPT|STYLE/.test(el.tagName)) b.append(el.cloneNode(true));
    const $ = (s) => [...b.querySelectorAll(s)], out = (s) => $(s).forEach((x) => x.remove());
    out(".open,.av,.soonc,.mk,.fx-sw,[data-prof],.event-status"); out(l === "er" ? ".ner" : ".er");
    const link = (x, words) => { const a = D.createElement("a"); a.className = x.className; a.setAttribute("data-notify", ""); a.href = IG; a.target = "_blank"; a.rel = "noopener"; a.textContent = words; x.replaceWith(a); };
    $("button[data-notify]").forEach((x) => link(x, x.closest(".top") ? t.f : t.a));
    $(".nl1").forEach((x) => (x.textContent = t.n));
    $("form.nl").forEach((x) => { x.className = "btn lt none cta nx"; link(x, t.a); });
    $("[data-page]").forEach((x) => { x.setAttribute("href", { privacy: "/privacy", terms: l === "it" ? "/termini" : "/terms", rules: l === "it" ? "/termini" : "/terms" }[x.dataset.page]); x.removeAttribute("data-page"); });
    $(".foot").forEach((f) => { const add = (h, w, g) => { const a = D.createElement("a"); a.href = h; a.textContent = w; if (g) a.hreflang = g; f.append(a); }; add(l === "it" ? "/" : "/italian", t.x, l === "it" ? "en" : "it"); if (l !== "er") add("/erasmus", "Erasmus"); });
    $("[role=link]").forEach((x) => { x.removeAttribute("role"); x.removeAttribute("tabindex"); });
    all[l] = b.innerHTML;
  }
  document.title = "done"; const p = document.createElement("pre"); p.id = "out"; p.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(all)))); document.body.replaceChildren(p);
};
const f = path.join(TMP, "make-home.html"), j = (x) => JSON.stringify(x).replace(/<\//g, "<\\/");
fs.writeFileSync(f, `<!doctype html><meta charset=utf-8><body><iframe style="width:1440px;height:900px"></iframe><script>const f=document.querySelector("iframe");f.onload=()=>setTimeout(()=>(${inPage})(${j(IG)}),300);f.srcdoc=${j(src)}</script>`);
const dom = execFileSync(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--user-data-dir=" + path.join(TMP, "make-home-edge"), "--virtual-time-budget=9000", "--dump-dom", "file:///" + f.replace(/\\/g, "/")], { maxBuffer: 1e8, timeout: 60000 }).toString();
fs.unlinkSync(f);
const got = /<pre id="out">([^<]+)</.exec(dom); if (!got) throw Error("no pages: " + dom.slice(-300));
const pages = JSON.parse(Buffer.from(got[1], "base64").toString("utf8"));

fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const names = {}, files = (s) => s.replace(/data:(image|font|application)\/([a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)/g, (a, k, t, b) => {
  const buf = Buffer.from(b, "base64"), n = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12) + "." + ({ jpeg: "jpg", "svg+xml": "svg", "font-woff2": "woff2" }[t] || t);
  if (!names[n]) { names[n] = buf.length; fs.writeFileSync(OUT + "/" + n, buf); } return "/home/" + n + "?v=2"; });
// the look: without the rules that only belong to the panels
let css = [...src.matchAll(/<style[^>]*>([^]*?)<\/style>/g)].map((m) => m[1]).slice(0, 1).join("\n").replace(/\/\*[^]*?\*\//g, "");
const strip = (s) => { let r = "", i = 0; while (i < s.length) { const o = s.indexOf("{", i); if (o < 0) { r += s.slice(i); break; } let d = 1, e = o + 1; while (d && e < s.length) { if (s[e] === "{") d++; else if (s[e] === "}") d--; e++; }
  const sel = s.slice(i, o), body = s.slice(o + 1, e - 1); if (/^\s*@(media|supports)/.test(sel)) { const x = strip(body); if (x.trim()) r += sel + "{" + x + "}"; }
  else if (/^\s*@/.test(sel)) r += sel + "{" + body + "}"; else { let dep = 0, part = "", parts = []; for (const c of sel) { if (c === "(") dep++; if (c === ")") dep--; if (c === "," && !dep) { parts.push(part); part = ""; } else part += c; } parts.push(part);
    const keep = parts.filter((p) => !/#(pan|scn|menu|req|view|prof|doc|notify|undo)\b|\.mk\b/.test(p)); if (keep.length) r += keep.join(",") + "{" + body + "}"; } i = e; } return r; };
css = files(strip(css)) + "\nbody .edition-info p.nl1.nl1{white-space:normal + "\n/* phone: the big buttons never get wider than the screen */\n.hero-actions{max-width:100%}@media(max-width:699px){body .hero-actions .none.cta.cta.cta[data-notify],body .rcp .rx .none.cta.cta.cta[data-notify],body .ask.endm .et .none.cta.cta.cta[data-notify],body .edition-info a.btn.nx.nx.nx{min-width:0;max-width:100%;padding:0 12px;font-size:min(calc(28*var(--px,1px)),7.2vw)} .story.k2>img{aspect-ratio:375/301}}/* 1.3 times bigger, computer */@media(min-width:700px){body .rcp .rx .none.cta.cta.cta[data-notify]{min-height:calc(94*var(--px,1px));padding:0 calc(57*var(--px,1px));font-size:calc(36.4*var(--px,1px))}body .edition-info a.btn.nx.nx.nx{min-height:calc(84.5*var(--px,1px));height:auto;padding:0 calc(47*var(--px,1px));font-size:calc(33.8*var(--px,1px))}}\n";max-width:none}body .edition-info a.btn.nx.nx.nx{display:inline-flex;align-items:center;justify-content:center;width:auto;min-height:max(calc(64*var(--px,1px)),52px);margin-top:calc(24*var(--px,1px));padding:0 calc(36*var(--px,1px));border-radius:calc(4*var(--px,1px));background:#fff;color:#111;font:400 max(calc(26*var(--px,1px)),18px)/1 var(--d);letter-spacing:.02em;text-transform:uppercase}@media(hover:hover){body .edition-info a.btn.nx.nx.nx:hover{background:#111;color:#fff}}@media(max-width:799px){body .edition-info a.btn.nx.nx.nx{width:100%}}";
fs.writeFileSync(OUT + "/home.css", css);
// the map comes from the same source as the design
const ex = fs.readFileSync(M + "/src/extra.js", "utf8"), a = ex.indexOf("var M=$('mapb')"), z = ex.indexOf("})();", a); if (a < 0 || z < 0) throw Error("map");
fs.writeFileSync(OUT + "/home.js", fs.readFileSync(path.join(__dirname, "home.src.js"), "utf8").replace("/*MAP*/", () => ex.slice(a, z)));
const v = crypto.createHash("sha256").update(css + fs.readFileSync(OUT + "/home.js")).digest("hex").slice(0, 8);
for (const [l, body] of Object.entries(pages)) {
  let head = fs.readFileSync(M + "/seo/head-" + { en: "en", it: "it", er: "erasmus" }[l] + ".html", "utf8"), b = files(body);
  if (l === "it") b = b.replace(/ hreflang="it"/g, ' hreflang="en"');
  if (/marta|valentin|mockup|00€|data-req|ppGo|data:image\/(?!svg)/i.test(b)) throw Error(l + " still has an example: " + /.{60}(marta|valentin|mockup|00€|data-req|ppGo).{60}/i.exec(b));
  // until the email accounts are on, the ticket page works as it always did
  const was = l === "it" ? /<p>Il biglietto è nella tua email[^]*?<\/p>/ : /<p>Your ticket is in your email[^]*?<\/p>/, now = l === "it" ? '<p>Vai al <a href="/biglietto">login biglietti</a>. I biglietti sono personali: niente trasferimenti né rimborsi. Se annulliamo noi, ti contattiamo direttamente.</p>' : '<p>Go to <a href="/ticket">Ticket login</a>. Tickets are personal and can’t be transferred or refunded. If we cancel, we contact you directly.</p>';
  if (!was.test(b) && /data-show|href="#"/.test(b)) throw Error(l + " ticket answer: " + (/.{0,40}(Lost my|Ho perso|Perso)[^]{0,400}/.exec(b) || [""])[0]); b = b.replace(was, now);
  const txt = JSON.stringify(now.replace(/<[^>]+>/g, "")).slice(1, -1), ld = l === "it" ? /Il biglietto è nella tua email[^"]*/ : /Your ticket is in your email[^"]*/; head = head.replace(ld, () => txt).replace(/ (Sign up|Iscriviti), 18\+/g, " 18+");
  fs.writeFileSync(OUT + "/" + l + ".html", `<!doctype html>
<html lang="${l === "it" ? "it" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#090909">
${head.trim()}
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-v2.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/home/home.css?v=${v}"><script src="/home/home.js?v=${v}" defer></script></head>
<body data-state="none" data-v="none" data-l="${l}">${b.trim()}</body></html>
`);
}
console.log(Object.keys(pages).join(" "), Object.keys(names).length + " files", Math.round(Object.values(names).reduce((x, y) => x + y, 0) / 1024) + " kB, css " + Math.round(css.length / 1024) + " kB");
