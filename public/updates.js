// Sends the email address from "Get notified" to the site. ppMail(email, lang, place, tap) gives back {ok} or {error}.
// "place" is where Cloudflare's human check may show itself, only when it needs a tap; then "tap" is called.
// The check starts when somebody touches the email field, so it is mostly done before they press the button.
(function () {
  var key, asked, loading, box, run, LIMIT = 20000, FRESH = 240000; if (window.ppEv && window.ppEv.published) key = window.ppEv.turnstile || null;
  function getKey() { return key !== undefined ? Promise.resolve(key) : asked || (asked = fetch("/api/event").then(function (r) { return r.json(); }).then(function (d) { return (key = d.turnstile || null); }).catch(function (e) { asked = null; throw e; })); }
  function script() { return window.turnstile ? Promise.resolve() : loading || (loading = new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.onload = ok; s.onerror = function () { loading = null; s.remove(); no(); }; document.head.append(s); })); }
  function begin(place, lang) {
    if (run && !run.used && run.place === place && place.isConnected && !(run.at && Date.now() - run.at > FRESH)) return run;
    var r = run = { place: place };
    r.token = getKey().then(function (k) {
      if (!k) return "";
      return script().then(function () {
        return new Promise(function (ok, no) {
          if (run !== r) return no();
          if (box !== undefined) { try { turnstile.remove(box); } catch (e) {} }
          box = turnstile.render(place, { sitekey: k, language: lang, appearance: "interaction-only",
            callback: function (t) { r.tap = false; r.at = Date.now(); ok(t); },
            "error-callback": function () { no(); return true; }, "timeout-callback": function () { no(); },
            "expired-callback": function () { if (run === r) run = null; },
            "before-interactive-callback": function () { r.tap = true; if (r.show) r.show(); } });
        });
      });
    });
    r.token.catch(function () { if (run === r) run = null; });
    return r;
  }
  function check(place, lang, tap, again) {
    var old = run, r = begin(place, lang), early = r === old, timer; r.used = true; r.show = tap; if (r.tap && tap) tap();
    return Promise.race([r.token, new Promise(function (ok, no) { // never wait for ever, only for somebody who still has to tap
      (function look() { timer = setTimeout(function () { if (r.tap) return look(); if (run === r) run = null; no(); }, LIMIT); })();
    })]).finally(function () { clearTimeout(timer); }).catch(function (e) { // a check that began early and went wrong gets one new try
      if (early && !again) return check(place, lang, tap, true); throw e;
    });
  }
  window.ppHuman = check;
  window.ppWarm = function (place, lang) { if (place) begin(place, lang); else getKey().then(function (k) { if (k) return script(); }).catch(function () {}); };
  window.ppMail = function (email, lang, place, tap) {
    return check(place, lang, tap).then(function (t) { // keepalive: also arrives when they leave the page right now
      return fetch("/api/updates/join", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email, lang: lang, turnstile: t }) }).then(function (r) { return r.json(); });
    }, function () { return { error: "human" }; }).catch(function () { return { error: "network" }; });
  };
})();
