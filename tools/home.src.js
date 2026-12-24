// The homepage when no event is open. Made by tools/make-home.cjs from tools/home.src.js, do not edit public/home/home.js by hand.
(function () {
  "use strict";
  var D = document, $ = function (i) { return D.getElementById(i); }, L = D.body.dataset.l;
  function calm() { return matchMedia("(prefers-reduced-motion:reduce)").matches; }
  function go(to) {
    if (to === "mail") to = "#next-edition"; var e = D.querySelector(to), q = to.indexOf("details") > -1; if (!e) return;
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
  /*MAP*/
})();
