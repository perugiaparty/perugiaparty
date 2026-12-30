// Draws the poster at the top of an email: the photo with the title set into it, in the PerugiaParty letters.
// ppPoster("/mail/news.jpg", "Neon Night") gives a JPEG in base64. The admin panel saves it in updates_posters.
// ppPoster("/mail/off.jpg", "Neon Night", "5€ off") puts the deal in a red band over the full width, with the name under it.
window.ppPoster = async function (photo, title, deal, family) {
  family = family || "Anton";
  var W = 1080, H = 1350, M = 60, room = W - 2 * M, img = new Image(), c = document.createElement("canvas"), x = c.getContext("2d");
  await new Promise(function (ok, no) { img.onload = ok; img.onerror = no; img.src = photo; }); await document.fonts.load("100px " + family, title + (deal || "")); // the deal too: without a title nothing else asks for the letters
  c.width = W; c.height = H; x.drawImage(img, 0, 0, W, H); x.font = "100px " + family;
  if (deal) {
    deal = deal.toUpperCase(); title = String(title).trim().toUpperCase();
    var ds = Math.min(room / x.measureText(deal).width * 100, 400), ns = title ? Math.min(room / x.measureText(title).width * 100, 130) : 0;
    x.font = ds + "px " + family; var db = x.measureText(deal); x.font = (ns || 1) + "px " + family; var nb = x.measureText(title);
    var strip = title ? nb.actualBoundingBoxAscent + 48 + 24 : 0, band = db.actualBoundingBoxAscent + 2 * 52, top = H - strip - band;
    x.fillStyle = "#090909"; x.fillRect(0, top, W, H - top); x.fillStyle = "#b90000"; x.fillRect(0, top, W, band);
    x.fillStyle = "#fff"; x.textBaseline = "alphabetic"; x.font = ds + "px " + family; x.fillText(deal, M + db.actualBoundingBoxLeft, top + band - 52);
    if (title) { x.font = ns + "px " + family; x.fillText(title, M + nb.actualBoundingBoxLeft, H - 24); }
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
  }
  var parts = String(title).toUpperCase().split("\n").map(function (p) { return p.trim().split(/\s+/).filter(Boolean).slice(0, 12); }).filter(function (p) { return p.length; });
  var tall = 480 / parts.length * (parts.length > 1 ? 1.2 : 1), lines = [];
  parts.forEach(function (words) { // every way to break it in at most three lines: the biggest letters win
    var best = null;
    for (var m = 0; m < 1 << (words.length - 1); m++) {
      var L = [words[0]]; for (var i = 1; i < words.length; i++) if (m >> (i - 1) & 1) L.push(words[i]); else L[L.length - 1] += " " + words[i];
      if (L.length > 3) continue;
      var w = Math.max.apply(null, L.map(function (l) { return x.measureText(l).width; })), size = Math.min(room / w * 100, tall / (L.length * 0.98));
      if (!best || size > best.size * 1.04) best = { size: size, L: L };
    }
    best.L.forEach(function (l) { lines.push({ t: l, size: best.size }); });
  });
  x.fillStyle = "#fff"; x.textBaseline = "alphabetic";
  var y = H - 34; lines.reverse().forEach(function (l) { x.font = l.size + "px " + family; var b = x.measureText(l.t); x.fillText(l.t, M + b.actualBoundingBoxLeft, y); y -= b.actualBoundingBoxAscent + 34; });
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
};
// The two colours of a theme, read from its flyer: the strongest one, and a very dark tone of it. No flyer: the PerugiaParty red.
async function ppColors(flyer) {
  var red = [185, 0, 0], mix = function (c) { return c.map(function (n) { return 5 + n * 0.1; }); }; if (!flyer) return { color: red, back: [9, 9, 9] };
  var img = await ppImage(flyer), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  c.width = 60; c.height = Math.max(1, Math.round(60 * img.naturalHeight / img.naturalWidth)); x.drawImage(img, 0, 0, c.width, c.height);
  var d = x.getImageData(0, 0, c.width, c.height).data, bins = [];
  for (var i = 0; i < d.length; i += 4) {
    var R = d[i], G = d[i + 1], B = d[i + 2], hi = Math.max(R, G, B), lo = Math.min(R, G, B), sat = hi ? (hi - lo) / hi : 0; if (sat < 0.4 || hi < 80) continue;
    var h = hi === R ? (G - B) / (hi - lo) : hi === G ? 2 + (B - R) / (hi - lo) : 4 + (R - G) / (hi - lo), k = Math.round((h + 6) % 6 * 3) % 18, w = sat * sat * hi, b = bins[k] = bins[k] || [0, 0, 0, 0];
    b[0] += R * w; b[1] += G * w; b[2] += B * w; b[3] += w;
  }
  var best = bins.filter(Boolean).sort(function (a, b) { return b[3] - a[3]; })[0]; if (!best) return { color: red, back: [9, 9, 9] };
  // clearer than the average on the flyer, which is always a little grey
  var a = best.slice(0, 3).map(function (n) { return n / best[3]; }), top = Math.max.apply(null, a), low = Math.min.apply(null, a) * 0.6, col = a.map(function (n) { return (n - low) / (top - low) * 235; });
  return { color: col, back: mix(col) };
}
function ppImage(src) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = src; }); }
// "The next theme is out": the name of the theme, and under it a photo in the colour of that theme.
// ppTheme("/mail/news.jpg", "Alcoholiday", flyer) gives { jpg, color, back, night_en, night_it } for theme_save (the last two are rows of kind night_en and night_it). The fourth value is { en, it }: /mail/grid_en.jpg and /mail/grid_it.jpg. No logo: Matt took it out. Any photo works, the flyer is only used for its colour.
window.ppTheme = async function (photo, name, flyer, grid) {
  grid = grid || {};
  var col = await ppColors(flyer), C = col.color, K = col.back, W = 1080, H = name ? 1180 : 1080, M = 60, room = W - 2 * M, c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  var hex = function (v) { return "#" + v.map(function (n) { return Math.round(n).toString(16).padStart(2, "0"); }).join(""); }, img = await ppImage(photo);
  await document.fonts.load("100px Anton", name || "A"); c.width = W; c.height = H; x.font = "100px Anton";
  var words = String(name || "").toUpperCase().trim().split(/\s+/).filter(Boolean).slice(0, 12), best = null;
  for (var m = 0; words.length && m < 1 << (words.length - 1); m++) {
    var L = [words[0]]; for (var i = 1; i < words.length; i++) if (m >> (i - 1) & 1) L.push(words[i]); else L[L.length - 1] += " " + words[i];
    if (L.length > 3) continue;
    var size = Math.min(room / Math.max.apply(null, L.map(function (l) { return x.measureText(l).width; })) * 100, 430 / L.length); if (!best || size > best.size * 1.04) best = { size: size, L: L };
  }
  var y = 64, lines = []; x.textBaseline = "alphabetic";
  if (best) best.L.forEach(function (l) { x.font = best.size + "px Anton"; var b = x.measureText(l); y += b.actualBoundingBoxAscent; lines.push([l, M + b.actualBoundingBoxLeft, y]); y += 30; }); else y = 0;
  // the photo fills the rest, a little under the letters, from its top down
  var t = Math.max(0, Math.round(y - 60)), h = H - t, k = Math.max(W / img.naturalWidth, h / img.naturalHeight); x.imageSmoothingQuality = "high";
  x.drawImage(img, (W - img.naturalWidth * k) / 2, t, img.naturalWidth * k, img.naturalHeight * k);
  var p = x.getImageData(0, t, W, h), d = p.data, table = [];
  for (var v = 0; v < 256; v++) { var q = v / 255; table.push([0, 1, 2].map(function (n) { return q < 0.62 ? K[n] + (C[n] - K[n]) * q / 0.62 : C[n] + (245 - C[n]) * (q - 0.62) / 0.38 * 0.85; })); }
  for (var j = 0; j < d.length; j += 4) { var g = table[Math.round(0.35 * d[j] + 0.5 * d[j + 1] + 0.15 * d[j + 2])]; d[j] = g[0]; d[j + 1] = g[1]; d[j + 2] = g[2]; }
  x.fillStyle = hex(K); x.fillRect(0, 0, W, H); x.putImageData(p, 0, t);
  var fade = function (from, to) { var f = x.createLinearGradient(0, from, 0, to), rgb = K.map(Math.round).join(","); f.addColorStop(0, "rgba(" + rgb + ",1)"); f.addColorStop(1, "rgba(" + rgb + ",0)"); x.fillStyle = f; x.fillRect(0, Math.min(from, to), W, Math.abs(to - from)); };
  if (best) fade(t, t + 200); fade(H, H - 260);
  x.fillStyle = "#fff"; lines.forEach(function (l) { x.font = best.size + "px Anton"; x.fillText(l[0], l[1], l[2]); });
  var light = function (a) { var l = a.map(function (n) { n /= 255; return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4); }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
  while (1.05 / (light(C) + 0.05) < 4.7) C = C.map(function (n) { return n * 0.96; }); // the button keeps white letters readable
  return { jpg: c.toDataURL("image/jpeg", 0.82).split(",")[1], color: hex(C), back: hex(K), night_en: grid.en && await ppGrid(grid.en, table), night_it: grid.it && await ppGrid(grid.it, table) };
};
// the four red photos under every email, in the colour of the theme too. The words in it stay white
async function ppGrid(src, table) {
  var img = await ppImage(src), c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true }); c.width = img.naturalWidth; c.height = img.naturalHeight; x.drawImage(img, 0, 0);
  var p = x.getImageData(0, 0, c.width, c.height), d = p.data;
  for (var j = 0; j < d.length; j += 4) { if (d[j + 1] > 215 && d[j + 2] > 215) continue; var g = table[Math.round(255 * Math.min(1, Math.min(1, d[j] / 185) * 0.62 + (d[j + 1] + d[j + 2]) / 2 / 235 * 0.38))]; d[j] = g[0]; d[j + 1] = g[1]; d[j + 2] = g[2]; }
  x.putImageData(p, 0, 0); return c.toDataURL("image/jpeg", 0.76).split(",")[1];
}
