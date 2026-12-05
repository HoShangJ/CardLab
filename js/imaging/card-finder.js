/* ============================================================
   CARD FINDER  (line-based quad detection)
   Real photos are rarely a card on a clean, evenly lit sheet. Vignetting,
   leather or wood grain, a keyboard at the top of the frame - all of these
   defeat "everything that differs from the background is card".

   What survives all of them is geometry: a card is four long straight
   edges meeting at a 63:88 rectangle. Lighting gradients are smooth and do
   not form straight lines; textures form short, random ones. So we:
     1. find straight lines (orientation-restricted Hough on colour edges),
     2. assemble every pair-of-pairs into a candidate quadrilateral,
     3. score each by how much of its perimeter is real edge, how close it is
        to the card aspect ratio and how strongly inside differs from outside,
     4. refine the winner to sub-pixel accuracy at full resolution.
   A game profile, when given, adds a small bonus for the expected border
   colour - it never overrides geometry.
   ============================================================ */

var CARD_AR = 63 / 88;

/* area-average downscale to max dimension S; returns planar float channels */
function cfWork(img, S) {
  var W = img.width, H = img.height;
  var f = Math.min(1, S / Math.max(W, H));
  var w = Math.max(8, Math.round(W * f)), h = Math.max(8, Math.round(H * f));
  var n = w * h, R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), C = new Float32Array(n);
  var fx = w / W, fy = h / H, d = img.data, ox = new Int32Array(W);
  for (var x0 = 0; x0 < W; x0++) ox[x0] = Math.min(w - 1, (x0 * fx) | 0);
  for (var y = 0, i = 0; y < H; y++) {
    var row = Math.min(h - 1, (y * fy) | 0) * w;
    for (var x = 0; x < W; x++, i += 4) {
      var o = row + ox[x];
      R[o] += d[i]; G[o] += d[i + 1]; B[o] += d[i + 2]; C[o]++;
    }
  }
  for (var k = 0; k < n; k++) { var c = C[k] || 1; R[k] /= c; G[k] /= c; B[k] /= c; }
  return { w: w, h: h, R: R, G: G, B: B, sx: W / w, sy: H / h };
}

function cfBlur(A, w, h) {
  // separable [1 2 1]/4, twice: cheap approximation of a small gaussian
  var T = new Float32Array(A.length), O = new Float32Array(A.length), x, y, i;
  for (var pass = 0; pass < 1; pass++) {
    var S = pass ? O : A;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var l = x > 0 ? S[i - 1] : S[i], r = x < w - 1 ? S[i + 1] : S[i];
      T[i] = (l + 2 * S[i] + r) * 0.25;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var u = y > 0 ? T[i - w] : T[i], dn = y < h - 1 ? T[i + w] : T[i];
      O[i] = (u + 2 * T[i] + dn) * 0.25;
    }
  }
  return O;
}

/* colour Sobel: per pixel, the channel with the largest gradient wins, so a
   yellow border on dark leather counts as strongly as a white one */
function cfGradient(wk) {
  var w = wk.w, h = wk.h, n = w * h;
  var ch = [cfBlur(wk.R, w, h), cfBlur(wk.G, w, h), cfBlur(wk.B, w, h)];
  var mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
  for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
    var i = y * w + x, best = -1, bx = 0, by = 0;
    for (var c = 0; c < 3; c++) {
      var P = ch[c];
      var sx = (P[i - w + 1] + 2 * P[i + 1] + P[i + w + 1]) - (P[i - w - 1] + 2 * P[i - 1] + P[i + w - 1]);
      var sy = (P[i + w - 1] + 2 * P[i + w] + P[i + w + 1]) - (P[i - w - 1] + 2 * P[i - w] + P[i - w + 1]);
      var m = sx * sx + sy * sy;
      if (m > best) { best = m; bx = sx; by = sy; }
    }
    mag[i] = Math.sqrt(best) * 0.25; gx[i] = bx; gy[i] = by;
  }
  return { mag: mag, gx: gx, gy: gy, ch: ch };
}

/* thin edges to one pixel so Hough peaks are sharp */
function cfNMS(g, w, h) {
  var out = new Uint8Array(w * h), mag = g.mag;
  for (var y = 2; y < h - 2; y++) for (var x = 2; x < w - 2; x++) {
    var i = y * w + x, m = mag[i];
    if (m <= 0) continue;
    var ax = Math.abs(g.gx[i]), ay = Math.abs(g.gy[i]), a, b;
    if (ay <= ax * 0.4142) { a = mag[i - 1]; b = mag[i + 1]; }
    else if (ax <= ay * 0.4142) { a = mag[i - w]; b = mag[i + w]; }
    else if ((g.gx[i] > 0) === (g.gy[i] > 0)) { a = mag[i - w - 1]; b = mag[i + w + 1]; }
    else { a = mag[i - w + 1]; b = mag[i + w - 1]; }
    if (m >= a && m >= b) out[i] = 1;
  }
  return out;
}

function cfPercentile(arr, mask, q) {
  var hist = new Uint32Array(512), total = 0;
  for (var i = 0; i < arr.length; i++) if (!mask || mask[i]) { hist[Math.min(511, arr[i] | 0)]++; total++; }
  var target = total * q, acc = 0;
  for (var b = 0; b < 512; b++) { acc += hist[b]; if (acc >= target) return b; }
  return 511;
}

var CF_COS = [], CF_SIN = [];
(function () { for (var t = 0; t < 180; t++) { CF_COS.push(Math.cos(t * Math.PI / 180)); CF_SIN.push(Math.sin(t * Math.PI / 180)); } })();

function cfHough(g, edge, w, h, thr) {
  var COS = CF_COS, SIN = CF_SIN, mag = g.mag, GX = g.gx, GY = g.gy;
  var D = Math.ceil(cfLen(w, h)), NR = 2 * D + 1;
  var acc = new Float32Array(180 * NR);
  for (var y = 2; y < h - 2; y++) for (var x = 2; x < w - 2; x++) {
    var i = y * w + x;
    if (!edge[i] || mag[i] < thr) continue;
    var phi = Math.atan2(GY[i], GX[i]) * 57.29577951308232;
    if (phi < 0) phi += 180;
    if (phi >= 180) phi -= 180;
    var wgt = Math.sqrt(Math.min(mag[i], thr * 6));
    var t0 = Math.round(phi);
    for (var dt = -3; dt <= 3; dt++) {
      var t = t0 + dt; if (t < 0) t += 180; if (t >= 180) t -= 180;
      var r = Math.round(x * COS[t] + y * SIN[t]) + D;
      acc[t * NR + r] += wgt * (dt === 0 ? 1 : (Math.abs(dt) === 1 ? 0.8 : (Math.abs(dt) === 2 ? 0.5 : 0.25)));
    }
  }
  return { acc: acc, D: D, NR: NR };
}

function cfPeaks(H, maxN, minSep) {
  var acc = H.acc, NR = H.NR, D = H.D, cand = [];
  for (var t = 0; t < 180; t++) for (var r = 1; r < NR - 1; r++) {
    var v = acc[t * NR + r];
    if (v <= 0) continue;
    if (v < acc[t * NR + r - 1] || v < acc[t * NR + r + 1]) continue;
    cand.push([v, t, r - D]);
  }
  cand.sort(function (a, b) { return b[0] - a[0]; });
  var out = [];
  for (var k = 0; k < cand.length && out.length < maxN; k++) {
    var c = cand[k], dup = false;
    for (var j = 0; j < out.length; j++) {
      var o = out[j], dth = Math.abs(o.t - c[1]), rr = c[2];
      if (dth > 90) { dth = 180 - dth; rr = -rr; }
      if (dth <= 4 && Math.abs(o.r - rr) <= minSep) { dup = true; break; }
    }
    if (!dup) out.push({ v: c[0], t: c[1], r: c[2] });
  }
  return out;
}

function cfLen(x, y) { return Math.sqrt(x * x + y * y); }
function cfAngDiff(a, b) { var d = Math.abs(a - b) % 180; return d > 90 ? 180 - d : d; }

function cfIntersect(L1, L2) {
  var c1 = CF_COS[L1.t], s1 = CF_SIN[L1.t], c2 = CF_COS[L2.t], s2 = CF_SIN[L2.t];
  var det = c1 * s2 - s1 * c2;
  if (Math.abs(det) < 1e-6) return null;
  return [(L1.r * s2 - s1 * L2.r) / det, (c1 * L2.r - L1.r * c2) / det];
}

function cfOrder(pts) {
  var cx = 0, cy = 0;
  pts.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var s = pts.slice().sort(function (a, b) { return Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx); });
  // rotate so the top-left (smallest x+y) comes first; result is TL,TR,BR,BL
  var k = 0, best = Infinity;
  for (var i = 0; i < 4; i++) { var v = s[i][0] + s[i][1]; if (v < best) { best = v; k = i; } }
  return [s[k], s[(k + 1) % 4], s[(k + 2) % 4], s[(k + 3) % 4]];
}

function cfConvex(q) {
  var sign = 0;
  for (var i = 0; i < 4; i++) {
    var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    var z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return false;
    var sg = z > 0 ? 1 : -1;
    if (!sign) sign = sg; else if (sg !== sign) return false;
  }
  return true;
}

function cfGeom(q) {
  var d = function (a, b) { return cfLen(q[b][0] - q[a][0], q[b][1] - q[a][1]); };
  var top = d(0, 1), bot = d(3, 2), lef = d(0, 3), rig = d(1, 2);
  var mw = (top + bot) / 2, mh = (lef + rig) / 2;
  var r = Math.min(mw, mh) / Math.max(mw, mh, 1e-6);
  var area = 0.5 * Math.abs(
    (q[0][0] * q[1][1] - q[1][0] * q[0][1]) + (q[1][0] * q[2][1] - q[2][0] * q[1][1]) +
    (q[2][0] * q[3][1] - q[3][0] * q[2][1]) + (q[3][0] * q[0][1] - q[0][0] * q[3][1]));
  var skew = Math.max(Math.abs(top - bot) / Math.max(top, bot, 1), Math.abs(lef - rig) / Math.max(lef, rig, 1));
  return { mw: mw, mh: mh, ratio: r, ratioErr: Math.abs(r - CARD_AR) / CARD_AR, area: area, skew: skew,
           landscape: mw > mh };
}

/* Fraction of a side backed by a real edge. "Real" means the gradient
   component ACROSS the side, within one pixel of it, clears a bar set well
   above the background texture. Merely having some gradient nearby is not
   enough: on leather or wood almost every pixel does. */
function cfSideSupport(g, w, h, a, b, T) {
  var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy);
  if (len < 4) return 0;
  var nx = -dy / len, ny = dx / len;
  var N = Math.max(14, Math.min(64, Math.round(len / 2.5))), pos = 0, neg = 0;
  for (var s = 0; s < N; s++) {
    var t = 0.1 + 0.8 * (s + 0.5) / N;          // skip the rounded corners
    var px0 = a[0] + dx * t, py0 = a[1] + dy * t, best = 0;
    for (var k = -1; k <= 1; k++) {
      var x = Math.round(px0 + nx * k), y = Math.round(py0 + ny * k);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      var i = y * w + x;
      var pr = (g.gx[i] * nx + g.gy[i] * ny) * 0.25;
      if (Math.abs(pr) > Math.abs(best)) best = pr;
    }
    if (Math.abs(best) >= T) { if (best > 0) pos++; else neg++; }
  }
  // A true cut edge has one polarity along its length (card brighter, or
  // darker, than what's beyond it). A line wandering diagonally across a
  // printed border band picks up both polarities, so mixed support counts
  // for less.
  return (Math.max(pos, neg) + 0.4 * Math.min(pos, neg)) / N;
}

function cfSideSupportFast(g, w, h, a, b, T) {
  var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1, hit = 0, N = 14;
  var nx = -dy / len, ny = dx / len;
  for (var s = 0; s < N; s++) {
    var t = 0.12 + 0.76 * (s + 0.5) / N;
    var x = Math.round(a[0] + dx * t), y = Math.round(a[1] + dy * t);
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
    var i = y * w + x;
    if (Math.abs(g.gx[i] * nx + g.gy[i] * ny) * 0.25 >= T) hit++;
  }
  return hit / N;
}

/* colour difference straight across each side: card vs whatever is outside */
function cfSideContrast(g, w, h, q, cx, cy) {
  var res = [];
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = q[sIdx], b = q[(sIdx + 1) % 4];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }   // point inward
    var off = Math.max(2, Math.round(Math.min(w, h) * 0.008)), vals = [];
    for (var s = 0; s < 16; s++) {
      var t = 0.15 + 0.7 * s / 15, px0 = a[0] + dx * t, py0 = a[1] + dy * t;
      var xi = Math.round(px0 + nx * off), yi = Math.round(py0 + ny * off);
      var xo = Math.round(px0 - nx * off), yo = Math.round(py0 - ny * off);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h || xo < 0 || yo < 0 || xo >= w || yo >= h) continue;
      var ii = yi * w + xi, io = yo * w + xo, C = g.ch;
      vals.push(Math.hypot(C[0][ii] - C[0][io], C[1][ii] - C[1][io], C[2][ii] - C[2][io]));
    }
    res.push(vals.length ? median(vals) : 0);
  }
  return res;
}

/* how well the band just inside the quad matches a profile's border colours */
function cfProfileMatch(wk, q, profileColors) {
  if (!profileColors || !profileColors.length) return 0;
  var cx = 0, cy = 0; q.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var cols = [];
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = q[sIdx], b = q[(sIdx + 1) % 4];
    for (var s = 0; s < 10; s++) {
      var t = 0.2 + 0.6 * s / 9;
      var px0 = a[0] + (b[0] - a[0]) * t, py0 = a[1] + (b[1] - a[1]) * t;
      // 2.5% of the way toward the centre: inside the printed border
      var x = Math.round(px0 + (cx - px0) * 0.025), y = Math.round(py0 + (cy - py0) * 0.025);
      if (x < 0 || y < 0 || x >= wk.w || y >= wk.h) continue;
      var i = y * wk.w + x;
      cols.push([wk.R[i], wk.G[i], wk.B[i]]);
    }
  }
  if (!cols.length) return 0;
  var best = 0;
  profileColors.forEach(function (pc) {
    var hit = 0;
    cols.forEach(function (c) { if (colorMatchesProfile(c, pc)) hit++; });
    best = Math.max(best, hit / cols.length);
  });
  return best;
}

/* hue/saturation/brightness test, deliberately tolerant of white balance */
function rgbToHsv(c) {
  var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
  var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, hh = 0;
  if (d > 1e-6) {
    if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4;
    hh *= 60; if (hh < 0) hh += 360;
  }
  return [hh, mx > 0 ? d / mx : 0, mx];
}
function colorMatchesProfile(c, pc) {
  var hsv = rgbToHsv(c);
  if (pc.sMax !== undefined && hsv[1] > pc.sMax) return false;
  if (pc.sMin !== undefined && hsv[1] < pc.sMin) return false;
  if (pc.vMin !== undefined && hsv[2] < pc.vMin) return false;
  if (pc.vMax !== undefined && hsv[2] > pc.vMax) return false;
  if (pc.h !== undefined) {
    var dh = Math.abs(hsv[0] - pc.h); dh = Math.min(dh, 360 - dh);
    if (dh > pc.hTol) return false;
  }
  return true;
}

/* Sub-pixel refinement of one side at analysis resolution.
   The side is split into segments; in each, colour profiles across the edge
   are taken at many positions and combined by MEDIAN, which wipes out
   surface texture (leather, wood, cloth) while keeping the cut, which is
   the same at every position. The steepest step of each segment's profile
   is located to sub-pixel precision and a line is fitted through them. */
function cfRefineSide(img, a, b, inward, R) {
  var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy);
  var ux = dx / len, uy = dy / len, nx = inward[0], ny = inward[1];
  var SEG = 10, M = 12, STEP = 0.5, tmp = [0, 0, 0], pts = [];
  var nD = Math.round(2 * R / STEP) + 1;
  for (var sg = 0; sg < SEG; sg++) {
    var tA = 0.12 + 0.76 * sg / SEG, tB = 0.12 + 0.76 * (sg + 1) / SEG;
    var prof = [];
    for (var di = 0; di < nD; di++) {
      var d = -R + di * STEP, cols = [];
      for (var m = 0; m < M; m++) {
        var t = tA + (tB - tA) * (m + 0.5) / M;
        var x = a[0] + dx * t + nx * d, y = a[1] + dy * t + ny * d;
        if (x < 0 || y < 0 || x > img.width - 1 || y > img.height - 1) continue;
        sampleBilinear(img, x, y, tmp);
        cols.push([tmp[0], tmp[1], tmp[2]]);
      }
      if (cols.length < M / 2) { prof = null; break; }
      prof.push(medianColor(cols));
    }
    if (!prof) continue;
    // gradient magnitude of the median profile (colour distance over 1px)
    var G = [], k2 = Math.round(1 / STEP);
    for (var i = 0; i < prof.length; i++) {
      var lo = Math.max(0, i - k2), hi = Math.min(prof.length - 1, i + k2);
      G.push(colorDist(prof[lo], prof[hi]));
    }
    // strongest step, discounted with distance from the coarse estimate so a
    // stronger line nearby (a mat's grid, a printed rule) does not win
    var bi = -1, bv = 0, bw = 0, sig = R * 0.6;
    for (var j = 1; j < G.length - 1; j++) {
      var dd = (-R + j * STEP) / sig, wv = G[j] * Math.exp(-0.5 * dd * dd);
      if (wv > bw) { bw = wv; bv = G[j]; bi = j; }
    }
    if (bi < 1 || bv < 18) continue;
    var ga = G[bi - 1], gb = G[bi], gc = G[bi + 1], den = ga - 2 * gb + gc, sub = 0;
    if (Math.abs(den) > 1e-9) sub = 0.5 * (ga - gc) / den;
    if (!isFinite(sub) || Math.abs(sub) > 1) sub = 0;
    var off = -R + (bi + sub) * STEP;
    pts.push([((tA + tB) / 2) * len, off, bv]);
  }
  if (pts.length < 4) return null;
  var f = fitLine(pts.map(function (p) { return [p[0], p[1]]; }));
  if (!f) return null;

  var p0 = [a[0] + nx * f.b, a[1] + ny * f.b];
  var p1 = [a[0] + ux * len + nx * (f.a * len + f.b), a[1] + uy * len + ny * (f.a * len + f.b)];
  return { p0: p0, p1: p1, n: pts.length, of: SEG };
}

function cfLineIntersect(a0, a1, b0, b1) {
  var x1 = a0[0], y1 = a0[1], x2 = a1[0], y2 = a1[1], x3 = b0[0], y3 = b0[1], x4 = b1[0], y4 = b1[1];
  var den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-9) return null;
  var t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

/* Refine at a resolution where the card's long side is ~900 px. Native
   12 MP crops resolve every grain of a leather or wood surface into steps
   as strong as the cut; area-averaging down to this size removes that
   texture while sub-pixel location keeps the precision (0.1 px here is
   ~0.2 px in the original). */
function refineQuadNorm(img, quad) {
  var d = function (a, b) { return Math.hypot(quad[b][0] - quad[a][0], quad[b][1] - quad[a][1]); };
  var cardLong = Math.max(d(0, 3), d(1, 2), d(0, 1), d(2, 3));
  var f = cardLong > 1000 ? 900 / cardLong : 1;
  if (f >= 0.999) return refineQuad(img, quad);
  var wk = cfWork(img, Math.round(Math.max(img.width, img.height) * f));
  var n = wk.w * wk.h, data = new Uint8ClampedArray(n * 4);
  for (var i = 0, j = 0; i < n; i++, j += 4) { data[j] = wk.R[i]; data[j + 1] = wk.G[i]; data[j + 2] = wk.B[i]; data[j + 3] = 255; }
  var small = { width: wk.w, height: wk.h, data: data };
  // cfWork's pixel grid: output pixel o covers source [o*sx, (o+1)*sx)
  var toS = function (p) { return [(p[0] + 0.5) / wk.sx - 0.5, (p[1] + 0.5) / wk.sy - 0.5]; };
  var toB = function (p) { return [(p[0] + 0.5) * wk.sx - 0.5, (p[1] + 0.5) * wk.sy - 0.5]; };
  var r = refineQuad(small, quad.map(toS));
  return { quad: r.quad.map(toB), refined: r.refined };
}

function refineQuad(img, quad) {
  var cx = 0, cy = 0; quad.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var minSide = Math.min(cfLen(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]),
                         cfLen(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]));
  var R = Math.max(4, Math.round(minSide * 0.018));
  var lines = [], used = 0;
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = quad[sIdx], b = quad[(sIdx + 1) % 4];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }
    var r = cfRefineSide(img, a, b, [nx, ny], R);
    if (r && r.n >= r.of * 0.35) { lines.push([r.p0, r.p1]); used++; }
    else lines.push([a, b]);
  }
  var out = [];
  for (var k = 0; k < 4; k++) {
    var p = cfLineIntersect(lines[(k + 3) % 4][0], lines[(k + 3) % 4][1], lines[k][0], lines[k][1]);
    if (!p) return { quad: quad, refined: 0 };
    out.push(p);
  }
  // refinement should nudge, not jump: reject if any corner moved too far
  for (var j = 0; j < 4; j++) {
    if (cfLen(out[j][0] - quad[j][0], out[j][1] - quad[j][1]) > R * 2.2) return { quad: quad, refined: 0 };
  }
  return { quad: out, refined: used };
}

/* Card-boundary evidence per side: just outside should look like the
   surface, just inside should not; and the strip just inside the cut is the
   printed border, which is one colour all the way round on bordered cards. */
function cfBoundary(wk, quad) {
  var cx = 0, cy = 0; quad.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var gm = cfGeom(quad), minSide = Math.min(gm.mw, gm.mh);
  var far = Math.max(4, minSide * 0.085) + 3, terms = [], insides = [];
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = quad[sIdx], b = quad[(sIdx + 1) % 4];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny > 0) { nx = -nx; ny = -ny; }   // outward
    var ins = cfStrip(wk, a, b, nx, ny, -1.5);
    var surf = cfSurfStrip(wk, a, b, nx, ny, far);
    if (ins) insides.push(ins.col);
    var B = surf ? cfBoundaryAt(wk, a, b, nx, ny, 0, surf) : null;
    terms.push(B === null ? 0.6 : 0.25 + 0.75 * B);   // near the frame: cannot judge
  }
  var cons = 1;
  if (insides.length === 4) {
    var worst = 0;
    for (var i = 0; i < 4; i++) for (var j = i + 1; j < 4; j++) worst = Math.max(worst, colorDist(insides[i], insides[j]));
    cons = 1 - clamp((worst - 25) / 90, 0, 1);
  }
  var mean = (terms[0] + terms[1] + terms[2] + terms[3]) / 4;
  return { terms: terms, mean: mean, consistency: cons };
}

function cfScore(c, g, wk, w, h, thr, opts) {
  var sup = [];
  for (var s = 0; s < 4; s++) sup.push(cfSideSupport(g, w, h, c.quad[s], c.quad[(s + 1) % 4], thr));
  var mean = (sup[0] + sup[1] + sup[2] + sup[3]) / 4, mn = Math.min.apply(null, sup);
  var cxq = 0, cyq = 0; c.quad.forEach(function (pt) { cxq += pt[0] / 4; cyq += pt[1] / 4; });
  var con = cfSideContrast(g, w, h, c.quad, cxq, cyq);
  var conS = con.map(function (v) { return clamp(v / 36, 0, 1); });
  var conMean = (conS[0] + conS[1] + conS[2] + conS[3]) / 4;
  var edgeS = mean * clamp(mn / 0.35, 0.15, 1);
  var aspectS = Math.exp(-Math.pow(c.gm.ratioErr / 0.06, 2));
  var skewS = Math.exp(-Math.pow(c.gm.skew / 0.18, 2));
  var prof = opts && opts.profile ? cfProfileMatch(wk, c.quad, opts.profile.borderColors) : 0;
  var bd = cfBoundary(wk, c.quad);
  var ext = cfExtensionMean(g, w, h, c.quad, thr);
  c.support = sup; c.contrast = con; c.edge = edgeS; c.aspect = aspectS; c.profile = prof; c.skewS = skewS; c.conMean = conMean;
  c.boundary = bd; c.extension = ext;
  c.score = edgeS * (0.45 + 0.55 * aspectS) * (0.55 + 0.45 * conMean) * (0.75 + 0.25 * skewS) *
            (0.3 + 0.7 * bd.mean) * (0.8 + 0.2 * bd.consistency) * (1 - 0.85 * ext) *
            (1 + 0.25 * prof) * (c.frames ? Math.pow(0.6, c.frames) : 1);
  return c;
}

/* Does this side's line carry on past the card's corners? A card's cut
   stops at its corners; a table edge, a keyboard, or the grid printed on a
   cutting mat runs straight on. Returns the share of the extended line
   (10-45% of the side length beyond each end) that is still a strong edge,
   or null when too little of it is inside the photo to judge. */
function cfExtension(g, w, h, a, b, T) {
  var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy);
  if (len < 4) return null;
  var nx = -dy / len, ny = dx / len, hit = 0, tot = 0;
  for (var e = 0; e < 2; e++) {
    for (var s = 0; s < 14; s++) {
      var t = e === 0 ? -0.1 - 0.35 * s / 13 : 1.1 + 0.35 * s / 13;
      var px0 = a[0] + dx * t, py0 = a[1] + dy * t;
      if (px0 < 2 || py0 < 2 || px0 >= w - 2 || py0 >= h - 2) continue;
      tot++;
      for (var k = -1; k <= 1; k++) {
        var x = Math.round(px0 + nx * k), y = Math.round(py0 + ny * k), i = y * w + x;
        if (Math.abs((g.gx[i] * nx + g.gy[i] * ny) * 0.25) >= T) { hit++; break; }
      }
    }
  }
  return tot >= 6 ? hit / tot : null;
}
function cfExtensionMean(g, w, h, quad, T) {
  var v = [];
  for (var s = 0; s < 4; s++) { var e = cfExtension(g, w, h, quad[s], quad[(s + 1) % 4], T); if (e !== null) v.push(e); }
  return v.length ? v.reduce(function (p, q) { return p + q; }, 0) / v.length : 0;
}

/* A cutting mat or a tiled surface prints a lattice of evenly spaced
   parallel lines. Every one is a long, strong line and they crowd the card's
   own edges out of the candidate list. Find any family of five or more
   evenly spaced parallel lines and drop its members. */
function cfRemoveLattice(lines) {
  var drop = {}, seen = {};
  var maxV = 0; lines.forEach(function (l) { if (l.v > maxV) maxV = l.v; });
  for (var i = 0; i < lines.length; i++) {
    if (seen[lines[i].t] || lines[i].v < maxV * 0.2) continue;
    // family: strong lines within 2 degrees of this one, rho normalised to its angle
    var fam = [];
    for (var j = 0; j < lines.length; j++) {
      if (lines[j].v < maxV * 0.2) continue;
      var d = Math.abs(lines[i].t - lines[j].t), r = lines[j].r;
      if (d > 90) { d = 180 - d; r = -r; }
      if (d <= 2) fam.push({ k: j, r: r, v: lines[j].v });
    }
    seen[lines[i].t] = true;
    if (fam.length < 6) continue;
    fam.sort(function (a, b) { return a.r - b.r; });
    // longest run of lines at one steady spacing: a lattice is six or more
    // in a row, which a card's edges and printed frames never form
    var bestChain = [];
    for (var g2 = 1; g2 < fam.length; g2++) {
      var p = fam[g2].r - fam[g2 - 1].r;
      if (p < 8) continue;
      var tol = Math.max(1.5, p * 0.06);
      for (var st = 0; st < fam.length; st++) {
        var chain = [fam[st]], cur = fam[st].r;
        for (var q = st + 1; q < fam.length; q++) {
          var gap = fam[q].r - cur;
          if (gap < p - tol) continue;
          if (gap > p + tol) break;
          chain.push(fam[q]); cur = fam[q].r;
        }
        if (chain.length > bestChain.length) bestChain = chain;
      }
    }
    // printed lattices are uniform: members of similar strength
    if (bestChain.length >= 6) {
      var vs = bestChain.map(function (f) { return f.v; }).sort(function (a, b) { return a - b; });
      if (vs[0] >= vs[vs.length - 1] / 2.5) bestChain.forEach(function (f) { drop[f.k] = true; });
    }
  }
  return lines.filter(function (l, idx) { return !drop[idx]; });
}

/* support of a side shifted outward by `o` px, with polarity */
function cfShiftedSupport(g, w, h, a, b, nx, ny, o, T) {
  var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy);
  var N = Math.max(14, Math.min(64, Math.round(len / 2.5))), pos = 0, neg = 0;
  for (var s = 0; s < N; s++) {
    var t = 0.12 + 0.76 * (s + 0.5) / N;
    var px0 = a[0] + dx * t + nx * o, py0 = a[1] + dy * t + ny * o, best = 0;
    for (var k = -0.5; k <= 0.5; k += 1) {
      var x = Math.round(px0 + nx * k), y = Math.round(py0 + ny * k);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      var i = y * w + x, pr = (g.gx[i] * nx + g.gy[i] * ny) * 0.25;
      if (Math.abs(pr) > Math.abs(best)) best = pr;
    }
    if (Math.abs(best) >= T) { if (best > 0) pos++; else neg++; }
  }
  return { s: Math.max(pos, neg) / N, sign: pos >= neg ? 1 : -1 };
}

/* colour and texture of a thin strip parallel to a side, at offset o */
function cfStrip(wk, a, b, nx, ny, o) {
  var dx = b[0] - a[0], dy = b[1] - a[1], vals = [], rs = [], gs = [], bs = [], N = 24;
  for (var s = 0; s < N; s++) {
    var t = 0.15 + 0.7 * s / (N - 1);
    var x = Math.round(a[0] + dx * t + nx * o), y = Math.round(a[1] + dy * t + ny * o);
    if (x < 0 || y < 0 || x >= wk.w || y >= wk.h) continue;
    var i = y * wk.w + x;
    rs.push(wk.R[i]); gs.push(wk.G[i]); bs.push(wk.B[i]);
    vals.push(0.299 * wk.R[i] + 0.587 * wk.G[i] + 0.114 * wk.B[i]);
  }
  if (vals.length < 6) return null;
  var diffs = [];
  for (var k = 1; k < vals.length; k++) diffs.push(Math.abs(vals[k] - vals[k - 1]));
  var col = [median(rs), median(gs), median(bs)], sum = col[0] + col[1] + col[2] + 1e-6;
  return { lum: median(vals), tex: median(diffs), col: col, chroma: [col[0] / sum, col[1] / sum] };
}

/* How much a strip looks like the surface the card is lying on (0..1),
   judged against a strip sampled well outside any border. Surfaces keep
   their hue and their texture under shadow or glare; card stock either has
   a different hue (coloured border) or is much smoother (silver, black or
   white stock). */
function cfSurfaceLike(strip, surf) {
  var relB = strip.tex / (strip.lum + 10), relS = surf.tex / (surf.lum + 10);
  var chromaD = cfLen(strip.chroma[0] - surf.chroma[0], strip.chroma[1] - surf.chroma[1]);
  var hue = Math.exp(-Math.pow(chromaD / 0.035, 2));
  var lumD = Math.abs(strip.lum - surf.lum);
  if (relS > 0.04) {
    // textured surface: texture survives shadow and glare, so it decides
    var tex = clamp((relB / relS - 0.3) / 0.5, 0, 1);
    return hue * tex * Math.exp(-Math.pow(lumD / 90, 2));
  }
  // smooth surface (paper, desk, mat): a much darker strip of the same hue
  // is a shadow; one slightly darker or lighter is a border of similar stock
  if (strip.lum < surf.lum - 35) return hue * 0.9;
  return hue * Math.exp(-Math.pow(lumD / 18, 2));
}
function cfIsSurface(strip, surf) { return cfSurfaceLike(strip, surf) > 0.5; }

/* distance from a side's midpoint to the image frame along its outward normal */
function cfToFrame(w, h, a, b, nx, ny) {
  var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, d = Infinity;
  if (nx > 1e-6) d = Math.min(d, (w - 1 - mx) / nx); else if (nx < -1e-6) d = Math.min(d, mx / -nx);
  if (ny > 1e-6) d = Math.min(d, (h - 1 - my) / ny); else if (ny < -1e-6) d = Math.min(d, my / -ny);
  return d;
}

/* The surface beyond a side. Normally sampled well past any border; for a
   photo cropped close to the card, the last strip before the frame is the
   only surface there is. */
function cfSurfStrip(wk, a, b, nx, ny, far) {
  var st = cfStrip(wk, a, b, nx, ny, far) || cfStrip(wk, a, b, nx, ny, far * 0.75);
  if (st) return st;
  var toF = cfToFrame(wk.w, wk.h, a, b, nx, ny);
  return toF >= 4 ? cfStrip(wk, a, b, nx, ny, toF - 1.5) : null;
}

/* boundary likelihood for an edge at offset o along an outward normal */
function cfBoundaryAt(wk, a, b, nx, ny, o, surf) {
  var so = 0, si = 0, no = 0, ni = 0, k, st;
  for (k = 1.5; k <= 3.5; k += 1) { st = cfStrip(wk, a, b, nx, ny, o + k); if (st) { so += cfSurfaceLike(st, surf); no++; } }
  for (k = 1; k <= 2; k += 1)     { st = cfStrip(wk, a, b, nx, ny, o - k); if (st) { si += cfSurfaceLike(st, surf); ni++; } }
  if (!no || !ni) return null;
  return (so / no) * (1 - si / ni);
}

function cfExpandOuter(g, w, h, quad, Tsup, wk) {
  var cx = 0, cy = 0; quad.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var gm = cfGeom(quad), minSide = Math.min(gm.mw, gm.mh);
  var maxOff = Math.max(3, minSide * 0.085), T = Math.max(6, Tsup * 0.8);
  var lines = [], offsets = [], sup = [], moved = false;
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = quad[sIdx], b = quad[(sIdx + 1) % 4];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny > 0) { nx = -nx; ny = -ny; }   // point OUTWARD
    var prof = [];
    for (var o = 0; o <= maxOff; o += 0.5) prof.push(cfShiftedSupport(g, w, h, a, b, nx, ny, o, T));
    // every convincing parallel edge outside the current one
    var peaks = [0];
    for (var k = 4; k < prof.length - 1; k++) {
      var v = prof[k].s;
      if (v >= 0.6 && v >= prof[k - 1].s && v >= prof[k + 1].s) peaks.push(k * 0.5);
    }
    var bestO = 0, bestS = prof[0].s, dbgSide = { peaks: peaks.slice(), steps: [] };
    if (typeof CF_DEBUG !== 'undefined' && CF_DEBUG) CF_DEBUG.push(dbgSide);
    // the surface itself, sampled beyond any plausible border
    var surf = cfSurfStrip(wk, a, b, nx, ny, maxOff + 4);
    // The cut is the edge with card on its inner side and surface on its
    // outer side. An inner printed frame has card on both sides; a shadow's
    // far edge has (darkened) surface on both sides.
    if (surf) {
      var bestB = -1;
      for (var p = 0; p < peaks.length; p++) {
        var o1 = peaks[p], B = cfBoundaryAt(wk, a, b, nx, ny, o1, surf);
        if (B === null) continue;
        if (o1 > 0) {
          var ex1 = cfExtension(g, w, h, [a[0] + nx * o1, a[1] + ny * o1], [b[0] + nx * o1, b[1] + ny * o1], Tsup);
          if (ex1 !== null && ex1 > 0.5) continue;      // a background line, not the cut
        }
        var val = B * Math.sqrt(Math.max(prof[o1 * 2].s, 0.05)) * (1 + 0.015 * o1);
        dbgSide.steps.push({ o: o1, B: B, val: val });
        if (val > bestB) { bestB = val; bestO = o1; bestS = prof[o1 * 2].s; }
      }
    }
    offsets.push(bestO); sup.push(bestS);
    if (bestO > 0) moved = true;
    lines.push([[a[0] + nx * bestO, a[1] + ny * bestO], [b[0] + nx * bestO, b[1] + ny * bestO]]);
  }
  if (!moved) return { moved: false };
  var out = [];
  for (var c = 0; c < 4; c++) {
    var pt = cfLineIntersect(lines[(c + 3) % 4][0], lines[(c + 3) % 4][1], lines[c][0], lines[c][1]);
    if (!pt) return { moved: false };
    out.push(pt);
  }
  return { moved: true, quad: out, offsets: offsets, support: sup };
}

function cfAspectComplete(g, w, h, quad, Tsup, wk) {
  // Rebuild one side parallel to its OPPOSITE side, at the distance the card
  // aspect ratio predicts, and keep it only if a real edge is there. The
  // opposite side is used for direction because a mis-detected side is
  // often tilted as well as misplaced.
  var gm = cfGeom(quad), portrait = gm.mh >= gm.mw;
  var minSide = Math.min(gm.mw, gm.mh), maxSide = Math.max(gm.mw, gm.mh), best = null;
  var cx = 0, cy = 0; quad.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
  var T = Math.max(8, Tsup * 0.6);
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var horizontalSide = (sIdx === 0 || sIdx === 2);
    var long = portrait ? horizontalSide : !horizontalSide;   // moving it changes the long dimension?
    var target = long ? minSide / CARD_AR : maxSide * CARD_AR;
    var current = long ? maxSide : minSide;
    if (target - current < 2 || target - current > minSide * 0.16) continue;
    var o0 = quad[(sIdx + 2) % 4], o1 = quad[(sIdx + 3) % 4];          // opposite side
    var dx = o1[0] - o0[0], dy = o1[1] - o0[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len, mx = (o0[0] + o1[0]) / 2, my = (o0[1] + o1[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; }   // toward this side
    var adjA = [quad[(sIdx + 3) % 4], quad[sIdx]], adjB = [quad[(sIdx + 1) % 4], quad[(sIdx + 2) % 4]];
    var win = Math.max(3, maxSide * 0.03), top = null;
    for (var D = target - win; D <= target + win; D += 0.5) {
      var l0 = [o0[0] + nx * D, o0[1] + ny * D], l1 = [o1[0] + nx * D, o1[1] + ny * D];
      var pA = cfLineIntersect(l0, l1, adjA[0], adjA[1]), pB = cfLineIntersect(l0, l1, adjB[0], adjB[1]);
      if (!pA || !pB) continue;
      var sp = cfSideSupport(g, w, h, pA, pB, T);
      if (sp < 0.4) continue;
      var onx = -nx, ony = -ny;   // outward normal of the rebuilt side is +n
      var surf = cfSurfStrip(wk, pA, pB, nx, ny, 6);
      var B = surf ? cfBoundaryAt(wk, pA, pB, nx, ny, 0, surf) : null;
      var v = sp * (0.4 + 0.6 * (B === null ? 0.5 : B));
      if (!top || v > top.v) top = { v: v, pA: pA, pB: pB };
    }
    if (!top) continue;
    var q2 = quad.map(function (p) { return p.slice(); });
    q2[sIdx] = top.pA; q2[(sIdx + 1) % 4] = top.pB;
    if (!cfConvex(q2)) continue;
    var g2 = cfGeom(q2);
    if (g2.ratioErr < gm.ratioErr * 0.6 && (!best || top.v > best.v)) best = { quad: q2, v: top.v, side: sIdx };
  }
  return best;
}

/* How clearly the quad's sides stand out from the image's own texture,
   and how consistently each side keeps one polarity. A real cut is a strong,
   one-sided step; card-shaped rectangles found in noise, grids or
   checkerboards are neither. */
function cfEdgeQuality(g, w, h, quad, tex) {
  var strengths = [], coh = [];
  for (var sIdx = 0; sIdx < 4; sIdx++) {
    var a = quad[sIdx], b = quad[(sIdx + 1) % 4];
    var dx = b[0] - a[0], dy = b[1] - a[1], len = cfLen(dx, dy) || 1;
    var nx = -dy / len, ny = dx / len, N = Math.max(14, Math.min(64, Math.round(len / 2.5))), pos = 0, neg = 0;
    for (var s = 0; s < N; s++) {
      var t = 0.1 + 0.8 * (s + 0.5) / N, px0 = a[0] + dx * t, py0 = a[1] + dy * t, best = 0;
      for (var k = -1; k <= 1; k++) {
        var x = Math.round(px0 + nx * k), y = Math.round(py0 + ny * k);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        var i = y * w + x, pr = (g.gx[i] * nx + g.gy[i] * ny) * 0.25;
        if (Math.abs(pr) > Math.abs(best)) best = pr;
      }
      strengths.push(Math.abs(best));
      if (best > 0) pos++; else if (best < 0) neg++;
    }
    coh.push((pos + neg) ? Math.max(pos, neg) / (pos + neg) : 0);
  }
  return { snr: median(strengths) / Math.max(1, tex), coherence: Math.min.apply(null, coh), coh: coh };
}

/* Main entry. opts.profile (optional) = { borderColors:[...] } */
function findCardQuad(img, opts) {
  opts = opts || {};
  var t0 = Date.now();
  var W = img.width, H = img.height;
  var S = opts.workSize || 480;
  var wk = cfWork(img, S), w = wk.w, h = wk.h;
  var g = cfGradient(wk);
  var edge = cfNMS(g, w, h);
  var thr = Math.max(6, cfPercentile(g.mag, edge, 0.80));
  // support bar: comfortably above the surface texture, whatever it is
  var tex = cfPercentile(g.mag, null, 0.5);
  var Tsup = clamp(Math.max(tex * 3, thr * 1.2), 7, 28);
  var Hh = cfHough(g, edge, w, h, thr);
  var minDim = Math.min(w, h);
  var lines = cfRemoveLattice(cfPeaks(Hh, 110, Math.max(3, Math.round(minDim * 0.012)))).slice(0, 36);

  var tm = { pre: Date.now() - t0 };
  // the frame itself, as last-resort sides for photos cropped flush to the card
  var frame = [{ t: 0, r: 0.5, v: 0, frame: true }, { t: 0, r: w - 1.5, v: 0, frame: true },
               { t: 90, r: 0.5, v: 0, frame: true }, { t: 90, r: h - 1.5, v: 0, frame: true }];
  var all = lines.concat(frame);

  // pairs of near-parallel lines a plausible card width/height apart
  var pairs = [];
  for (var i = 0; i < all.length; i++) for (var j = i + 1; j < all.length; j++) {
    var A = all[i], B = all[j];
    if (cfAngDiff(A.t, B.t) > 14) continue;
    var cxw = w / 2, cyw = h / 2;
    var sA = cxw * CF_COS[A.t] + cyw * CF_SIN[A.t] - A.r;
    var sB = cxw * CF_COS[B.t] + cyw * CF_SIN[B.t] - B.r;
    if (Math.abs(A.t - B.t) > 90) sB = -sB;
    var sep = Math.abs(sA - sB);
    if (sep < minDim * 0.08) continue;
    var ang = A.t; if (Math.abs(A.t - B.t) > 90) ang = (A.t + B.t + 180) / 2 % 180; else ang = (A.t + B.t) / 2;
    pairs.push({ a: A, b: B, ang: ang, sep: sep, frames: (A.frame ? 1 : 0) + (B.frame ? 1 : 0) });
  }

  var cands = [], cxq, cyq;
  for (var p = 0; p < pairs.length; p++) for (var q = p + 1; q < pairs.length; q++) {
    var P1 = pairs[p], P2 = pairs[q];
    var ad = cfAngDiff(P1.ang, P2.ang);
    if (ad < 62) continue;
    // the two separations are the card's width and height: prune early on ratio
    var sr = Math.min(P1.sep, P2.sep) / Math.max(P1.sep, P2.sep);
    if (sr < CARD_AR * 0.72 || sr > Math.min(1, CARD_AR * 1.32)) continue;
    var c1 = cfIntersect(P1.a, P2.a), c2 = cfIntersect(P1.a, P2.b),
        c3 = cfIntersect(P1.b, P2.b), c4 = cfIntersect(P1.b, P2.a);
    if (!c1 || !c2 || !c3 || !c4) continue;
    var quad = cfOrder([c1, c2, c3, c4]);
    var ok = true;
    for (var k = 0; k < 4; k++) {
      if (quad[k][0] < -w * 0.04 || quad[k][1] < -h * 0.04 || quad[k][0] > w * 1.04 || quad[k][1] > h * 1.04) { ok = false; break; }
    }
    if (!ok || !cfConvex(quad)) continue;
    var gm = cfGeom(quad);
    var fill = gm.area / (w * h);
    if (fill < 0.012 || fill > 1.02) continue;
    if (gm.ratioErr > 0.2 || gm.skew > 0.35) continue;
    cands.push({ quad: quad, gm: gm, fill: fill, frames: P1.frames + P2.frames });
  }

  tm.cands = Date.now() - t0;
  var nCands = cands.length;
  // cheap pre-score so only promising candidates get the full treatment
  cands.forEach(function (c) {
    var v = 0;
    for (var s = 0; s < 4; s++) v += cfSideSupportFast(g, w, h, c.quad[s], c.quad[(s + 1) % 4], Tsup);
    c.pre = v * Math.exp(-Math.pow(c.gm.ratioErr / 0.08, 2)) * (c.frames ? Math.pow(0.6, c.frames) : 1);
  });
  cands.sort(function (a, b) { return b.pre - a.pre; });
  if (cands.length > 70) cands.length = 70;

  var best = null;
  cands.forEach(function (c) {
    cfScore(c, g, wk, w, h, Tsup, opts);
    if (!best || c.score > best.score) best = c;
  });

  tm.score = Date.now() - t0;
  if (!best) {
    return { detected: false, plausible: false, quad: null, ms: Date.now() - t0, candidates: 0 };
  }

  // The printed frame inside a bordered card (yellow/silver border to art,
  // Riftbound's gold rule) is itself a card-shaped rectangle, often with a
  // far stronger edge than the cut against a similar-coloured surface. So
  // from the winner, look outward on each side for the outermost parallel
  // edge within a border's width: that is the actual cut.
  var chosen = best;
  var ex = cfExpandOuter(g, w, h, best.quad, Tsup, wk);
  if (ex.moved) {
    var gmE = cfGeom(ex.quad);
    if (gmE.ratioErr <= Math.max(0.1, best.gm.ratioErr + 0.03) && cfConvex(ex.quad)) {
      chosen = { quad: ex.quad, gm: gmE, frames: best.frames, support: ex.support, edge: best.edge,
                 aspect: Math.exp(-Math.pow(gmE.ratioErr / 0.06, 2)), profile: best.profile,
                 contrast: best.contrast, score: best.score, expanded: ex.offsets };
    }
  }

  // One side still off by more than a border's width (a text box or panel
  // edge taken for the cut) shows up as a wrong aspect ratio. If the edge the
  // ratio predicts is really there, use it.
  if (chosen.gm.ratioErr > 0.025) {
    var ac = cfAspectComplete(g, w, h, chosen.quad, Tsup, wk);
    if (ac) {
      var gmA = cfGeom(ac.quad);
      chosen = { quad: ac.quad, gm: gmA, frames: chosen.frames, support: chosen.support, edge: chosen.edge,
                 aspect: Math.exp(-Math.pow(gmA.ratioErr / 0.06, 2)), profile: chosen.profile,
                 contrast: chosen.contrast, score: chosen.score, expanded: chosen.expanded, completed: ac.side };
    }
  }

  // Re-score the final shape: this is the honest measure of how sure we are
  var fin = cfScore({ quad: chosen.quad, gm: cfGeom(chosen.quad), frames: chosen.frames }, g, wk, w, h, Tsup, opts);
  var quadImg = chosen.quad.map(function (pt) { return [pt[0] * wk.sx, pt[1] * wk.sy]; });
  var ref = opts.refine === false ? { quad: quadImg, refined: 0 } : refineQuad(img, quadImg);
  var finalQ = ref.quad.map(function (pt) { return [clamp(pt[0], -4, W + 4), clamp(pt[1], -4, H + 4)]; });
  var gmF = cfGeom(finalQ);
  var fillF = gmF.area / (W * H);
  var minSup = Math.min.apply(null, chosen.support);

  // Confidence that this is the card and not something card-shaped
  var conf = clamp(chosen.edge * 1.1, 0, 1) * (0.5 + 0.5 * chosen.aspect);
  var eq = cfEdgeQuality(g, w, h, chosen.quad, tex);
  var bdMean = fin.boundary.mean;
  var plausible = chosen.edge > 0.42 && minSup > 0.22 && gmF.ratioErr < 0.12 && gmF.skew < 0.25 &&
                  fillF > 0.012 && !chosen.frames &&
                  eq.snr >= 2.5 && bdMean >= 0.42 && fin.extension <= 0.5 &&
                  Math.min(chosen.gm.mw, chosen.gm.mh) >= 40;   // too few pixels to be a gradeable card
  // flush-cropped photos: accept, but say so - one or more sides are the frame
  var flush = chosen.frames > 0;
  if (flush && chosen.edge > 0.5 && gmF.ratioErr < 0.08 && eq.snr >= 2.5 &&
      Math.min(chosen.gm.mw, chosen.gm.mh) >= 40) plausible = true;

  return {
    detected: true, plausible: plausible, quad: finalQ, confidence: conf, flush: flush,
    ratio: gmF.ratio, ratioErr: gmF.ratioErr, fill: fillF, skew: gmF.skew, landscape: gmF.landscape,
    support: chosen.support, contrast: chosen.contrast, profileMatch: chosen.profile,
    finalScore: fin.score, finalBoundary: fin.boundary.terms, finalSupport: fin.support,
    edgeSNR: eq.snr, coherence: eq.coherence, boundaryMean: bdMean, extension: fin.extension,
    refinedSides: ref.refined, candidates: cands.length, lines: lines.length, ms: Date.now() - t0, tm: tm, rawCands: nCands, expanded: chosen.expanded || null, completed: chosen.completed === undefined ? null : chosen.completed,
    debug: opts.debug ? {
      lines: lines, chosenIsBest: chosen === best, work: [w, h, wk.sx, wk.sy], thr: thr, Tsup: Tsup, tex: tex,
      top: cands.slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 8).map(function (c) {
        return { score: +c.score.toFixed(3), edge: +c.edge.toFixed(2), aspect: +c.aspect.toFixed(2), con: +c.conMean.toFixed(2), bd: c.boundary.terms.map(function (v) { return +v.toFixed(2); }), cons: +c.boundary.consistency.toFixed(2),
                 sup: c.support.map(function (v) { return +v.toFixed(2); }), quad: c.quad.map(function (p) { return [Math.round(p[0]), Math.round(p[1])]; }) };
      })
    } : undefined
  };
}

function pointInQuad(p, q, grow) {
  // true if p lies inside convex quad q, expanded outward by `grow` px
  grow = grow || 0;
  var area2 = 0;
  for (var i = 0; i < 4; i++) { var a0 = q[i], b0 = q[(i + 1) % 4]; area2 += a0[0] * b0[1] - b0[0] * a0[1]; }
  var orient = area2 >= 0 ? 1 : -1;
  for (var k = 0; k < 4; k++) {
    var a = q[k], b = q[(k + 1) % 4];
    var len = cfLen(b[0] - a[0], b[1] - a[1]) || 1;
    var d = orient * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len;
    if (d < -grow) return false;
  }
  return true;
}

/* The entry point the UI uses. Same contract as before: always returns a
   quad (a sensible default when nothing is found) plus whether to trust it. */
function autoDetectQuad(img, opts) {
  var W = img.width, H = img.height, d;
  try { d = findCardQuad(img, opts); } catch (e) { d = { detected: false }; }
  if (!d.detected || !d.quad) {
    var mx = W * 0.08, my = H * 0.08;
    return { quad: [[mx, my], [W - mx, my], [W - mx, H - my], [mx, H - my]], detected: false, plausible: false };
  }
  return { quad: d.quad, detected: true, plausible: !!d.plausible, ratio: d.ratio, ratioErr: d.ratioErr,
           fill: d.fill, skew: d.skew, flush: d.flush, confidence: d.confidence, landscape: d.landscape, info: d };
}
