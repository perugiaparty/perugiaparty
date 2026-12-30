// Changes on top of the mockup, by Matt on 25 Dec 2026: Italian wording, the terms, and what makes the page open faster. Used by make-app.cjs
const fs = require("fs"), path = require("path");
const legal = (k) => {
  const p = fs.readFileSync(path.join(__dirname, "../public", k + ".html"), "utf8"), d = /<p class="k">([^<]*)<\/p>/.exec(p)[1], x = /<section class="legal"[^>]*>([^]*?)<\/section>/.exec(p)[1];
  return '<p class="up">' + d + "</p>" + x.replace(/<h2[^>]*>[^]*?<\/h2>/g, "").replace(/<a [^>]*>([^]*?)<\/a>/g, "$1").trim();
};
exports.legal = legal;
exports.body = (h) => {
  const one = (a, b, min = 1) => { const n = h.split(a).length - 1; if (n < min) throw Error("text " + n + " " + a.slice(0, 80)); h = h.split(a).join(b); };
  one('"new theme":"nuovo tema"', '"new theme":"un nuovo tema"'); one('"Themed student events in Perugia":"Eventi universitari a tema a Perugia"', '"Themed student events in Perugia":"Eventi a tema a Perugia, a prezzo studenti"');
  one('"1€ indietro per ogni amico"', '"Ti ridiamo 1€ per ogni amico"'); one('"1€ indietro"', '"Ti ridiamo 1€"'); one('"10€ indietro"', '"Ti ridiamo 10€"'); one("Finora 3€ indietro. Altri", "Finora ti ridiamo 3€. Altri");
  for (const [k, t] of [["terms", "Terms"], ["termini", "Termini"], ["privacy", "Privacy"]]) { // the pop-ups show exactly the text of the real pages
    const re = new RegExp('"' + k + '":\\{"t":"' + t + '","h":"(?:[^"\\\\]|\\\\.)*"\\}'); if (!re.test(h)) throw Error("legal " + k); h = h.replace(re, () => '"' + k + '":' + JSON.stringify({ t, h: legal(k) }).replace(/<\//g, "<\\/"));
  }
  // the email field answers at once, the spam check and the email go on behind it. Only when something is wrong the field comes back (Matt, 29 Dec 2026)
  one("var bt=F.querySelector('button[type=submit]');if(bt.disabled)return;bt.disabled=true;m.textContent=it?'Un momento…':'One moment…';window.ppMail(i.value.trim(),it?'it':'en',slot(F)).then(function(r){bt.disabled=false;if(r.ok)return done(1);", "if(F.classList.contains('ok'))return;var back=function(){F.classList.remove('ok','dn');m.textContent=''},h=slot(F),bt=F.querySelector('button[type=submit]');if(bt.disabled)return;if(shut())done(1,1);else{bt.disabled=true;m.textContent=it?'Un momento…':'One moment…'}window.ppMail(i.value.trim(),it?'it':'en',h,function(){back();m.textContent=it?'Manca solo un tocco qui sopra.':'Just one tap above.';F.scrollIntoView({block:'center'})}).then(function(r){bt.disabled=false;if(r.ok){var on=F.classList.contains('ok');if(!on||r.open===F.classList.contains('dn'))done(1,r.open===false);return}back();");
  // without an open event there is nothing to confirm: they are on the list at once, the first invitation confirms (Matt, 30 Dec 2026)
  one("function done(real){m.textContent='';", "function done(real,list){m.textContent='';F.classList.toggle('dn',!!list);"); one("var g=D.createElement('span');g.append(two(", "var g=D.createElement('span');if(list){g.append(two('span','We email ','Scriviamo a '),a,two('span',' when the next theme is out.',' quando esce il prossimo tema.'));m.append(two('b','You’re on the list','Sei in lista'),g);F.classList.add('ok');return}g.append(two("); one("function slot(f){", "$('nl-e').addEventListener('focus',function(){if(window.ppWarm&&shut())ppWarm(slot(D.querySelector('.nl')),D.body.dataset.l==='it'?'it':'en')});\nfunction slot(f){");
  one("two('span','We sent it to ','L’abbiamo mandata a ')", "two('span','It’s on its way to ','Sta arrivando a ')");
  one("Scopri il prossimo tema e la data in anteprima. È una demo: non viene inviata alcuna email.", "Scopri per primo il prossimo tema e la data."); one("È una conferma dimostrativa. Nessun dato è stato salvato o inviato.", "Ti scriviamo quando esce il prossimo tema."); one('"Sei nella lista"', '"Sei in lista"');
  one('script[src="/live.js"]', 'script[src^="/live.js"]');
  let n = 0; h = h.replace(/<img (?![^>]*(?:loading=|\\"))([^>]*)>/g, (a, x) => ++n === 1 ? a : n === 2 ? '<img fetchpriority="high" ' + x + ">" : '<img loading="lazy" decoding="async" ' + x + ">"); // 1 logo, 2 the big photo, the rest only when they come near
  return h;
};
const v = (f) => require("crypto").createHash("sha256").update(fs.readFileSync(path.join(__dirname, "../public", f), "utf8").replace(/\r\n/g, "\n")).digest("hex").slice(0, 8);
exports.version = v;
exports.scripts = () => `<script src="/updates.js?v=${v("updates.js")}" defer></script><script src="/vendor/qrcode.js" defer></script><script src="/live.js?v=${v("live.js")}" defer></script>`;
// a link from an email opens its own screen: hide the homepage from the first moment, at most 8 seconds
exports.cover = '<style>.nl.ok .hc,.nl.ok .hc div{display:block}.nl.ok .hc{margin:0}body[data-l="it"] .hero-headline>span{font-size:.93em}html.cov{background:#b80000}html.cov body>:not(dialog){visibility:hidden!important}html.cov::after{content:"";position:fixed;left:50%;top:50%;width:38px;height:38px;margin:-19px;border:4px solid rgba(255,255,255,.35);border-top-color:#fff;border-radius:50%;animation:cov .8s linear infinite}@keyframes cov{to{transform:rotate(1turn)}}@media (prefers-reduced-motion:reduce){html.cov::after{animation-duration:3s}}</style><script>if(/^#((in|pw|t|confirm)\\.|photos|request)/.test(location.hash)){document.documentElement.classList.add("cov");setTimeout(function(){document.documentElement.classList.remove("cov")},8000)}</script>';
