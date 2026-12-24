// From the "5 euro off" email: /#off says it above the form. The five euro itself is decided by the site, from the Instagram.
(function () {
  if (location.hash !== "#off") return;
  history.replaceState(null, "", location.pathname + location.search + "#request");
  var it = document.documentElement.lang.slice(0, 2) === "it";
  window.ppOff = { note: function (show) { show(it ? "<b>5€ di sconto.</b><span>Iscriviti con lo stesso Instagram dell’ultima volta.</span>" : "<b>5€ off.</b><span>Sign up with the same Instagram as last time.</span>", "invite"); return true; } };
})();
