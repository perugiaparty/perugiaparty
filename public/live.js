// Connects the screens of the website to the server: log in, sign up, status, payment, ticket, PR, profile.
// The design and all words stay in the page itself. What people typed is only ever put in as text, never as HTML.
(function () {
  "use strict";
  window.ppLive = true; // the page then leaves "signed in" to this file
  var $ = function (i) { return document.getElementById(i); }, B = document.body, Q = $("req"), V = $("view");
  var me = { in: false }, ev = {}, tk = null, tok = null, mail = "", at = "", guest = false, busy = false, watch = 0;
  var it = function () { return B.dataset.l === "it"; }, say = function (en, ita) { return it() ? ita : en; };
  var q = function (s, r) { return (r || V).querySelector(s); }, all = function (s, r) { return [].slice.call((r || V).querySelectorAll(s)); };
  var eur = function (n) { n = Number(n) || 0; return (n % 1 ? n.toFixed(2).replace(".", ",") : n) + "€"; };
  var loc = function () { return it() ? "it-IT" : "en-GB"; };
  var day = function (o) { var d = new Date(ev.starts_at); return isNaN(d) ? ev.date_label || "" : d.toLocaleDateString(loc(), Object.assign({ timeZone: "Europe/Rome", day: "numeric", month: "long" }, o)).replace(",", ""); };
  var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
  var stamp = function (t) { return new Date(Number(t)).toLocaleString(loc(), { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).replace(/^./, function (c) { return c.toUpperCase(); }); };
  var css = document.createElement("style"); css.textContent = ".alt.mu,.mk,[data-menu]{display:none!important}.ppd{display:inline-flex;gap:.35em;align-items:center;justify-content:center;min-height:1em}.ppd i{width:.42em;height:.42em;border-radius:50%;background:currentColor;animation:ppd 1s ease-in-out infinite}.ppd i:nth-child(2){animation-delay:.15s}.ppd i:nth-child(3){animation-delay:.3s}@keyframes ppd{0%,70%,100%{opacity:.3;transform:none}35%{opacity:1;transform:translateY(-.3em)}}@media (prefers-reduced-motion:reduce){@keyframes ppd{0%,100%{opacity:.3}50%{opacity:1}}}.sro{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.ii{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;margin-left:8px;border:1.5px solid currentColor;border-radius:50%;font:700 12px/1 system-ui,sans-serif;vertical-align:1px;opacity:.65}.fee[open] .ii,.fee summary:hover .ii{opacity:1}"; document.head.append(css);

  function api(path, body) {
    return fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}).then(function (r) { return r.json(); }).catch(function () { return { error: "network" }; });
  }
  var WORDS = { email: ["Add your email.", "Aggiungi la tua email."], slow: ["Too many tries. Wait a few minutes.", "Troppi tentativi. Aspetta qualche minuto."], human: ["The spam check didn’t work. Try again.", "Il controllo antispam non ha funzionato. Riprova."], login: ["Log in again.", "Entra di nuovo."], wrong: ["Wrong email or password. No password yet? Tap Forgot password.", "Email o password sbagliata. Non hai ancora una password? Tocca Password dimenticata."], pw: ["Add your password.", "Aggiungi la password."], test_only: ["This test only mails the test address.", "Questa prova scrive solo all’indirizzo di prova."] };
  function fail(e) { var w = WORDS[e] || (/ /.test(e) ? [e, e] : ["That didn’t work. Try again in a minute.", "Non ha funzionato. Riprova tra un minuto."]), x = q(".err"); if (x) x.textContent = say(w[0], w[1]); }

  /* put the real name, event and dates where the example ones are. Runs after the page translated the screen */
  function real(root) {
    var a = me.account || {}, n = (tk && tk.name) || a.name || "", first = n.split(" ")[0], R = [["Marta Bianchi", n], ["marta@example.com", me.email || mail], ["@martabianchi", a.ig || (tk && tk.ig) || ""], ["PP-ABC-1234", (tk && tk.code) || ""], ["Marta", first],
      ["Sunday 14 February 2027", day({ weekday: "long", year: "numeric" })], ["Domenica 14 febbraio 2027", day({ weekday: "long", year: "numeric" })], ["Sunday 14 February", day({ weekday: "long" })], ["Domenica 14 febbraio", day({ weekday: "long" })], ["14 February 2027", day({ year: "numeric" })], ["14 febbraio 2027", day({ year: "numeric" })], ["14 February", day()], ["14 febbraio", day()], ["Valentine’s Day", ev.name || ""], ["San Valentino", ev.name || ""]];
    if (!R[2][1]) all(".rl", root).forEach(function (x) { if (x.textContent.indexOf(R[2][0]) > -1) x.remove(); }); // no Instagram: no line for it
    var w = document.createTreeWalker(root, 4), t;
    while ((t = w.nextNode())) { var v = t.data; R.forEach(function (r) { if (r[1] && v.indexOf(r[0]) > -1) v = v.split(r[0]).join(r[1]); }); if (v !== t.data) t.data = v.replace(/, *$/, ""); }
  }
  function go(name, then) {
    at = name; ppGo(name); uncover(); if (name === "mail" && window.ppWarm) ppWarm();
    if (guest) { var l = q(".lead"); if (l) l.dataset.gst = ""; }
    return Promise.resolve().then(function () { real(V); if (then) then(); });
  }
  function uncover() { document.documentElement.classList.remove("cov"); } // the red screen that hides the homepage while a link from an email opens (see make-app.cjs)
  var set = function (e, t) { if (e) e.textContent = t; };

  /* ---- which screen belongs to this person now ---- */
  function screen(open) {
    if (!tk) return;
    var s = tk.status, pr = tk.pr || {}, name = s === "requested" ? (guest ? "guest" : tk.returner ? "priority" : pr.state === "asked" || pr.state === "ok" ? "review" : open === "new" ? "code" : "review") : s === "waitlist" ? "wait" : s === "approved" ? (pr.state === "ok" ? "prpay" : tk.offer > 0 ? "paythx" : "pay") : s === "paid" ? "ticket" : s === "in" ? "inside" : s === "declined" ? "declined" : s === "expired" ? "released" : "removed";
    return go(name, function () {
      if (s === "requested" || s === "waitlist") asked(pr); else if (s === "approved") { pay(pr); asked(pr); } else if (s === "paid" || s === "in") ticket(pr);
    });
  }
  function asked(pr) {
    if (tk.status === "requested" && tk.returner && !(tk.five > 0)) all(".lead").forEach(function (l) { l.textContent = l.textContent.replace(/ Your 5€ off is ready\.| I tuoi 5€ di sconto sono pronti\./, ""); });
    if (!ev.pr_on || pr.state === "asked" || pr.state === "ok" || pr.state === "no") {
      var c = q(".rc.c"), b = q(".btn"), s = q(".alt[data-close]");
      if (c) { if (pr.state === "asked") { set(q("h3", c), say("Your marketeer request is sent", "La tua richiesta da marketeer è inviata")); set(q("p", c), say("Your link comes here once we say yes.", "Il tuo link arriva qui quando diciamo di sì.")); var k = q(".lk", c); if (k) k.remove(); } else if (pr.state === "ok" && tk.status === "waitlist") { set(q("h3", c), say("Your marketeer link", "Il tuo link da marketeer")); set(q("p", c), location.host + "/pr/" + pr.slug); var k2 = q(".lk", c); if (k2) k2.remove(); } else c.remove(); }
      if (b && b.dataset.show === "pr") { b.removeAttribute("data-show"); b.setAttribute("data-close", ""); set(b, say("Back to the site", "Torna al sito")); if (s) s.remove(); }
    }
  }
  function mine() { var pr = tk.pr || {}, url = location.origin + "/pr/" + (pr.slug || ""); set(q(".u"), url.replace(/^https?:\/\//, "")); var b = q(".btn"); if (navigator.share) { b.removeAttribute("data-cp"); b.dataset.share = url; } else copy(b, url); }
  function copy(b, text) { b.removeAttribute("data-mm"); b.dataset.cp = text; }
  function pay(pr) {
    var rows = all(".rc .rl"), fee = q("details.fee"), off = q(".rl.off5");
    set(q("span:last-child", rows[3]), eur(tk.price));
    if (tk.offer > 0 && !off) { off = rows[3].cloneNode(true); off.classList.add("off5"); set(off.firstElementChild, say("Our thank you", "Il nostro grazie")); fee.after(off); }
    if (off) set(off.lastElementChild, "−" + eur(tk.offer));
    if (Number(tk.fee) > 0) set(q("summary span:last-child", fee), eur(tk.fee)); else fee.remove();
    var total = Math.max(0, tk.price - (tk.offer || 0)) + (Number(tk.fee) || 0), cp = all(".cp"), vals = [tk.iban || "", tk.beneficiary || "", tk.reference || ""];
    set(q(".rt span:last-child"), eur(total));
    if (tk.door_due > 0) { var dd = rows[3].cloneNode(true); set(dd.firstElementChild, say("Also to pay at the door", "Da pagare all’ingresso")); set(dd.lastElementChild, eur(tk.door_due)); q(".rt").after(dd); }
    vals.forEach(function (v, i) { set(q("b", cp[i]), v); q("button", cp[i]).dataset.cp = v; });
    if (tk.deadline) set(q("b", cp[3]), stamp(tk.deadline)); else cp[3].remove();
    var main = all(".btn").filter(function (b) { return b.dataset.cp; })[0]; if (main) main.dataset.cp = [vals[0], vals[1], vals[2], eur(total)].join("\n");
    var ex = q(".lead.sm"); if (ex) ex.remove();
    if (pr.state === "ok") prCard(q(".u").closest(".rc"), pr);
    why(rows[3]); if (fee.isConnected) info(fee);
  }
  function info(d) { var s = q("summary span", d); if (q(".ii", s)) return; var i = document.createElement("span"); i.className = "ii"; i.setAttribute("aria-hidden", "true"); i.textContent = "i"; s.append(i); }
  function why(row) { // the i behind the ticket price: which ticket this is, or why this person has their own price
    var T = tk.tiers || {}, n = Number(tk.price), now = Number(T.early), more = Number(T.normal) > 0 || Number(T.late) > 0, t;
    if (tk.price_note) t = say("Your own price: ", "Il tuo prezzo: ") + tk.price_note;
    else if (tk.ticket === "special") t = say("We agreed this price with you.", "È il prezzo che abbiamo concordato con te.");
    else if (tk.ticket === "crew") t = say("The price for our crew.", "Il prezzo per la nostra crew.");
    else if (tk.ticket === "late") t = say("Late ticket. The cheaper tickets were gone when you signed up.", "Biglietto late. Quando ti sei iscritto i biglietti più economici erano finiti.");
    else if (tk.ticket === "normal") t = say("Normal ticket. The early tickets were gone when you signed up.", "Biglietto normal. Quando ti sei iscritto i biglietti early erano finiti.");
    else if (now > n) t = say("Early ticket. You signed up when it was " + eur(n) + ". Now it is " + eur(now) + ".", "Biglietto early. Ti sei iscritto quando costava " + eur(n) + ". Ora costa " + eur(now) + ".");
    else if (more) t = say("Early ticket. You signed up in time for the lowest price.", "Biglietto early. Ti sei iscritto in tempo per il prezzo più basso.");
    else t = say("Normal ticket. This was the price when you signed up.", "Biglietto normal. È il prezzo di quando ti sei iscritto.");
    if (tk.offer > 0) t += say(" You get " + eur(tk.offer) + " off, because you signed up before.", " Hai " + eur(tk.offer) + " di sconto, perché ti eri già iscritto in passato.");
    var d = document.createElement("details"), s = document.createElement("summary"), p = document.createElement("p"); d.className = "fee why"; while (row.firstChild) s.append(row.firstChild); p.textContent = t; d.append(s, p); row.replaceWith(d); info(d);
  }
  function prCard(c, pr) {
    var url = location.origin + "/pr/" + pr.slug, left = pr.need - pr.counted, bs = all("button", c), list = all(".rl", c);
    set(q(".u", c), url.replace(/^https?:\/\//, ""));
    all("i", c).forEach(function (x, i) { x.classList.toggle("on", i < pr.counted); });
    set(q("b", c), Math.min(pr.counted, pr.need) + say(" of ", " su ") + pr.need + say(" paid", " hanno pagato"));
    var p = q("b", c).closest("p").nextElementSibling; set(p, left > 0 ? say(eur(pr.back) + " back so far. ", "Finora ti ridiamo " + eur(pr.back) + ". ") + left + say(" more and it is ", " in più e arrivi a ") + eur(pr.off) + "." : say("You get ", "Ti restituiamo ") + eur(pr.back) + say(" back.", "."));
    var tpl = list[0]; list.slice(1).forEach(function (x) { x.remove(); });
    (pr.friends || []).forEach(function (f) { var r = tpl.cloneNode(true); set(r.firstElementChild, f.name); set(r.lastElementChild, f.paid ? (f.counts ? say("paid", "pagato") : say("paid, came before", "pagato, non è la prima volta")) : f.status === "approved" ? say("to pay", "da pagare") : say("in review", "in verifica")); tpl.before(r); }); tpl.remove();
    if (bs[0]) copy(bs[0], url);
    if (bs[1]) { bs[1].removeAttribute("data-mm"); bs[1].dataset.share = url; }
  }
  function drawQr() {
    var h = q(".qb svg"); if (!h || !window.qrcode) return;
    var c = qrcode(0, "M"); c.addData(tk.qr || tk.code); c.make(); var n = c.getModuleCount(), d = "", x, y;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (c.isDark(y, x)) d += "M" + x + " " + y + "h1v1h-1z";
    h.setAttribute("viewBox", "-2 -2 " + (n + 4) + " " + (n + 4)); h.setAttribute("aria-label", tk.code); q("path", h).setAttribute("d", d);
  }
  function ticket(pr) {
    drawQr();
    all(".rc").forEach(function (c) { if (c.classList.contains("tk")) { var r = all(".rl", c); if (r[2]) set(r[2].lastElementChild, tk.location || say("We tell you the address by email", "Ti mandiamo l’indirizzo via email")); return; }
      var ex = q(".hint.l", c); if (!ex) return; // the programme
      ex.remove(); var rows = all(".rl", c), P = (tk.program || []).map(function (p) { return [p.what || p.title || p.text || "", p.time || p.at || ""]; }).filter(function (p) { return p[0]; }); if (!P.length && tk.doors) P = [[say("Doors open", "Apertura"), tk.doors]];
      rows.slice(1).forEach(function (x) { x.remove(); }); P.forEach(function (p) { var r = rows[0].cloneNode(true); set(r.firstElementChild, p[0]); set(r.lastElementChild, p[1]); rows[0].before(r); }); rows[0].remove(); if (!P.length) c.remove(); });
    all("[data-mm]").forEach(function (b) { b.dataset.act = { 0: "maps", 1: "cal", 2: "save" }[all(".two [data-mm]").indexOf(b)] || "home"; });
    if (!tk.location) all('[data-act="maps"]').forEach(function (b) { b.remove(); });
    all('[data-act="home"]').forEach(function (b) { b.closest(".rc").remove(); });
    all("[data-act]").forEach(function (b) { b.removeAttribute("data-mm"); });
    if ((!ev.pr_on || pr.state === "ok" || pr.state === "no" || tk.status !== "paid") && q("[data-brc]")) q("[data-brc]").remove();
    if ((guest || !me.account || me.account.pw) && q("[data-setpw]")) q("[data-setpw]").remove(); else if (q("[data-setpw]") && q(".rc.tk")) q(".rc.tk").before(q("[data-setpw]")); // above the QR code (Matt, 25 Dec 2026)
    if (pr.state === "ok") { var h = document.createElement("div"); h.innerHTML = ppSteps[ppNames.prpay](); var c = q(".u", h).closest(".rc"); q(".rc.tk").after(c); Promise.resolve().then(function () { prCard(c, pr); }); }
  }
  var acts = {
    maps: function () { open("https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(tk.location), "_blank", "noopener"); },
    tell: function () { share(location.origin + "/"); }, save: function () { print(); },
    cal: function () { var a = new Date(ev.starts_at), z = function (d) { return d.toISOString().replace(/[-:]|\.\d+/g, ""); }, c = function (t) { return String(t || "").replace(/[\\;,]/g, "\\$&"); }, l = document.createElement("a");
      l.href = URL.createObjectURL(new Blob(["BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//PerugiaParty//EN\r\nBEGIN:VEVENT\r\nUID:" + tk.code + "@perugiaparty.com\r\nDTSTAMP:" + z(new Date()) + "\r\nDTSTART:" + z(a) + "\r\nDTEND:" + z(new Date(+a + 5 * 36e5)) + "\r\nSUMMARY:" + c(ev.name) + " · PerugiaParty\r\nLOCATION:" + c(tk.location) + "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"], { type: "text/calendar" })); l.download = "perugiaparty.ics"; l.click(); }
  };
  function share(u) { if (navigator.share) navigator.share({ url: u }).catch(function () {}); else navigator.clipboard.writeText(u).then(function () { var m = q(".pmsg"); if (m) set(m, say("Link copied", "Link copiato")); }).catch(function () {}); }

  /* ---- data ---- */
  function load() { if (!tok) { tk = null; return Promise.resolve(); } return api("/api/ticket?t=" + tok).then(function (d) { if (!d.error) { tk = d; } else if (d.error !== "network") tk = null; ctas(); }); }
  function who(d) { if (d.error) return; me = d; tok = d.token || (guest ? tok : null); B.classList.toggle("in", !!(me.in && me.account)); photo(); }
  function photo() { if (!me.account) return; var c = (me.account.name[0] || "").toUpperCase().replace(/[<&]/g, ""); if (me.photo) ppAv("data:image/jpeg;base64," + me.photo); else ppAv(ppLetter(c)); }
  /* photos: opened from /photos, only with the confirmed email. It remembers that across the email link, for half an hour */
  var ONCE = "pp_photos", ptok = "";
  function want(on) { try { if (on === undefined) return Date.now() - Number(localStorage.getItem(ONCE) || 0) < 18e5; if (on) localStorage.setItem(ONCE, Date.now()); else localStorage.removeItem(ONCE); } catch (e) {} return false; }
  ppNames.photos = ppSteps.length; ppSteps.push(function () { return '<button class="cls" type="button" data-close aria-label="Close">×</button><h2 tabindex="-1"></h2><p class="lead"></p><div data-albums></div>'; });
  function photos() {
    return go("photos", function () { set(q("h2"), say("Your photos", "Le tue foto")); var l = q(".lead"); set(l, say("One moment…", "Un attimo…"));
      api(ptok ? "/api/photos" : "/api/account/photos", ptok ? { t: ptok } : {}).then(function (d) {
        if (at !== "photos") return; want(false); if (d.error === "login") return photoMail();
        var A = d.albums || [], box = q("[data-albums]"); set(l, A.length ? say("Thanks for coming.", "Grazie di essere venuto.") : d.error === "network" ? say("That didn’t work. Try again in a minute.", "Non ha funzionato. Riprova tra un minuto.") : d.gone ? say("These photos were online for 7 days and are gone now.", "Le foto sono state online 7 giorni e ora non ci sono più.") : say("No photos yet. They come here after your event.", "Ancora nessuna foto. Arrivano qui dopo il tuo evento."));
        A.forEach(function (a) { if (!/^https:\/\//.test(a.url)) return; var c = document.createElement("div"), p = document.createElement("p"), b = document.createElement("a"), t = document.createElement("p"); c.className = "rc c"; t.className = "rh"; t.textContent = a.title; c.append(t); if (a.until) { p.textContent = say("Online until ", "Online fino al ") + new Date(a.until).toLocaleDateString(loc(), { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Rome" }); c.append(p); } b.className = "btn"; b.href = a.url; b.target = "_blank"; b.rel = "noopener"; b.textContent = say("See the photos", "Guarda le foto"); c.append(b); box.append(c); });
      }); });
  }
  function photoMail() { want(true); ptok = ""; return go("mail", function () { set(q("h2"), say("Photos", "Foto")); var p = q(".pg5"); if (p) p.remove(); var l = q(".lead") || document.createElement("p"); l.className = "lead"; set(l, say("Use the email you signed up with.", "Usa l’email con cui ti sei iscritto.")); q("h2").after(l); }); }
  function openPhotos() { return ptok || me.in ? photos() : photoMail(); }
  Q.addEventListener("close", function () { if (at !== "mailcode") want(false); });
  function next(open) { // after logging in, or on Sign up
    if (me.in && want()) return photos();
    if (tk && tok) return screen(open);
    if (me.in && me.account) return go("again");
    if (me.in) return go("details");
    return go("mail");
  }
  function profile() {
    var P = $("prof"), a = me.account; if (!a) return;
    set(q("h2", P), a.name);
    var dd = all("dl dd", $("set").previousElementSibling); [a.name, me.email, a.ig].forEach(function (v, i) { set(dd[i], v); }); if (dd[2]) dd[2].hidden = dd[2].previousElementSibling.hidden = !a.ig;
    var S = tk && tok ? { requested: ["We are checking your request.", "Stiamo guardando la tua richiesta."], waitlist: ["You are on the waitlist.", "Sei in lista d’attesa."], approved: ["You are in. Pay to get your ticket.", "Sei dentro. Paga per avere il biglietto."], paid: ["You are going. Your ticket is here and in your email.", "Ci sei. Il biglietto è qui e nella tua email."], in: ["You are checked in.", "Ingresso registrato."] }[tk.status] || ["Not this time.", "Non questa volta."] : ["You have not signed up yet.", "Non hai ancora un posto."];
    set($("p-st"), say(S[0], S[1])); set($("p-rq"), !tk ? say("Sign up", "Iscriviti") : tk.status === "approved" ? say("Pay", "Paga") : tk.status === "paid" || tk.status === "in" ? say("Show my ticket", "Mostra il biglietto") : say("See my request", "Vedi la mia richiesta"));
    var box = q(".hp", P).parentElement, tpl = box._t || (box._t = all(".hp", box)[1].cloneNode(true)); all(".hp,.mt0", box).forEach(function (x) { x.remove(); });
    set(q(".mu", box), me.events.length ? say("Your tickets stay here.", "I tuoi biglietti restano qui.") : say("Your events come here.", "I tuoi eventi arrivano qui."));
    me.events.forEach(function (e) { var h = tpl.cloneNode(true), d = new Date(e.starts_at || NaN), x = all("dd", h); set(q("summary b", h), e.name); set(q("summary span", h), isNaN(d) ? "" : d.toLocaleDateString(loc(), { day: "numeric", month: "long", year: "numeric" })); var em = q("em", h), came = e.status === "in"; set(em, came ? say("You came", "C’eri") : say("Missed out", "Te lo sei perso")); em.classList.toggle("ms", !came); if (!e.code) h.classList.add("nc"); if (x[0]) x[0].parentElement.remove(); set(x[1], e.code || "–"); all("button", h).forEach(function (b) { b.remove(); }); box.append(h); });
    set(q("[data-reset]", P), a.pw ? say("Reset password", "Reimposta la password") : say("Set your password, so you can sign up easily next time", "Scegli una password, così la prossima volta ti iscrivi in un attimo"));
    all("[data-m]", P).forEach(function (b) { var t = b.textContent; if (/all devices|tutti i dispositivi/i.test(t)) { b.removeAttribute("data-m"); b.dataset.outall = ""; } else (b.closest("li") || b).remove(); });
  }
  function ctas() { // signed up and email confirmed: the button is your ticket (Matt, 25 Dec 2026). Not for who was declined, removed or too late
    var t = tk && tok && ev.published && /^(requested|waitlist|approved|paid|in)$/.test(tk.status) && ["My ticket", "Il mio biglietto"];
    B.classList.toggle("has", !!t);
    if (t) all(".open.cta[data-req]", document).forEach(function (b) { set(b, say(t[0], t[1])); });
  }
  function home() {
    ppHome(ev.published ? (!ev.requests_open ? "soon" : ev.sold_out ? "sold" : ev.returners_only ? "early" : "open") : "none"); scrollTo(0, 0);
    ctas(); if (!ev.published) return;
    set(q(".hero-event", document), ev.name + ", " + day({ year: "numeric" })); set(q(".event-date", document), cap(day({ weekday: "long", year: "numeric" }))); set(q(".edition-info h2.open", document), ev.name);
    var ne = q("#prof .pc .open", document); set(q(".big", ne), ev.name); set(q(".mu", ne), cap(day({ weekday: "long" })));
    all(".card.mid", document).forEach(function (c) { var i = q("img", c), h = q(".visual-caption", c); if (ev.poster && i) { i.src = ev.poster; i.alt = ev.name; } if (h) { set(q("h2", h), ev.name); set(q("p", h), cap(day({ weekday: "long" }))); } });
    var tw = all(".edition-info > p.open", document).pop(); if (tw) tw.hidden = true;
    var pr = new URLSearchParams(location.search).get("pr"); if (pr && ev.requests_open) api("/api/pr/who?pr=" + encodeURIComponent(pr)).then(function (d) { if (!d.ok) return; var n = $("nt"); n.textContent = ""; var b = document.createElement("b"); b.textContent = d.first + say(" invited you.", " ti ha invitato."); n.append(b); });
  }

  /* ---- clicks: first here, so the example version of a button never runs ---- */
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function wait(b, p) { // the button answers at once and cannot be pressed twice. "Done" only comes after the server said so
    var was = b.textContent; busy = true; b.disabled = true; b.style.minWidth = b.offsetWidth + "px"; b.innerHTML = '<span class="ppd" aria-hidden="true"><i></i><i></i><i></i></span><span class="sro">' + say("Sending", "Invio") + "</span>"; b.setAttribute("aria-busy", "true");
    return p.then(function (r) { busy = false; b.disabled = false; b.removeAttribute("aria-busy"); b.style.minWidth = ""; b.textContent = was; return r; });
  }
  /* Instagram as people type it: with or without @, or the whole link. The phone in any format */
  function handle(v) { v = v.trim().replace(/^(https?:\/\/)?(www\.|m\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@+/, "").trim().toLowerCase(); return /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}$/.test(v) && !/\.$/.test(v) && /[a-z0-9]/.test(v) ? "@" + v : ""; }
  function phone(v) { v = v.trim().replace(/[\s().\/-]/g, "").replace(/^00/, "+"); return /^\+?\d{6,15}$/.test(v) ? v : ""; }
  var CHECK = {
    "f-mail": function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : say("Add your email, like name@email.com.", "Aggiungi la tua email, tipo nome@email.com."); },
    "f-name": function (v) { return v.length > 1 ? "" : say("Add your full name.", "Aggiungi nome e cognome."); },
    "f-ig": function (v) { return !v || handle(v) ? "" : say("Check your Instagram, like @yourname. Or leave it empty.", "Controlla il tuo Instagram, tipo @iltuonome. Oppure lascialo vuoto."); },
    "f-phone": function (v) { return !v || phone(v) ? "" : say("This number is not complete. Or leave it empty.", "Il numero non è completo. Oppure lascialo vuoto."); }
  };
  function check(i) { // the error stands under its own field and goes away as soon as it is right
    var f = CHECK[i.id]; if (!f) return true; var m = f(i.value.trim()), p = $(i.id + "-e");
    if (!p) { if (!m) return true; p = document.createElement("span"); p.id = i.id + "-e"; p.className = "fe"; p.setAttribute("role", "alert"); i.after(p); i.setAttribute("aria-describedby", p.id); }
    p.textContent = m; if (m) i.setAttribute("aria-invalid", "true"); else i.removeAttribute("aria-invalid"); return !m;
  }
  V.addEventListener("focusout", function (e) { var i = e.target; if (!CHECK[i.id] || !i.value.trim()) return; if (i.id === "f-ig" && handle(i.value)) i.value = handle(i.value); check(i); if (i.id === "f-ig") seen(i); });
  function seen(i) { // Instagram has no way to ask if a private account exists, so the guest looks at their own profile
    var h = handle(i.value), a = $("f-ig-l"); if (!h) { if (a) a.remove(); return; } if (!a) { a = document.createElement("a"); a.id = "f-ig-l"; a.target = "_blank"; a.rel = "noopener noreferrer"; i.closest("label").after(a); }
    a.href = "https://www.instagram.com/" + encodeURIComponent(h.slice(1)) + "/"; a.textContent = say("See if this is you: ", "Controlla che sia tu: ") + h; }
  V.addEventListener("input", function (e) { if (e.target.getAttribute("aria-invalid")) check(e.target); });
  function ask(b, email, forgot) {
    mail = email; lost = !!forgot;
    return wait(b, start(email, V)).then(function (d) { if (d.error) return fail(d.error); if (d.password) return at === "mail" ? ppKnown() : go("mail", function () { $("f-mail").value = email; ppKnown(); }); sent(); }); }
  var lost = false;
  function start(email, place) {
    return (window.ppHuman ? ppHuman(place, it() ? "it" : "en") : Promise.resolve("")).then(function (t) { return api("/api/account/start", { email: email, lang: it() ? "it" : "en", turnstile: t, forgot: lost }); }, function () { return { error: "human" }; });
  }
  // the email field in the event block: with an open event it logs in or signs up, without one it is the list for the next theme
  var list = window.ppMail; window.ppMail = function (email, lang, place, tap) { if (!ev.published || !ev.requests_open) return list(email, lang, place, tap); mail = email; lost = false; return start(email, place).then(function (d) { if (d.password) { go("mail", function () { $("f-mail").value = email; ppKnown(); }); return { error: "pw" }; } if (!d.error) poll(true); return d; }); };
  /* updates, opened from the profile or a button: the same list as the field in the event block */
  function news(e, b) { if (b.dataset.sent) return; stop(e); var N = $("notify-view"), i = q("input", N), er = q(".err", N), a = i.value.trim(); if (CHECK["f-mail"](a)) { er.textContent = CHECK["f-mail"](a); return i.focus(); }
    // the answer comes at once, the spam check and the email go on behind it. The screen only comes back when something is wrong
    var D = $("notify"), H = q(".hc", D); if (!H) { H = document.createElement("div"); H.className = "hc"; D.append(H); }
    function step() { var x = q("[data-notify-next]", N); if (!x) { x = document.createElement("button"); x.setAttribute("data-notify-next", ""); N.append(x); } x.dataset.sent = 1; x.click(); }
    // without an open event there is nothing to confirm: straight to "You’re on the list"
    function good(only) { step(); if (only) { step(); var p = q(".lead", N), w = document.createElement("b"); w.textContent = a; p.textContent = ""; p.append(say("We email ", "Scriviamo a "), w, say(" when the next theme is out.", " quando esce il prossimo tema.")); return; } set(q(".lead b", N), a); var o = q(".opm", N), u = ppBox(a); if (u) o.href = u; else o.remove(); all("[data-notify-next],[data-resend]", N).forEach(function (x) { x.remove(); }); }
    function back(t) { if (D.open) D.close(); document.querySelector("#set [data-notify]").click(); setTimeout(function () { q("input", N).value = a; q(".err", N).textContent = t; }); } // that button opens this window, also without an open event
    var only = !ev.published || !ev.requests_open; setTimeout(function () { good(only); }); // after this tap is over: a button cannot press itself during its own tap
    list(a, it() ? "it" : "en", H, function () { q(".err", N).textContent = say("Just one tap below.", "Manca solo un tocco qui sotto."); if (!D.open) D.showModal(); H.scrollIntoView({ block: "center" }); }).then(function (r) { if (r.error) return back((WORDS[r.error] || ["That didn’t work. Try again in a minute.", "Non ha funzionato. Riprova tra un minuto."])[it() ? 1 : 0]); if (r.open === only) { if (!D.open) return; document.querySelector("#set [data-notify]").click(); q("input", N).value = a; return good(!only); } var x = q(".err", N); if (x) x.textContent = ""; }); }
  document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("[data-notify]") && me.in) setTimeout(function () { var i = $("news-email"); if (i) i.value = me.email; }, 0); });
  Q.addEventListener("close", function () { if ($("prof").open) profile(); });
  function sent(still) {
    window.ppLost = lost;
    go("mailcode", function () { var a = q(".opm"); var u = ppBox(mail); if (u) a.href = u; else a.remove(); }); if (!still) poll();
    var b = q("[data-resend]"); setTimeout(function () { b.hidden = false; }, 20000); // earlier, the first one may still be on its way
  }
  function poll(inline) { // the link may be opened in another tab of this browser
    clearInterval(watch); var n = 0; watch = setInterval(function () { if (inline ? Q.open && at !== "mailcode" : at !== "mailcode" || !Q.open) return clearInterval(watch); if (++n > 200) return clearInterval(watch); api("/api/account/me").then(function (d) { if (!d.in) return; clearInterval(watch); guest = false; who(d); load().then(function () { next(); }); }); }, 3000);
  }
  function send(b, body) {
    body.lang = it() ? "it" : "en"; var u = new URLSearchParams(location.search); body.pr = u.get("pr") || ""; body.invite = u.get("invite") || "";
    return wait(b, api("/api/account/request", body)).then(function (d) {
      if (d.error) { if (!q(".err")) { var x = document.createElement("p"); x.className = "err"; x.setAttribute("role", "alert"); b.before(x); } return fail(d.error); }
      guest = !!d.guest; tok = d.token;
      return api("/api/account/me").then(function (m) { if (!guest) who(m); else { me = { in: false }; B.classList.remove("in"); } return load(); }).then(function () { screen("new"); });
    });
  }
  addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button,a"); if (!b) return; var inV = V.contains(b), d = b.dataset;
    if (busy && inV) return stop(e);
    if (d.req !== undefined && !(ev.published && !ev.requests_open && !tk)) { if (!ev.published && !b.closest("#req")) return; stop(e); if (at === "again" && Q.open) { return api("/api/account/logout", {}).then(function () { me = { in: false }; tk = tok = null; B.classList.remove("in"); go("mail"); }); } return next(); }
    if (d.go !== undefined && b.closest("#prof")) { stop(e); return next(); }
    if (d.prof !== undefined) return profile();
    if (d.out !== undefined || d.outall !== undefined) { stop(e); return api("/api/account/logout", { all: d.outall !== undefined }).then(function () { location.replace("/"); }); }
    if (d.reset !== undefined && me.account && !me.account.pw) { stop(e); return go("newpw", function () { var p = q(".pg5"); if (p) p.remove(); set(q("h2"), say("Set your password", "Scegli una password")); set(q("[data-next]"), say("Save password", "Salva la password")); }); }
    if (d.reset !== undefined) { stop(e); mail = me.email; lost = true; return wait(b, start(mail, b.parentElement)).then(function (r) { if (r.error) { var m = q(".pmsg", document.getElementById("prof")); set(m, (WORDS[r.error] || [r.error, r.error])[it() ? 1 : 0]); return; } sent(true); }); }
    if (d.notifyNext !== undefined) return news(e, b);
    if (d.nophoto !== undefined) { stop(e); return api("/api/account/photo", { jpeg: null }).then(function () { me.photo = null; photo(); }); }
    if (d.show === "mail" && d.lg !== undefined) { stop(e); if (me.in || tk) return next(); return go("mail", function () { ppMode(false); }); }
    if (!inV) return;
    if (d.act) { stop(e); return acts[d.act](); }
    if (d.share) { stop(e); return share(d.share); }
    if (d.cp !== undefined) { stop(e); var was = b.textContent; return navigator.clipboard.writeText(d.cp).then(function () { b.textContent = say("Copied", "Copiato"); setTimeout(function () { b.textContent = was; }, 1800); }).catch(function () {}); }
    if ((d.next !== undefined || d.forgot !== undefined) && at === "mail") { stop(e); var m = $("f-mail"), sw = q(".swm"), inn = sw && sw.dataset.mode === "in"; if (!check(m)) return m.focus();
      if (d.forgot !== undefined) return ask(b, m.value.trim(), true); if (!inn) return ask(b, m.value.trim());
      var pw = $("f-pw"); if (!pw.value) { fail("pw"); return pw.focus(); }
      return wait(b, api("/api/account/login", { email: m.value.trim(), password: pw.value })).then(function (r) { if (r.error) { fail(r.error); return pw.select(); } who(r); return load().then(function () { next(); }); }); }
    if (d.next !== undefined && at === "newpw") { stop(e); if (!ppTwice()) { fail(say("The two passwords are not the same.", "Le due password non sono uguali.")); return $("f-pw2").focus(); } return wait(b, api("/api/account/password", { password: $("f-pw").value, lang: it() ? "it" : "en" })).then(function (r) { if (r.error) return fail(r.error); if (me.account && !me.account.pw) { me.account.pw = true; Q.close(); profile(); return set(q(".pmsg", $("prof")), say("Password saved", "Password salvata")); } next(); }); }
    if (d.next !== undefined && at === "details") { stop(e); var g = function (i) { return $(i).value.trim(); }; var bad = ["f-name", "f-ig", "f-phone"].filter(function (i) { return !check($(i)); }); if (bad.length) return $(bad[0]).focus(); if (!$("f-age").checked) return fail(say("Please tick the box.", "Spunta la casella."));
      return send(b, { name: g("f-name"), ig: handle(g("f-ig")), phone: phone(g("f-phone")), rules: true }); }
    if (d.resend !== undefined) { stop(e); return ask(b, mail, lost); }
    if (d.prev !== undefined) { stop(e); return go("mail"); }
    if (at === "again" && d.show) { stop(e); return send(b, { rules: true }); }
    if (at === "mismatch" && d.show) { stop(e); return go("mail"); }
    if (d.bring !== undefined) { stop(e); return wait(b, api("/api/pr/ask", { token: tok, bring: "", who: "", lang: it() ? "it" : "en" })).then(function (r) { if (r.error) { var pm = q(".pmsg"); if (pm) set(pm, (WORDS[r.error] || [r.error, r.error])[it() ? 1 : 0]); return; } return load().then(function () { go("prask", mine); }); }); }
    if (d.savepw !== undefined) { stop(e); if (!ppTwice()) { fail(say("The two passwords are not the same.", "Le due password non sono uguali.")); return $("f-pw2").focus(); } return wait(b, api("/api/account/password", { password: $("f-pw").value, lang: it() ? "it" : "en" })).then(function (r) { if (r.error) return fail(r.error); me.account.pw = true; ppSaved(); var c = q("[data-setpw]"); setTimeout(function () { if (c) c.remove(); }, 3000); }); // they see "Password saved", then the block goes
      }
    if (d.show === "pr") { stop(e); return go("pr"); }
    if ((at === "pr" || at === "prask") && (b.classList.contains("cls") || d.back !== undefined)) { stop(e); return screen(); }
    if (at === "pr" && d.mk !== undefined) { stop(e); var n = q("[data-pk][aria-pressed=true]"); if (!n) return fail(say("Pick a number.", "Scegli un numero.")); return wait(b, api("/api/pr/ask", { token: tok, bring: n.textContent, who: "", lang: it() ? "it" : "en" })).then(function (r) { if (r.error) return fail(r.error); load().then(function () { go("prask", mine); }); }); }
  }, true);
  new MutationObserver(function () { setTimeout(function () { home(); if (Q.open && at) (tk && tok && !/^(mail|mailcode|details|newpw|again|pr|prask|mismatch|photos)$/.test(at) ? screen() : at === "photos" ? photos() : go(at)); profile(); }, 60); }).observe(B, { attributes: true, attributeFilter: ["data-l"] });
  addEventListener("keydown", function (e) { if (e.key === "Enter" && /^f-(mail|pw2?)$/.test(e.target.id)) { e.preventDefault(); (q("[data-savepw]") || q(".btn")).click(); } });
  window.ppSavePhoto = function (url) { var j = url.split(",")[1] || ""; return api("/api/account/photo", { jpeg: j }).then(function (r) { if (!r.error) me.photo = j; }); };

  /* approved, paid or checked in while the page is open: the screen changes by itself */
  setInterval(function () { if (!tok || document.hidden || busy) return; var s = tk && tk.status + (tk.pr ? tk.pr.state + tk.pr.counted : ""); load().then(function () { if (!tk || s === tk.status + (tk.pr ? tk.pr.state + tk.pr.counted : "")) return; if (Q.open && !/^(pr|prask|mail|mailcode|newpw|photos)$/.test(at)) screen(); if ($("prof").open) profile(); }); }, 5000);

  function begin() {
    var h = location.hash, k = (/^#(?:in|pw)\.([0-9a-f]{64})$/.exec(h) || [])[1], t = (/^#t\.([a-z0-9]+)$/i.exec(h) || [])[1];
    var c = (/^#confirm\.([0-9a-f]{64})$/.exec(h) || [])[1];
    var ph = /^#photos(?:\.([a-z0-9]{24}))?$/.exec(h); if (ph) { want(true); ptok = ph[1] || ""; }
    if (k || t || c || ph) history.replaceState(null, "", location.pathname + location.search);
    // the event is already in the page (src/index.js), and who you are is asked at the same moment
    if (window.ppEv) { ev = window.ppEv; home(); }
    var E = window.ppEv ? null : api("/api/event").then(function (d) { ev = d.error ? {} : d; home(); });
    Promise.all([k ? api("/api/account/confirm", { k: k }) : api("/api/account/me"), E]).then(function (r) { var d = r[0];
      if (k && d.error) return api("/api/account/me").then(function (m) { who(m); return load().then(function () { if (m.in) next(); else go("mismatch"); }); });
      who(d); if (t && t !== tok) { tok = t; guest = !me.account; }
      return load().then(function () { if (c) return api("/api/updates/confirm", { k: c }).then(function (d) { if (d.ok && ev.requests_open) next(); else if (d.ok || d.error === "link") ppListed(!!d.ok); }); if (k && h.slice(0, 4) === "#pw." && me.account) go("newpw"); else if (k || (t && tk)) next(); else if (ph) openPhotos(); else if (location.hash === "#request" && ev.requests_open) next(); });
    }).then(uncover, function (e) { uncover(); throw e; });
  }
  // the link from an email, opened in a tab that already shows the site
  addEventListener("hashchange", function () { if (/^#((in|pw|t|confirm)\.|photos)/.test(location.hash)) location.reload(); });
  begin(); // this file is deferred: the page is there, the photos may still be loading
})();
