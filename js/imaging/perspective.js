/* ============================================================
   CARDLAB TOOLS
   Perspective correction + surface inspection filters.
   Depends on helpers defined in engine.js (px, lum, clamp, median).
   ============================================================ */

/* ---------- Gaussian elimination for an 8x8 system ---------- */
function solve8(M, rhs) {
  var n = 8, i, j, k;
  var A = [];
  for (i = 0; i < n; i++) A.push(M[i].slice().concat([rhs[i]]));
  for (i = 0; i < n; i++) {
    var piv = i;
    for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[piv][i])) piv = j;
    if (Math.abs(A[piv][i]) < 1e-12) return null;
    var tmp = A[i]; A[i] = A[piv]; A[piv] = tmp;
    for (j = i + 1; j < n; j++) {
      var f = A[j][i] / A[i][i];
      for (k = i; k <= n; k++) A[j][k] -= f * A[i][k];
    }
  }
  var out = new Array(n);
  for (i = n - 1; i >= 0; i--) {
    var s = A[i][n];
    for (j = i + 1; j < n; j++) s -= A[i][j] * out[j];
    out[i] = s / A[i][i];
  }
  return out;
}

/* Homography mapping dst points -> src points.
   dst/src are arrays of 4 [x,y] in order TL,TR,BR,BL. */
function solveHomography(dst, src) {
  var M = [], r = [];
  for (var i = 0; i < 4; i++) {
    var x = dst[i][0], y = dst[i][1], u = src[i][0], v = src[i][1];
    M.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); r.push(u);
    M.push([0, 0, 0, x, y, 1, -x * v, -y * v]); r.push(v);
  }
  return solve8(M, r);
}

/* ---------- bilinear sample ---------- */
function sampleBilinear(img, u, v, out) {
  var W = img.width, H = img.height;
  if (u < 0) u = 0; if (v < 0) v = 0;
  if (u > W - 1) u = W - 1; if (v > H - 1) v = H - 1;
  var x0 = Math.floor(u), y0 = Math.floor(v);
  var x1 = Math.min(x0 + 1, W - 1), y1 = Math.min(y0 + 1, H - 1);
  var fx = u - x0, fy = v - y0;
  var i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4;
  var i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
  var d = img.data;
  for (var c = 0; c < 3; c++) {
    var a = d[i00 + c] * (1 - fx) + d[i10 + c] * fx;
    var b = d[i01 + c] * (1 - fx) + d[i11 + c] * fx;
    out[c] = a * (1 - fy) + b * fy;
  }
  return out;
}

/* ---------- auto-detect the card as a quad ----------
   Real cards have rounded corners, so taking the extreme point in each
   diagonal direction lands on the arc rather than the true corner. Instead
   we fit a straight line to each of the four edges (ignoring the rounded
   ends) and intersect them, which recovers the true corners and tolerates
   tilt at the same time. */
function fitLine(pts) {
  // pts are [u, v]; fits v = a*u + b with one outlier-trimming pass
  function ls(list) {
    var n = list.length;
    if (n < 2) return null;
    var su = 0, sv = 0, suu = 0, suv = 0;
    for (var i = 0; i < n; i++) { su += list[i][0]; sv += list[i][1];
                                  suu += list[i][0]*list[i][0]; suv += list[i][0]*list[i][1]; }
    var den = n*suu - su*su;
    if (Math.abs(den) < 1e-9) return { a: 0, b: sv/n };
    var a = (n*suv - su*sv) / den;
    return { a: a, b: (sv - a*su) / n };
  }
  var f = ls(pts);
  if (!f) return null;
  var res = pts.map(function (p) { return Math.abs(p[1] - (f.a*p[0] + f.b)); });
  var sorted = res.slice().sort(function (x, y) { return x - y; });
  var med = sorted[Math.floor(sorted.length/2)] || 0;
  var keep = pts.filter(function (p, i) { return res[i] <= med * 3 + 1.5; });
  return keep.length >= Math.max(4, pts.length * 0.4) ? (ls(keep) || f) : f;
}

/* Locates the sharpest STEP in a 1-D profile, to sub-pixel precision.
   A card's cut edge is a step; a drop shadow is a gradual ramp. Taking the
   steepest transition rather than the first threshold crossing is what
   stops a soft shadow being measured as part of the card. */
function sharpestRise(D, from, to) {
  if (D.length < 5) return null;
  const G = new Array(D.length).fill(0);
  for (let i = 1; i < D.length - 1; i++) G[i] = D[i + 1] - D[i - 1];
  const lo = Math.max(1, from | 0), hi = Math.min(D.length - 2, to | 0);
  if (hi <= lo) return null;

  let gmax = 0;
  for (let i = lo; i <= hi; i++) if (G[i] > gmax) gmax = G[i];
  if (gmax <= 0) return null;

  // Take the FIRST decisive rise, not the largest one. Scanning inward from
  // outside the card, the cut edge is the first transition met; bright
  // elements printed near the edge (text panels, holo stamps, white boxes)
  // can produce a larger rise further in and would otherwise win.
  const thresh = Math.max(22, gmax * 0.45);
  let bi = -1;
  for (let i = lo; i <= hi; i++) {
    if (G[i] >= thresh && G[i] >= G[i - 1] && G[i] >= G[i + 1]) { bi = i; break; }
  }
  if (bi < 1) { for (let i = lo; i <= hi; i++) if (G[i] === gmax) { bi = i; break; } }
  if (bi < 1) return null;

  const a = G[bi - 1], b = G[bi], c = G[bi + 1];
  const den = a - 2 * b + c;
  let d = 0;
  if (Math.abs(den) > 1e-9) d = 0.5 * (a - c) / den;
  if (!isFinite(d) || Math.abs(d) > 1) d = 0;
  return { pos: bi + d, strength: b };
}


/* ---------- warp a quad to an upright rectangle with margin ----------
   quad: 4 [x,y] in TL,TR,BR,BL order (source image coordinates).
   Returns { img, bounds } where bounds is the exact card rect in the output. */
function warpQuad(img, quad, opts) {
  opts = opts || {};
  var maxDim = opts.maxDim || 1400;
  var marginFrac = opts.margin === undefined ? 0.11 : opts.margin;

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  var wTop = dist(quad[0], quad[1]), wBot = dist(quad[3], quad[2]);
  var hLeft = dist(quad[0], quad[3]), hRight = dist(quad[1], quad[2]);
  var cardW = Math.round(Math.max(wTop, wBot));
  var cardH = Math.round(Math.max(hLeft, hRight));
  if (cardW < 8 || cardH < 8) return null;

  // scale down if huge
  var k = Math.min(1, maxDim / Math.max(cardW, cardH));
  cardW = Math.max(8, Math.round(cardW * k));
  cardH = Math.max(8, Math.round(cardH * k));

  var m = Math.max(6, Math.round(Math.min(cardW, cardH) * marginFrac));
  var outW = cardW + m * 2, outH = cardH + m * 2;

  // pick a background that contrasts with the card's outer border
  var edgeL = [];
  for (var t = 0.15; t <= 0.85; t += 0.05) {
    var a = [quad[0][0] + (quad[1][0] - quad[0][0]) * t, quad[0][1] + (quad[1][1] - quad[0][1]) * t];
    var b = [quad[3][0] + (quad[2][0] - quad[3][0]) * t, quad[3][1] + (quad[2][1] - quad[3][1]) * t];
    var pa = px(img, Math.round(clamp(a[0], 0, img.width - 1)), Math.round(clamp(a[1], 0, img.height - 1)));
    var pb = px(img, Math.round(clamp(b[0], 0, img.width - 1)), Math.round(clamp(b[1], 0, img.height - 1)));
    edgeL.push(lum(pa[0], pa[1], pa[2]));
    edgeL.push(lum(pb[0], pb[1], pb[2]));
  }
  var borderLum = median(edgeL);
  var bgc = borderLum > 128 ? [52, 54, 58] : [222, 224, 228];

  // The surface the card was photographed on, sampled just outside the quad
  // in the SOURCE image. Inside the warp it only survives in the four corner
  // triangles outside the rounded corners - where, on a white desk, it would
  // otherwise read as corner whitening.
  var srcCols = [], ccx = 0, ccy = 0;
  quad.forEach(function (p) { ccx += p[0] / 4; ccy += p[1] / 4; });
  var offOut = Math.max(2, Math.min(wTop, hLeft) * 0.02);
  for (var si = 0; si < 4; si++) {
    var qa = quad[si], qb = quad[(si + 1) % 4];
    var sdx = qb[0] - qa[0], sdy = qb[1] - qa[1], sl = Math.hypot(sdx, sdy) || 1;
    var onx = -sdy / sl, ony = sdx / sl;
    var smx = (qa[0] + qb[0]) / 2, smy = (qa[1] + qb[1]) / 2;
    if ((ccx - smx) * onx + (ccy - smy) * ony > 0) { onx = -onx; ony = -ony; }
    for (var st = 0.1; st <= 0.9; st += 0.1) {
      var sx = qa[0] + sdx * st + onx * offOut, sy = qa[1] + sdy * st + ony * offOut;
      if (sx < 0 || sy < 0 || sx > img.width - 1 || sy > img.height - 1) continue;
      srcCols.push(px(img, Math.round(sx), Math.round(sy)));
    }
  }
  var srcBg = srcCols.length >= 6 ? medianColor(srcCols) : null;

  var dst = [[m, m], [m + cardW, m], [m + cardW, m + cardH], [m, m + cardH]];
  var Hm = solveHomography(dst, quad);
  if (!Hm) return null;
  var a0 = Hm[0], b0 = Hm[1], c0 = Hm[2], d0 = Hm[3], e0 = Hm[4], f0 = Hm[5], g0 = Hm[6], h0 = Hm[7];

  var out = { width: outW, height: outH, data: new Uint8ClampedArray(outW * outH * 4) };
  var tmp = [0, 0, 0];
  for (var y = 0; y < outH; y++) {
    for (var x = 0; x < outW; x++) {
      var i = (y * outW + x) * 4;
      out.data[i + 3] = 255;
      if (x < m || y < m || x >= m + cardW || y >= m + cardH) {
        out.data[i] = bgc[0]; out.data[i + 1] = bgc[1]; out.data[i + 2] = bgc[2];
        continue;
      }
      var den = g0 * x + h0 * y + 1;
      var u = (a0 * x + b0 * y + c0) / den;
      var v = (d0 * x + e0 * y + f0) / den;
      sampleBilinear(img, u, v, tmp);
      out.data[i] = tmp[0]; out.data[i + 1] = tmp[1]; out.data[i + 2] = tmp[2];
    }
  }
  // How far from a rectangle the source quad was. Heavy perspective
  // correction changes the apparent aspect ratio, so downstream dimension
  // checks must not be trusted when this is large.
  const skew = Math.max(
    Math.abs(wTop - wBot) / Math.max(wTop, wBot, 1),
    Math.abs(hLeft - hRight) / Math.max(hLeft, hRight, 1)
  );

  return {
    img: out,
    skew,
    // right/bottom are the last pixels inside the card; edgeR/edgeB are the
    // cut itself in the same pixel-centre coordinates as left/top (the
    // output pixel at x = m straddles the left cut, so the right cut is at
    // m + cardW, one past the last inside pixel). Measurements that need
    // symmetric distances from opposite cuts use these.
    bounds: { left: m, top: m, right: m + cardW - 1, bottom: m + cardH - 1,
              edgeR: m + cardW, edgeB: m + cardH, srcBg: srcBg,
              detected: true, bg: bgc, skew }
  };
}
