// The homepage when no event is open. Made by tools/make-home.cjs from tools/home.src.js, do not edit public/home/home.js by hand.
(function () {
  "use strict";
  var D = document, $ = function (i) { return D.getElementById(i); }, L = D.body.dataset.l;
  function calm() { return matchMedia("(prefers-reduced-motion:reduce)").matches; }
  // the email field in the red block
  var nlF = D.querySelector(".nl"), nlI = $("nl-e"), nlS = $("nl-s"), nlIt = L === "it";
  var nlW = { email: ["Enter a valid email address.", "Inserisci un’email valida."], slow: ["Too many tries. Try again later.", "Troppi tentativi. Riprova più tardi."], busy: ["One moment…", "Un momento…"], err: ["That didn’t work. Try again in a minute.", "Non ha funzionato. Riprova tra un minuto."] };
  function say(k) { nlS.textContent = (nlW[k] || nlW.err)[nlIt ? 1 : 0]; }
  // the sign-up window, only there while an event takes sign-ups
  var su = $("su"), Q = new URLSearchParams(location.search), INV = /^[a-z0-9]{8}$/.test(Q.get("invite") || "") ? Q.get("invite") : null, PR = (Q.get("pr") || "").toLowerCase(); if (!/^[a-z0-9]{1,20}$/.test(PR)) PR = null;
  var suW = { name: ["Add your full name.", "Aggiungi nome e cognome."], ig: ["Add your Instagram name.", "Aggiungi il tuo nome Instagram."], igx: ["Instagram names only have letters, numbers, dots and underscores.", "I nomi Instagram hanno solo lettere, numeri, punti e trattini bassi."], age: ["Tick the box to continue.", "Spunta la casella per continuare."], off: ["Couldn’t reach us. Check your connection and try again.", "Connessione assente. Controlla e riprova."] }, suN = nlIt ? 1 : 0, tsW = null;
  function signup() { if (!su.open) { su.showModal(); D.documentElement.style.overflow = "hidden"; $("su-h").focus({ preventScroll: true }); if (location.hash !== "#sign-up") history.pushState({ su: 1 }, "", location.pathname + location.search + "#sign-up"); } }
  function igOf(v) { v = v.trim(); var q = /instagram\.com\/([A-Za-z0-9._]{1,30})/i.exec(v); return (q ? q[1] : v.replace(/^@+/, "").replace(/\/$/, "")).toLowerCase(); }
  if (su) (function () {
    var f = su.querySelector("form"), e = $("su-e"), n = $("su-n"), i = $("su-i"), a = $("su-a"), b = f.querySelector("[data-send]"), label = b.textContent, box = $("su-ts"), key = box.dataset.key, note = $("su-note");
    su.addEventListener("close", function () { D.documentElement.style.overflow = ""; if (location.hash === "#sign-up") history.replaceState(null, "", location.pathname + location.search); });
    su.querySelector("[data-shut]").addEventListener("click", function () { su.close(); }); addEventListener("popstate", function () { if (location.hash === "#sign-up") signup(); else if (su.open) su.close(); });
    try { var me = JSON.parse(localStorage.getItem("pp_me") || "null"); if (me) { n.value = me.name || ""; i.value = igOf(me.ig || ""); } } catch (x) {}
    i.addEventListener("blur", function () { i.value = igOf(i.value); });
    [n, i, a].forEach(function (el) { el.addEventListener("input", function () { el.removeAttribute("aria-invalid"); e.textContent = ""; }); });
    if (PR || INV) fetch(PR ? "/api/pr/who?pr=" + encodeURIComponent(PR) : "/api/invite?c=" + INV).then(function (r) { return r.json(); }).then(function (r) { var w = r.first || r.from; if (r.ok && w) { note.textContent = nlIt ? "Ti ha invitato " + w + "." : w + " invited you."; note.hidden = false; } }).catch(function () {});
    if (key) { window.ppTs = function () { try { tsW = turnstile.render("#su-ts", { sitekey: key, theme: "light", size: "flexible" }); } catch (x) {} }; var sc = D.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ppTs&render=explicit"; sc.async = true; D.head.append(sc); }
    function bad(el, k) { el.setAttribute("aria-invalid", "true"); e.textContent = suW[k][suN]; el.focus(); }
    f.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (b.disabled) return; var ig = igOf(i.value), nm = n.value.trim(); i.value = ig; e.textContent = "";
      if (nm.length < 2) return bad(n, "name"); if (!ig) return bad(i, "ig"); if (!/^[a-z0-9._]{1,30}$/.test(ig)) return bad(i, "igx"); if (!a.checked) return bad(a, "age");
      b.disabled = true; b.textContent = nlIt ? "Un momento…" : "One moment…"; var gone = false;
      fetch("/api/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: nm, ig: ig, phone: "", intro: "", website: $("su-x").value, turnstile: window.turnstile && tsW !== null ? turnstile.getResponse(tsW) : "", age: true, rules: true, lang: nlIt ? "it" : "en", invite: INV || undefined, pr: PR || undefined }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (r) {
          if (!r.token) { e.textContent = r.error || nlW.err[suN]; try { if (tsW !== null) turnstile.reset(tsW); } catch (x) {} return; }
          try { localStorage.setItem("pp_token", r.token); localStorage.setItem("pp_me", JSON.stringify({ name: nm, ig: "@" + ig })); } catch (x) {}
          gone = true; location.href = (nlIt ? "/biglietto.html" : "/ticket.html") + "?t=" + encodeURIComponent(r.token);
        }).catch(function () { e.textContent = suW.off[suN]; }).then(function () { if (!gone) { b.disabled = false; b.textContent = label; } });
    });
    addEventListener("pageshow", function (x) { if (x.persisted) { b.disabled = false; b.textContent = label; } });
    if (/^#(sign-up|request)$/.test(location.hash) || PR || INV) signup();
  })();
  // somebody who already signed up on this phone gets their own page back
  try { var tk = localStorage.getItem("pp_token"), hb = D.querySelector(".hb"); if (tk && hb && D.body.dataset.ev) { hb.href = (nlIt ? "/biglietto.html" : "/ticket.html") + "?t=" + encodeURIComponent(tk); hb.textContent = nlIt ? "Il mio biglietto" : "My ticket"; hb.removeAttribute("data-notify"); hb.removeAttribute("target"); hb.classList.add("mine"); } } catch (x) {}
  if (!su && /^#(sign-up|request)$/.test(location.hash)) setTimeout(mail, 300); // an old sign-up link while no event is open: the email field
  function mail() { if (su) return signup(); (innerWidth < 800 ? nlF : D.querySelector(".edition-info")).scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" }); nlI.focus({ preventScroll: true }); }
  if (nlF) nlF.addEventListener("submit", function (e) {
    e.preventDefault(); var b = nlF.querySelector("button"), v = nlI.value.trim(), ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); nlI.setAttribute("aria-invalid", String(!ok));
    if (!ok) { say("email"); nlI.focus(); return; } if (b.disabled) return; b.disabled = true; say("busy");
    fetch("/api/updates/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: v, lang: nlIt ? "it" : "en" }) }).then(function (r) { return r.json(); }).catch(function () { return {}; }).then(function (r) {
      b.disabled = false; if (!r.ok) { say(r.error); nlI.focus(); return; }
      var t = D.createElement("b"); t.textContent = nlIt ? "Sei in lista" : "You’re on the list"; nlS.textContent = ""; nlS.append(t, nlIt ? "Ti scriviamo tema e data." : "We email you the theme and date."); nlF.classList.add("ok"); nlS.tabIndex = -1; nlS.focus({ preventScroll: true });
    });
  });
  D.querySelectorAll("[data-notify]").forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); mail(); }); });
  function go(to) {
    if (to === "mail") return mail(); var e = D.querySelector(to), q = to.indexOf("details") > -1; if (!e) return;
    if (q) { e.open = true; e.querySelector("summary").focus({ preventScroll: true }); }
    e.scrollIntoView({ block: q ? "center" : "start", behavior: calm() ? "auto" : "smooth" });
  }
  D.querySelectorAll(".gr9 figure").forEach(function (f) {
    var i = f.querySelector("img"); f.classList.add("tap"); i.tabIndex = 0; i.setAttribute("role", "link");
    f.addEventListener("click", function () { go(f.dataset.go); }); i.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(f.dataset.go); } });
  });
  D.querySelectorAll(".thm button").forEach(function (b) { b.addEventListener("click", function () { go("mail"); }); });
  var rc = D.querySelector(".rc"); if (rc) rc.addEventListener("click", function () { go(".qa details:nth-of-type(1)"); });
  var top = D.querySelector(".top"), first = $("top"); function stuck() { top.classList.toggle("stuck", scrollY > first.offsetHeight - 90); } addEventListener("scroll", stuck, { passive: true }); stuck();
  // the other language is its own page: red sweeps over the screen, then it opens
  D.querySelectorAll("[data-lang]").forEach(function (b) { var l = b.dataset.lang, on = l === (L === "it" ? "it" : "en"); if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    b.addEventListener("click", function () {
      if (on) return; var to = l === "it" ? "/italian" : "/"; if (calm() || !b.animate) { location.href = to; return; }
      var x = D.createElement("div"), k, n, s = l === "it" ? 1 : -1; x.className = "fx-sw"; x.setAttribute("aria-hidden", "true"); x.innerHTML = "<i></i><i></i><i></i>"; D.body.append(x);
      for (k = x.children, n = 0; n < 3; n++) k[n].animate([{ transform: "translateX(" + -160 * s + "%) skewX(-12deg)" }, { transform: "translateX(0) skewX(-12deg)" }], { duration: 240, delay: n * 30, easing: "cubic-bezier(.7,0,.2,1)", fill: "both" });
      setTimeout(function () { location.href = to; }, 310);
    }); });
  addEventListener("pageshow", function (e) { if (e.persisted) D.querySelectorAll(".fx-sw").forEach(function (x) { x.remove(); }); });
  var M=$('mapb'),S=M.querySelector('svg'),U=$('umb'),tip=$('mtip'),PL=$('mpl'),B=[327.2,464,478.3,639.6],PG=[396.87,531.35],c=[0,0],u=1,u0=1,home=[0,0],d=null,moved=false,raf;
function size(){return[M.clientWidth,M.clientHeight]}
function base(){var z=size(),wide=z[0]>799,cx=(B[0]+B[2])/2,cy=(B[1]+B[3])/2;u0=wide?(B[3]-B[1])/(z[1]*.86):(B[2]-B[0])/(z[0]*.88);home=wide?[cx-z[0]*.19*u0,cy]:[cx,B[3]+z[1]*.035*u0-z[1]*u0/2]}
function at(p){var z=size();return[(p[0]-c[0])/u+z[0]/2,(p[1]-c[1])/u+z[1]/2]}
function put(x,y,k){u=Math.max(u0/9,Math.min(u0,k));var f=(u0-u)/u0*9/8;if(f<.001)c=home.slice();else c=[Math.max(B[0]-15,Math.min(B[2]+15,x)),Math.max(B[1]-15,Math.min(B[3]+15,y))];
var z=size();S.setAttribute('viewBox',[c[0]-z[0]*u/2,c[1]-z[1]*u/2,z[0]*u,z[1]*u].map(function(n){return n.toFixed(3)}).join(' '));M.classList.toggle('in',f>=.001);$('m-out').disabled=f<.001;$('m-in').disabled=u<=u0/8.99;var p=at(PG);PL.style.transform='translate('+p[0]+'px,'+p[1]+'px)';if(!tip.hidden)lit(1)}
var PB=PL.querySelector('b');PB.addEventListener('pointerenter',function(){lit(1)});PB.addEventListener('pointerleave',function(){lit(0)});
function lit(on){U.classList.toggle('on',!!on);tip.hidden=!on;if(on&&!PB.style.minWidth)PB.style.minWidth=PB.offsetWidth+'px';PB.textContent=on?'Perugia':'PerugiaParty';if(!on)PB.style.minWidth='';if(on){var r=U.getBoundingClientRect(),m=M.getBoundingClientRect();tip.style.left=(r.left+r.right)/2-m.left+'px';tip.style.top=Math.max(110,r.top-m.top-8)+'px'}}
function zoom(q,x,y){var z=size(),k=Math.max(u0/9,Math.min(u0,u*q));if(Math.abs(k-u)<1e-4)return false;var m=M.getBoundingClientRect(),i=x===undefined?at(PG):[x-m.left,y-m.top],g=[c[0]+(i[0]-z[0]/2)*u,c[1]+(i[1]-z[1]/2)*u];put(g[0]-(i[0]-z[0]/2)*k,g[1]-(i[1]-z[1]/2)*k,k);return true}
function fly(t){cancelAnimationFrame(raf);var a=[c[0],c[1],u],t0;if(calm())return put(t[0],t[1],t[2]);raf=requestAnimationFrame(function f(n){t0=t0||n;var p=Math.min(1,(n-t0)/800),e=1-Math.pow(1-p,3);var k=a[2]*Math.pow(t[2]/a[2],e),w=Math.abs(t[2]-a[2])<1e-6?e:(k-a[2])/(t[2]-a[2]);put(a[0]+(t[0]-a[0])*w,a[1]+(t[1]-a[1])*w,k);if(p<1)raf=requestAnimationFrame(f)})}
function near(){if(u<u0/3)return fly([home[0],home[1],u0]);var z=size(),k=u0/5;fly([PG[0]-(z[0]>799?z[0]*.19*k:0),PG[1]-(z[0]>799?0:z[1]*.22*k),k])}
M.addEventListener('wheel',function(e){if(!e.target.closest('.it,#umb'))return;if(zoom(Math.exp(Math.max(-60,Math.min(60,e.deltaMode?e.deltaY*18:e.deltaY))*.0035),e.clientX,e.clientY))e.preventDefault()},{passive:false});
M.addEventListener('pointerdown',function(e){moved=false;if(e.button||e.target.closest('button')||!M.classList.contains('in'))return;d=[e.clientX,e.clientY,c[0],c[1]]});
addEventListener('pointermove',function(e){if(!d)return;var x=e.clientX-d[0],y=e.clientY-d[1];if(!moved&&Math.hypot(x,y)<5)return;moved=true;M.classList.add('gr');put(d[2]-x*u,d[3]-y*u,u)});
['pointerup','pointercancel'].forEach(function(k){addEventListener(k,function(){d=null;M.classList.remove('gr')})});
U.addEventListener('pointerenter',function(){lit(1)});U.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse')lit(0)});U.addEventListener('focus',function(){lit(1)});U.addEventListener('blur',function(){lit(0)});
M.addEventListener('click',function(e){if(moved){moved=false;return}if(e.target.closest('#umb,.it,.pl'))near()});U.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();near()}});
$('m-in').onclick=function(){zoom(.6)};$('m-out').onclick=function(){zoom(1/.6)};
function fit(){base();put(home[0],home[1],u0)}fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(M);else addEventListener('resize',fit);
if(matchMedia('(hover:none)').matches&&window.IntersectionObserver)new IntersectionObserver(function(a){lit(a[0].isIntersecting)},{threshold:.5}).observe(M);

})();
