// Sends the email address from "Get notified" to the site. ppMail(email, lang, place) gives back {ok} or {error}.
// "place" is where Cloudflare's human check may show itself, only when it needs a tap.
(function () {
  var key, box, waiting, loading; if (window.ppEv && window.ppEv.published) key = window.ppEv.turnstile || null;
  function script() { return window.turnstile ? Promise.resolve() : loading || (loading = new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.onload = ok; s.onerror = function () { loading = null; s.remove(); no(); }; document.head.append(s); })); }
  function check(place, lang) {
    return (key === undefined ? fetch("/api/event").then(function (r) { return r.json(); }).then(function (d) { key = d.turnstile || null; }) : Promise.resolve()).then(function () {
      if (!key) return "";
      return script().then(function () {
        return new Promise(function (ok, no) {
          waiting = { ok: ok, no: no };
          if (box !== undefined) { turnstile.remove(box); }
          box = turnstile.render(place, { sitekey: key, language: lang, appearance: "interaction-only", callback: function (t) { waiting.ok(t); }, "error-callback": function () { waiting.no(); return true; } });
        });
      });
    });
  }
  window.ppHuman = check;
  window.ppWarm = function () { if (key) script().catch(function () {}); }; // already there when they press the button
  window.ppMail = function (email, lang, place) {
    return check(place, lang).then(function (t) {
      return fetch("/api/updates/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email, lang: lang, turnstile: t }) }).then(function (r) { return r.json(); });
    }, function () { return { error: "human" }; }).catch(function () { return { error: "network" }; });
  };
})();
