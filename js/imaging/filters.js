/* ============================================================
   SURFACE INSPECTION FILTERS
   Each returns {width,height,data} RGBA for overlay compositing.
   ============================================================ */

function lumArray(img) {
  var n = img.width * img.height, L = new Float32Array(n);
  for (var i = 0, j = 0; i < n; i++, j += 4) {
    L[i] = 0.299 * img.data[j] + 0.587 * img.data[j + 1] + 0.114 * img.data[j + 2];
  }
  return L;
}

/* O(N) box blur via integral image */
function boxBlur(L, W, H, r) {
  var I = new Float64Array((W + 1) * (H + 1));
  for (var y = 0; y < H; y++) {
    var rowSum = 0;
    for (var x = 0; x < W; x++) {
      rowSum += L[y * W + x];
      I[(y + 1) * (W + 1) + (x + 1)] = I[y * (W + 1) + (x + 1)] + rowSum;
    }
  }
  var out = new Float32Array(W * H);
  for (var yy = 0; yy < H; yy++) {
    var y0 = Math.max(0, yy - r), y1 = Math.min(H - 1, yy + r);
    for (var xx = 0; xx < W; xx++) {
      var x0 = Math.max(0, xx - r), x1 = Math.min(W - 1, xx + r);
      var s = I[(y1 + 1) * (W + 1) + (x1 + 1)] - I[y0 * (W + 1) + (x1 + 1)]
            - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0];
      out[yy * W + xx] = s / ((y1 - y0 + 1) * (x1 - x0 + 1));
    }
  }
  return out;
}

function blankRGBA(W, H) {
  return { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
}

/* heat colormap 0..1 -> [r,g,b] (dark blue -> cyan -> yellow -> red) */
function heat(t) {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  var r, g, b;
  if (t < 0.34)      { var u = t / 0.34;        r = 20 + u * 10;  g = 40 + u * 170; b = 120 + u * 110; }
  else if (t < 0.67) { var u2 = (t - 0.34) / 0.33; r = 30 + u2 * 220; g = 210;      b = 230 - u2 * 210; }
  else               { var u3 = (t - 0.67) / 0.33; r = 250;        g = 210 - u3 * 175; b = 20; }
  return [r, g, b];
}

/* --- 1. Surface detail: amplified high-pass. Reveals scratches, print
       lines and texture the eye skips over. --- */
function filterDetail(img, gain) {
  gain = gain || 7;
  var W = img.width, H = img.height;
  var L = lumArray(img);
  var r = Math.max(2, Math.round(Math.min(W, H) / 190));
  var B = boxBlur(L, W, H, r);
  var out = blankRGBA(W, H);
  for (var i = 0; i < W * H; i++) {
    var d = (L[i] - B[i]) * gain + 128;
    d = d < 0 ? 0 : d > 255 ? 255 : d;
    var j = i * 4;
    out.data[j] = out.data[j + 1] = out.data[j + 2] = d;
    out.data[j + 3] = 255;
  }
  return out;
}

/* --- 2. Scratch map: gradient magnitude, contrast-stretched and colorised.
       Linear features stand out against the card's own texture. --- */
function filterScratch(img) {
  var W = img.width, H = img.height;
  var L = lumArray(img);
  var base = boxBlur(L, W, H, Math.max(2, Math.round(Math.min(W, H) / 160)));
  var hp = new Float32Array(W * H);
  for (var i = 0; i < W * H; i++) hp[i] = L[i] - base[i];

  var mag = new Float32Array(W * H);
  var vals = [];
  for (var y = 1; y < H - 1; y++) {
    for (var x = 1; x < W - 1; x++) {
      var o = y * W + x;
      var gx = -hp[o - W - 1] - 2 * hp[o - 1] - hp[o + W - 1]
               + hp[o - W + 1] + 2 * hp[o + 1] + hp[o + W + 1];
      var gy = -hp[o - W - 1] - 2 * hp[o - W] - hp[o - W + 1]
               + hp[o + W - 1] + 2 * hp[o + W] + hp[o + W + 1];
      var m = Math.sqrt(gx * gx + gy * gy);
      mag[o] = m;
      if ((x + y) % 7 === 0) vals.push(m);
    }
  }
  vals.sort(function (a, b) { return a - b; });
  var hi = vals.length ? vals[Math.floor(vals.length * 0.985)] : 1;
  if (hi < 1e-3) hi = 1;

  var out = blankRGBA(W, H);
  for (var k = 0; k < W * H; k++) {
    var t = mag[k] / hi;
    var j = k * 4;
    if (t < 0.22) { out.data[j] = 12; out.data[j+1] = 14; out.data[j+2] = 20; out.data[j+3] = 255; continue; }
    var c = heat(Math.min(1, (t - 0.22) / 0.78));
    out.data[j] = c[0]; out.data[j+1] = c[1]; out.data[j+2] = c[2]; out.data[j+3] = 255;
  }
  return out;
}

/* --- 3. Gloss / relief: isolates specular highlights. Pits, dents and
       creases catch light differently from the flat surface. --- */
function filterGloss(img) {
  var W = img.width, H = img.height;
  var L = lumArray(img);
  var wide = boxBlur(L, W, H, Math.max(4, Math.round(Math.min(W, H) / 45)));
  var out = blankRGBA(W, H);
  var diffs = [];
  var D = new Float32Array(W * H);
  for (var i = 0; i < W * H; i++) {
    D[i] = L[i] - wide[i];
    if (i % 11 === 0) diffs.push(Math.abs(D[i]));
  }
  diffs.sort(function (a, b) { return a - b; });
  var hi = diffs.length ? diffs[Math.floor(diffs.length * 0.99)] : 1;
  if (hi < 1e-3) hi = 1;

  for (var k = 0; k < W * H; k++) {
    var t = D[k] / hi;                    // -1 (recessed) .. +1 (raised/shiny)
    var j = k * 4;
    out.data[j + 3] = 255;
    if (t > 0.30) {                       // specular high
      var s = Math.min(1, (t - 0.30) / 0.70);
      out.data[j] = 255; out.data[j+1] = 235 - s * 90; out.data[j+2] = 60 - s * 60;
    } else if (t < -0.30) {               // shadowed low - pits, dents
      var s2 = Math.min(1, (-t - 0.30) / 0.70);
      out.data[j] = 60 + s2 * 40; out.data[j+1] = 120 + s2 * 90; out.data[j+2] = 255;
    } else {
      var g = 22 + (t + 0.30) * 40;
      out.data[j] = g; out.data[j+1] = g; out.data[j+2] = g + 6;
    }
  }
  return out;
}

/* --- 4. Blotch map: block-level deviation from the card's overall tone.
       Stains, creases, water damage and print blemishes show as regions. --- */
function filterBlotch(img) {
  var W = img.width, H = img.height;
  var L = lumArray(img);
  var wide = boxBlur(L, W, H, Math.max(6, Math.round(Math.min(W, H) / 22)));
  var mean = 0;
  for (var i = 0; i < W * H; i++) mean += wide[i];
  mean /= (W * H);
  var sd = 0;
  for (var i2 = 0; i2 < W * H; i2++) { var d = wide[i2] - mean; sd += d * d; }
  sd = Math.sqrt(sd / (W * H)) || 1;

  var out = blankRGBA(W, H);
  for (var k = 0; k < W * H; k++) {
    var z = Math.abs(wide[k] - mean) / sd;
    var t = Math.min(1, z / 3);
    var j = k * 4;
    out.data[j + 3] = 255;
    if (z < 1.0) { out.data[j] = 16; out.data[j+1] = 18; out.data[j+2] = 24; continue; }
    var c = heat(t);
    out.data[j] = c[0]; out.data[j+1] = c[1]; out.data[j+2] = c[2];
  }
  return out;
}

var INSPECT_FILTERS = {
  detail:  { name: 'Surface detail', fn: filterDetail,  hint: 'Amplified high-pass. Scratches, print lines and texture the eye glosses over.' },
  scratch: { name: 'Scratch map',    fn: filterScratch, hint: 'Edge energy. Bright streaks are linear defects — scratches and creases.' },
  gloss:   { name: 'Gloss & relief', fn: filterGloss,   hint: 'Amber = raised or shiny, blue = recessed. Reveals pits, dents and gloss loss.' },
  blotch:  { name: 'Blotch map',     fn: filterBlotch,  hint: 'Regional tone deviation. Highlights stains, water damage and print blemishes.' }
};

/* quick numeric summary of what a filter found, for the inspector readout */
function inspectStats(img, bounds) {
  var b = bounds || { left: 0, top: 0, right: img.width - 1, bottom: img.height - 1 };
  var L = lumArray(img);
  var W = img.width;
  var base = boxBlur(L, W, img.height, Math.max(2, Math.round(Math.min(W, img.height) / 170)));
  var res = [];
  for (var y = b.top; y <= b.bottom; y++) {
    for (var x = b.left; x <= b.right; x++) {
      res.push(Math.abs(L[y * W + x] - base[y * W + x]));
    }
  }
  if (!res.length) return { rough: 0, hotspots: 0 };
  var m = 0;
  for (var i = 0; i < res.length; i++) m += res[i];
  m /= res.length;
  // Threshold against the typical (median) texture level, not the mean:
  // a strong defect drags the mean upward and would otherwise mask itself.
  var sorted = res.slice().sort(function (a, b) { return a - b; });
  var med = sorted[Math.floor(sorted.length / 2)];
  var thresh = Math.max(med * 3.5 + 8, 18);
  var strong = 0;
  for (var k = 0; k < res.length; k++) if (res[k] > thresh) strong++;
  return { rough: m, median: med, hotspots: strong / res.length };
}
