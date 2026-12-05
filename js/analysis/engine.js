/* ============================================================
   TCG CARD ANALYSIS ENGINE
   Pure functions operating on {data, width, height} ImageData.
   No DOM dependencies so this can be unit-tested in node.
   ============================================================ */

function px(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

function lum(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function colorDist(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function medianColor(colors) {
  if (!colors.length) return [0, 0, 0];
  return [
    median(colors.map(c => c[0])),
    median(colors.map(c => c[1])),
    median(colors.map(c => c[2])),
  ];
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/* ---------- FLAT-FIELD CORRECTION ----------
   Photographs of cards are almost always unevenly lit: a phone close to the
   surface produces a bright centre and dark corners, and a desk lamp puts a
   gradient across the whole frame. That gradient can be larger than the
   difference between the card and the surface it sits on, which defeats any
   comparison against a single background colour.

   Dividing out a heavily blurred copy of the image removes the low-frequency
   illumination and leaves the card's actual contrast intact. */
function illuminationField(img, radius) {
  const W = img.width, H = img.height;
  const L = new Float64Array(W * H);
  for (let i = 0, j = 0; i < W * H; i++, j += 4)
    L[i] = 0.299 * img.data[j] + 0.587 * img.data[j + 1] + 0.114 * img.data[j + 2];

  // integral image for an O(N) box blur
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += L[y * W + x];
      I[(y + 1) * (W + 1) + (x + 1)] = I[y * (W + 1) + (x + 1)] + row;
    }
  }
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(H - 1, y + radius);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(W - 1, x + radius);
      const s = I[(y1 + 1) * (W + 1) + (x1 + 1)] - I[y0 * (W + 1) + (x1 + 1)]
              - I[(y1 + 1) * (W + 1) + x0] + I[y0 * (W + 1) + x0];
      out[y * W + x] = s / ((y1 - y0 + 1) * (x1 - x0 + 1));
    }
  }
  return out;
}

function flatFieldCorrect(img) {
  if (img.__ff) return img.__ff;                    // computed once per image
  const W = img.width, H = img.height;
  if (W < 24 || H < 24) { img.__ff = img; return img; }
  const radius = Math.max(6, Math.round(Math.min(W, H) * 0.16));
  const field = illuminationField(img, radius);
  let mean = 0;
  for (let i = 0; i < field.length; i++) mean += field[i];
  mean /= field.length || 1;
  if (mean < 1) { img.__ff = img; return img; }

  const out = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  for (let i = 0, j = 0; i < W * H; i++, j += 4) {
    const g = mean / Math.max(6, field[i]);
    out.data[j]     = img.data[j]     * g;
    out.data[j + 1] = img.data[j + 1] * g;
    out.data[j + 2] = img.data[j + 2] * g;
    out.data[j + 3] = 255;
  }
  try { Object.defineProperty(img, '__ff', { value: out, enumerable: false }); }
  catch (e) { /* frozen input, fine */ }
  return out;
}

/* ---------- 1. CARD BOUNDARY DETECTION ---------- */
function sampleBackground(img) {
  const { width: W, height: H } = img;
  const patch = Math.max(2, Math.floor(Math.min(W, H) * 0.02));
  const bgSamples = [];
  const corners = [[0, 0], [W - patch, 0], [0, H - patch], [W - patch, H - patch]];
  for (const [cx, cy] of corners) {
    for (let y = cy; y < cy + patch; y++) {
      for (let x = cx; x < cx + patch; x++) {
        bgSamples.push(px(img, x, y));
      }
    }
  }
  return medianColor(bgSamples);
}

/* Scans inward from each side to find where the card starts.

   The background reference is taken LOCALLY from each scan line's own ends
   rather than from a single global sample. Real photographs are vignetted
   and unevenly lit - a dark card on a dark surface can easily have one image
   corner at luminance 160 and another at 4 - and a single global background
   colour misclassifies half the frame in that situation. */
function detectCardBounds(img) {
  const { width: W, height: H } = img;
  const bg = sampleBackground(img);

  const THRESH = 62;      // colour distance considered "not background"
  const HIT_RATIO = 0.30; // fraction of sampled pixels on a line that must differ

  const localBgFor = (isRow, idx) => {
    const len = isRow ? W : H;
    const n = Math.max(2, Math.round(len * 0.02));
    const cols = [];
    for (let k = 0; k < n; k++) {
      cols.push(isRow ? px(img, k, idx) : px(img, idx, k));
      cols.push(isRow ? px(img, len - 1 - k, idx) : px(img, idx, len - 1 - k));
    }
    return medianColor(cols);
  };

  const scanLine = (isRow, idx) => {
    const len = isRow ? W : H;
    const step = Math.max(1, Math.floor(len / 220));
    const lbg = localBgFor(isRow, idx);
    let hits = 0, total = 0;
    for (let k = 0; k < len; k += step) {
      const p = isRow ? px(img, k, idx) : px(img, idx, k);
      // differ from BOTH the local and the global reference to count
      if (colorDist(p, lbg) > THRESH && colorDist(p, bg) > THRESH * 0.6) hits++;
      total++;
    }
    return total ? hits / total : 0;
  };

  let top = 0, bottom = H - 1, left = 0, right = W - 1;
  const limitV = Math.floor(H * 0.45);
  const limitH = Math.floor(W * 0.45);

  while (top < limitV && scanLine(true, top) < HIT_RATIO) top++;
  while (bottom > H - limitV && scanLine(true, bottom) < HIT_RATIO) bottom--;
  while (left < limitH && scanLine(false, left) < HIT_RATIO) left++;
  while (right > W - limitH && scanLine(false, right) < HIT_RATIO) right--;

  const cw = right - left, ch = bottom - top;
  // If detection collapsed or found essentially the whole frame, treat the
  // full image as the card (common when the user has pre-cropped tightly).
  const cropped = cw < W * 0.2 || ch < H * 0.2;
  if (cropped) return { left: 0, top: 0, right: W - 1, bottom: H - 1, detected: false, bg };

  return { left, top, right, bottom, detected: true, bg };
}

/* ---------- 2. CENTERING ----------
   The first version walked inward and stopped at the first pixel that
   differed from a local reference. That is fragile: a speck of noise, a
   holo glint, or a hair of background at the cut edge all stop the walk
   early and throw the ratio out badly.

   This version instead builds a MEDIAN COLOUR PROFILE inward from each
   side (noise cancels across many sample lines), then locates the border
   -> artwork boundary as the STRONGEST colour transition in that profile.
   It also reports how strong that transition was, so a borderless card is
   recognised as unmeasurable rather than silently guessed at. */
/* Median colour profile walking in from one side. `step` is the depth
   increment in pixels: profiles are taken at a fixed resolution relative to
   the card (about 320 steps across its width), so a 1,200-px warp behaves
   like a 320-px one - same noise, same thresholds - while sub-step edge
   location keeps the extra precision. */
function centeringProfile(img, b, side, inset, maxWalk, samples, step) {
  step = step || 1;
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const RE = b.edgeR !== undefined ? b.edgeR : b.right, BE = b.edgeB !== undefined ? b.edgeB : b.bottom;
  const prof = [], tmp = [0, 0, 0];
  const along = Math.max(1, step * 1.5);
  const n = Math.floor(maxWalk / step);
  for (let k = 0; k < n; k++) {
    const d = k * step, cols = [];
    for (let s = 1; s <= samples; s++) {
      const t = s / (samples + 1);
      let x, y, ax = 0, ay = 0;
      if (side === 'left')   { x = b.left  + inset + d;   y = b.top + ch * t;  ay = along; }
      if (side === 'right')  { x = RE - inset - d;        y = b.top + ch * t;  ay = along; }
      if (side === 'top')    { x = b.left + cw * t;       y = b.top + inset + d;    ax = along; }
      if (side === 'bottom') { x = b.left + cw * t;       y = BE - inset - d;       ax = along; }
      if (x < 0 || y < 0 || x > img.width - 1 || y > img.height - 1) continue;
      // average a short run along the side: holo and print texture average out,
      // the border edge (which runs along the side) does not
      let r = 0, g = 0, bl = 0;
      for (let q = -1; q <= 1; q++) {
        sampleBilinear(img, x + ax * q, y + ay * q, tmp);
        r += tmp[0]; g += tmp[1]; bl += tmp[2];
      }
      cols.push([r / 3, g / 3, bl / 3]);
    }
    if (!cols.length) break;
    prof.push(medianColor(cols));
  }
  return prof;
}

/* Finds the border -> artwork boundary in a colour profile.

   Crucially this takes the FIRST clearly-strong transition, not the single
   strongest one. Artwork frequently contains an internal edge sharper than
   the border itself (a frame, a panel, a bright motif), and picking the
   global maximum locks onto that instead of the border. */
function findProfileEdge(prof) {
  if (prof.length < 8) return { d: 0, peak: 0, ratio: 0 };
  const n = prof.length;
  const g = [];
  for (let d = 0; d + 2 < n; d++) g.push(colorDist(prof[d], prof[d + 2]));
  // light smoothing so a single noisy sample cannot win
  const sm = g.map((v, i) => {
    const a = i > 0 ? g[i - 1] : v;
    const c = i < g.length - 1 ? g[i + 1] : v;
    return (a + v * 2 + c) / 4;
  });

  let maxV = 0;
  for (let i = 0; i < sm.length; i++) if (sm[i] > maxV) maxV = sm[i];
  const med = median(sm);
  const thresh = Math.max(38, maxV * 0.5, med * 2.6);

  // first local peak that clears the bar
  let bestI = -1;
  for (let i = 1; i < sm.length - 1; i++) {
    if (sm[i] >= thresh && sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1]) { bestI = i; break; }
  }
  if (bestI < 0) {
    for (let i = 0; i < sm.length; i++) if (sm[i] === maxV) { bestI = i; break; }
  }
  // sub-pixel: the half-way point between the colour before and after
  const i0 = Math.max(0, bestI - 1), i1 = Math.min(n - 1, bestI + 3);
  const total = colorDist(prof[i0], prof[i1]);
  let pos = bestI + 1;
  if (total > 8) {
    for (let x = i0; x < i1; x++) {
      const a = colorDist(prof[x], prof[i0]), c = colorDist(prof[x + 1], prof[i0]);
      if (a <= total / 2 && c >= total / 2) { pos = x + (c > a ? (total / 2 - a) / (c - a) : 0.5); break; }
    }
  }
  const peak = sm[bestI];
  return { d: pos, peak, ratio: peak / (med + 4) };
}

/* Colour-family extent of a printed frame. Where the frame is a known,
   saturated colour (yellow and gold borders, the blue English back, the gold
   Japanese back) its width is simply how far that colour reaches in from
   the cut. This holds even when the inner edge is soft - the Japanese back's
   gold melts into the blue over several pixels, which a step detector never
   sees as one edge. Returns the sub-pixel depth where fewer than half the
   samples still match. */
function bandExtent(img, b, side, inset, maxWalk, samples, fam, step) {
  step = step || 1;
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const RE = b.edgeR !== undefined ? b.edgeR : b.right, BE = b.edgeB !== undefined ? b.edgeB : b.bottom;
  let prev = 1;
  const tmp = [0, 0, 0], n = Math.floor(maxWalk / step);
  for (let k = 0; k < n; k++) {
    const d = k * step;
    let hit = 0, tot = 0;
    for (let s = 1; s <= samples; s++) {
      const t = s / (samples + 1);
      let x, y;
      if (side === 'left')   { x = b.left  + inset + d;   y = b.top + ch * t; }
      if (side === 'right')  { x = RE - inset - d;        y = b.top + ch * t; }
      if (side === 'top')    { x = b.left + cw * t;       y = b.top + inset + d; }
      if (side === 'bottom') { x = b.left + cw * t;       y = BE - inset - d; }
      if (x < 0 || y < 0 || x > img.width - 1 || y > img.height - 1) continue;
      tot++;
      sampleBilinear(img, x, y, tmp);
      if (colorMatchesProfile(tmp, fam)) hit++;
    }
    const f = tot ? hit / tot : 0;
    if (k === 0 && f < 0.6) return null;            // not this colour at the cut
    // crossing between the previous step and this one, in pixels
    if (f < 0.5) return (k - 1) * step + step * (prev - 0.5) / Math.max(1e-6, prev - f) + step * 0.5;
    prev = f;
  }
  return null;
}

/* which saturated frame colour, if any, runs round the card just inside
   the cut */
function frameFamily(img, b, inset) {
  if (typeof CARD_COLORS === 'undefined') return null;
  const fams = ['gold', 'yellow', 'blue'];
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const votes = {};
  ['left', 'right', 'top', 'bottom'].forEach(side => {
    const cols = [];
    for (let s = 1; s <= 15; s++) {
      const t = s / 16;
      let x, y;
      if (side === 'left')   { x = b.left + inset;            y = Math.round(b.top + ch * t); }
      if (side === 'right')  { x = b.right - inset;           y = Math.round(b.top + ch * t); }
      if (side === 'top')    { x = Math.round(b.left + cw * t); y = b.top + inset; }
      if (side === 'bottom') { x = Math.round(b.left + cw * t); y = b.bottom - inset; }
      if (x >= 0 && y >= 0 && x < img.width && y < img.height) cols.push(px(img, x, y));
    }
    for (const f of fams) {
      const share = cols.filter(c => colorMatchesProfile(c, CARD_COLORS[f])).length / Math.max(1, cols.length);
      if (share >= 0.7) { votes[f] = (votes[f] || 0) + 1; break; }
    }
  });
  let best = null, bv = 0;
  for (const f in votes) if (votes[f] > bv) { bv = votes[f]; best = f; }
  return bv >= 3 ? best : null;
}

function analyzeCentering(img, b, opts) {
  opts = opts || {};
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const minDim = Math.min(cw, ch);
  // Skip the outermost sliver: cut edge, anti-aliasing, or a hair of
  // background left over from the warp.
  const inset = Math.max(2, Math.round(minDim * 0.012));
  const maxWalk = Math.max(10, Math.round(minDim * 0.26));
  const SAMPLES = 25;
  const fam = frameFamily(img, b, inset);
  const step = Math.max(1, minDim / 320);

  const sides = {};
  ['left', 'right', 'top', 'bottom'].forEach(side => {
    const prof = centeringProfile(img, b, side, inset, maxWalk, SAMPLES, step);
    const e = findProfileEdge(prof);
    let d = e.d * step, method = 'edge';
    if (fam) {
      const ext = bandExtent(img, b, side, inset, maxWalk, SAMPLES, CARD_COLORS[fam], step);
      // The frame colour ending before any crisp edge is a soft inner edge:
      // trust the colour. A crisp edge inside the colour run is the real
      // frame edge (a blue back's swirl is blue too): trust the edge.
      if (ext !== null && (ext < d || e.ratio < 3.5)) { d = ext; method = 'colour'; }
    }
    sides[side] = { thickness: inset + d,
                    peak: method === 'colour' ? Math.max(e.peak, 60) : e.peak,
                    ratio: method === 'colour' ? Math.max(e.ratio, 3) : e.ratio, method };
  });

  const L = sides.left.thickness,  R = sides.right.thickness;
  const T = sides.top.thickness,   B = sides.bottom.thickness;

  const hTotal = L + R, vTotal = T + B;
  const leftPct = hTotal > 0 ? (L / hTotal) * 100 : 50;
  const topPct  = vTotal > 0 ? (T / vTotal) * 100 : 50;

  const hOffset = Math.abs(leftPct - 50);
  const vOffset = Math.abs(topPct - 50);
  // Some designs are not symmetric top to bottom: a Riftbound front carries
  // its collector line below the printed frame, so the bottom gap is wider
  // by design. There only left/right can be judged from border widths.
  const vDesign = !!opts.verticalDesign;
  const worst = vDesign ? hOffset : Math.max(hOffset, vOffset);

  // A real border produces a clear, strong transition on all four sides.
  // Weak peaks mean full-art/borderless, or a border we cannot separate.
  const use = vDesign ? ['left', 'right'] : ['left', 'right', 'top', 'bottom'];
  const peaks  = use.map(k => sides[k].peak);
  const ratios = use.map(k => sides[k].ratio);
  const minPeak  = Math.min(...peaks);
  const minRatio = Math.min(...ratios);
  const thin = Math.min(...use.map(k => sides[k].thickness)) < inset + 2;
  // Judge each axis as a pair: a holo or busy design can make one side's
  // edge faint while its partner is unmistakable, and both are still the
  // same printed frame.
  const pairOK = (a, b) => {
    const lo = Math.min(sides[a].ratio, sides[b].ratio), hi = Math.max(sides[a].ratio, sides[b].ratio);
    return lo >= 2.2 || (lo >= 1.7 && hi >= 3);
  };
  const axesOK = pairOK('left', 'right') && (vDesign || pairOK('top', 'bottom'));
  const weak = minPeak < 30 || !axesOK;
  const reliable = !thin && !weak;

  let conf;
  if (!reliable) conf = 0.32;
  else {
    const clarity = clamp((minRatio - 1.7) / 5.5, 0, 1);    // how obvious the border was
    conf = clamp(0.5 + clarity * 0.45, 0.5, 0.95);
  }

  const measuredScore = clamp(1 - worst / 32, 0, 1);

  return {
    borders: { left: L, right: R, top: T, bottom: B },
    strength: { left: sides.left.ratio, right: sides.right.ratio,
                top: sides.top.ratio,  bottom: sides.bottom.ratio },
    leftPct, rightPct: 100 - leftPct,
    topPct, bottomPct: 100 - topPct,
    hOffset, vOffset, verticalDesign: vDesign,
    worstOffset: worst,
    measuredScore,
    frame: fam, methods: { left: sides.left.method, right: sides.right.method, top: sides.top.method, bottom: sides.bottom.method },
    // A borderless or unmeasurable card should not be marked down for a
    // number we could not actually read. Stay neutral and flag it instead.
    score: reliable ? measuredScore : 0.74,
    confidence: conf,
    reliable,
  };
}

/* Median luminance of the card's border band, sampled from the middle of each
   side (away from corners) so it represents undamaged stock. */
function borderReference(img, b) {
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const depth = Math.max(3, Math.floor(Math.min(cw, ch) * 0.03));
  const vals = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const p = px(img, x, y);
    vals.push(lum(p[0], p[1], p[2]));
  };
  // middle 50% of each side only
  for (let d = 0; d < depth; d++) {
    for (let x = b.left + cw * 0.25; x < b.right - cw * 0.25; x += 2) {
      push(Math.round(x), b.top + d);
      push(Math.round(x), b.bottom - d);
    }
    for (let y = b.top + ch * 0.25; y < b.bottom - ch * 0.25; y += 2) {
      push(b.left + d, Math.round(y));
      push(b.right - d, Math.round(y));
    }
  }
  return vals.length ? median(vals) : 128;
}

/* ---------- 3. CORNERS ---------- */
/* Measures actual corner rounding: how much of the expected right-angle
   square is filled by card material. A factory-sharp corner fills nearly
   the whole square; a rounded/damaged corner cuts the diagonal away.
   Combined with a whitening check at the very tip. */
function analyzeCorners(img, b, bgColor, opts) {
  opts = opts || {};
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const minDim = Math.min(cw, ch);
  const R = Math.max(8, Math.floor(minDim * 0.06));
  const bg = bgColor || sampleBackground(img);
  const RE = b.edgeR !== undefined ? b.edgeR : b.right + 1, BE = b.edgeB !== undefined ? b.edgeB : b.bottom + 1;
  // factory corner radius in mm on a 63 mm card (measured on pack-fresh
  // cards: Pokémon about 2-2.5 mm; Riftbound's die is rounder)
  const r0 = minDim * ((opts.cornerMm || 2.6) / 63);
  const srcBg = b.srcBg || null;

  /* Geometry first. After the warp the cut edges are known exactly, and so
     is where a factory-rounded corner's arc should run. That lets the two
     questions be asked separately and without guessing what is card:
       - whitening: inside the ideal corner, is the band along the arc whiter
         than the border just inside it?  (no background involved at all)
       - rounding: in the ring just inside the ideal arc, does anything look
         like the surface instead of the border?  (only there do we need to
         tell card from surface) */
  const corners = {
    'top-left':     [b.left, b.top, 1, 1],
    'top-right':    [RE, b.top, -1, 1],
    'bottom-left':  [b.left, BE, 1, -1],
    'bottom-right': [RE, BE, -1, -1],
  };
  const white = (p) => Math.min(p[0], p[1], p[2]);
  const out = {};
  let unseparable = 0;
  const tmp = [0, 0, 0];
  for (const [name, [ox, oy, xd, yd]] of Object.entries(corners)) {
    // this corner's border colour, from the two sides just beyond the window
    const bc = [], wref = [];
    const dd = Math.max(2, Math.round(minDim * 0.012));
    for (let t = 0.07; t <= 0.14; t += 0.01) {
      const p1 = px(img, Math.round(ox + xd * cw * t), Math.round(oy + yd * dd));
      const p2 = px(img, Math.round(ox + xd * dd), Math.round(oy + yd * ch * t));
      bc.push(p1, p2); wref.push(white(p1), white(p2));
    }
    const border = medianColor(bc), sideWhite = median(wref);
    const separable = srcBg ? colorDist(border, srcBg) >= 45 : true;
    if (!separable) unseparable++;
    const isSurface = (p) => {
      if (colorDist(p, bg) <= 40) return true;                       // the warp's margin
      if (!srcBg || !separable) return false;
      return colorDist(p, srcBg) + 6 < colorDist(p, border);
    };

    const tipW = Math.max(2, minDim * 0.008);
    const tip = [], refB = [];
    let ring = 0, worn = 0;
    for (let v = 0; v < R; v++) {
      for (let u = 0; u < R; u++) {
        // local coordinates inward from the cut corner, pixel centres
        const x = ox + xd * (u + 0.5) - (xd < 0 ? 0 : 0.5), y = oy + yd * (v + 0.5) - (yd < 0 ? 0 : 0.5);
        const xi = Math.round(x), yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= img.width || yi >= img.height) continue;
        const uu = u + 0.5, vv = v + 0.5;
        // signed distance inside the ideal rounded corner
        let dIn;
        if (uu < r0 && vv < r0) dIn = r0 - Math.hypot(r0 - uu, r0 - vv);
        else dIn = Math.min(uu, vv);
        if (dIn <= 0) continue;
        const nearArc = uu < r0 * 1.25 && vv < r0 * 1.25;
        const p = px(img, xi, yi);
        if (nearArc && dIn >= 1.5 && dIn < 1.5 + tipW) tip.push(white(p));
        else if (nearArc && dIn >= 3 + tipW && dIn < 3 + tipW * 3) refB.push(white(p));
        // ring just inside the ideal arc (allowing a slightly rounder die)
        if (uu < r0 && vv < r0 && dIn >= r0 * 0.15 && dIn < r0 * 0.6) {
          ring++;
          if (isSurface(p)) worn++;
        }
      }
    }
    const wornFrac = ring ? worn / ring : 0;
    // a photo only shows gross rounding reliably: tolerate a fifth of the ring
    // reading as surface (die variation, a slightly rounder cut) before
    // calling it wear
    const sharpScore = clamp(1 - Math.max(0, wornFrac - 0.2) / 0.5, 0, 1);
    // whitening: the arc band against the border just inside it, and the
    // whole corner against the same-lit sides (wear can cover the window)
    const tipW1 = tip.length ? median(tip) : 0, refW = refB.length ? median(refB) : tipW1;
    const lift = Math.max(0, tipW1 - refW, Math.min(tipW1, refW) - sideWhite - 20);
    // the cut itself catches light, so a little lift is normal on a fresh card
    const whiteScore = clamp(1 - Math.max(0, lift - 12) / 75, 0, 1);
    // whitening is what a phone photo shows reliably; rounding much less so
    const score = sharpScore * 0.35 + whiteScore * 0.65;
    out[name] = { score, sharpness: sharpScore, whitening: whiteScore, fill: 1 - wornFrac,
                  separable, condition: conditionLabel(score) };
  }

  const scores = Object.values(out).map(c => c.score);
  const avg = scores.reduce((a, c) => a + c, 0) / scores.length;
  const worstName = Object.entries(out).sort((a, c) => a[1].score - c[1].score)[0][0];
  // confidence follows how many pixels a corner spans and whether the card
  // could be told apart from the surface at all
  const resConf = clamp((R * R - 120) / 900, 0, 1);
  let confidence = clamp(0.45 + resConf * 0.4, 0.4, 0.88);
  if (unseparable) confidence = Math.min(confidence, 0.45 + 0.1 * (4 - unseparable) / 4);
  return {
    corners: out,
    worst: worstName,
    // weakest corner drags the overall down, as it does in real grading
    score: clamp(avg * 0.65 + Math.min(...scores) * 0.35, 0, 1),
    confidence,
    condition: conditionLabel(avg),
  };
}

/* ---------- 4. EDGES ---------- */
/* Compares the outermost strip of each side against the band immediately
   inside it. This is the correct comparison: a card's border may legitimately
   be a different colour from its artwork (yellow Pokemon borders, etc.), so
   whitening only means "brighter than the border material right next to it". */
function analyzeEdges(img, b) {
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const strip = Math.max(2, Math.floor(Math.min(cw, ch) * 0.018));
  const RE = b.edgeR !== undefined ? b.edgeR : b.right + 1, BE = b.edgeB !== undefined ? b.edgeB : b.bottom + 1;

  // luminance at depth d (px in from the cut) and position s along a side
  const at = (side, s, d) => {
    let x, y;
    if (side === 'top')    { x = b.left + s; y = b.top + d; }
    if (side === 'bottom') { x = b.left + s; y = BE - 1 - d; }
    if (side === 'left')   { x = b.left + d; y = b.top + s; }
    if (side === 'right')  { x = RE - 1 - d; y = b.top + s; }
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null;
    const p = px(img, x, y);
    // "whiteness": the weakest channel. Whitening on a yellow, blue, gold or
    // black border is mostly the colour draining out - white stock showing -
    // which barely moves luminance on yellow but moves the weakest channel a
    // lot on every coloured border.
    return Math.min(p[0], p[1], p[2]);
  };

  /* Whitening and chipping show as the outermost strip of the cut being
     brighter than the border just inside it. Measured position by position
     along the edge, so a few chips count even when most of the edge is clean
     (Riftbound Origins' rough cuts, a nicked Pokémon edge). The pixel right
     on the cut is skipped: it is half card, half the margin the warp added. */
  const sideScore = (side) => {
    const len = (side === 'top' || side === 'bottom') ? cw : ch;
    const lifts = [];
    for (let s = strip * 2; s <= len - strip * 2; s += 2) {
      let o = 0, no = 0, n = 0, ni = 0;
      for (let d = 1; d <= strip; d++) { const v = at(side, s, d); if (v !== null) { o += v; no++; } }
      for (let d = strip + 1; d <= strip * 2; d++) { const v = at(side, s, d); if (v !== null) { n += v; ni++; } }
      if (no && ni) lifts.push(o / no - n / ni);
    }
    if (lifts.length < 8) return { score: 0.7, uniform: 0, local: 0, frac: 0 };
    // slow changes along the edge are the print; take them out
    const W = Math.max(5, Math.round(lifts.length * 0.08));
    const excess = lifts.map((v, i) => v - median(lifts.slice(Math.max(0, i - W), i + W + 1)));
    const uniform = Math.max(0, median(lifts));                    // whole edge whiter
    const ex = excess.slice().sort((p, q) => p - q);
    const p95 = ex[Math.floor(ex.length * 0.95)];
    const frac = excess.filter(v => v > 28).length / excess.length;  // share of the edge chipped
    const sev = uniform / 80 * 0.6 + Math.max(0, p95 - 10) / 90 * 0.25 + Math.min(1, frac * 4) * 0.35;
    return { score: clamp(1 - sev, 0, 1), uniform, local: p95, frac };
  };

  const det = { top: sideScore('top'), bottom: sideScore('bottom'), left: sideScore('left'), right: sideScore('right') };
  const sides = { top: det.top.score, bottom: det.bottom.score, left: det.left.score, right: det.right.score };
  const arr = Object.values(sides);
  const avg = arr.reduce((a, c) => a + c, 0) / arr.length;
  const worst = Object.entries(sides).sort((a, c) => a[1] - c[1])[0][0];

  // Thin strips (low resolution) make edge whitening harder to judge, so let
  // confidence track the strip thickness rather than being a fixed constant.
  const edgeConf = clamp(0.45 + (strip - 3) / 14 * 0.4, 0.4, 0.85);

  return {
    sides,
    detail: det,
    worst,
    score: clamp(avg * 0.7 + Math.min(...arr) * 0.3, 0, 1),
    confidence: edgeConf,
    condition: conditionLabel(avg),
  };
}

/* ---------- 5. SURFACE ---------- */
/* Laplacian-style texture variance for scratches/print lines, block anomaly
   scan for stains/creases, and a blown-highlight check for glare. */
function analyzeSurface(img, b) {
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const pad = Math.floor(Math.min(cw, ch) * 0.06);
  const x0 = b.left + pad, x1 = b.right - pad;
  const y0 = b.top + pad, y1 = b.bottom - pad;
  if (x1 - x0 < 20 || y1 - y0 < 20) {
    return { score: 0.6, confidence: 0.3, condition: 'unclear', glare: 0, sharpnessIndex: 0 };
  }

  const lumAt = (x, y) => { const p = px(img, x, y); return lum(p[0], p[1], p[2]); };

  // texture / high-frequency energy
  const step = Math.max(1, Math.floor(Math.min(cw, ch) / 260));
  let lapVals = [];
  let blown = 0, totalPx = 0;
  for (let y = y0 + 1; y < y1 - 1; y += step) {
    for (let x = x0 + 1; x < x1 - 1; x += step) {
      const c = lumAt(x, y);
      const l = 4 * c - lumAt(x - 1, y) - lumAt(x + 1, y) - lumAt(x, y - 1) - lumAt(x, y + 1);
      lapVals.push(l);
      if (c > 249) blown++;
      totalPx++;
    }
  }
  const mean = lapVals.reduce((a, c) => a + c, 0) / lapVals.length;
  const variance = lapVals.reduce((a, c) => a + (c - mean) ** 2, 0) / lapVals.length;
  const glare = totalPx ? blown / totalPx : 0;

  // Card art is itself detailed, so only unusually high variance implies
  // damage. Very low variance implies a blurry photo, not a clean card.
  const sharpnessIndex = variance;
  let scratchScore;
  if (variance < 40) scratchScore = 0.72;                       // too soft to judge
  else scratchScore = clamp(1 - Math.max(0, variance - 420) / 1900, 0, 1);

  // block anomaly scan
  const bs = Math.max(12, Math.floor(Math.min(cw, ch) / 26));
  const blockMeans = [];
  for (let by = y0; by + bs < y1; by += bs) {
    for (let bx = x0; bx + bs < x1; bx += bs) {
      let s = 0, n = 0;
      for (let y = by; y < by + bs; y += 2)
        for (let x = bx; x < bx + bs; x += 2) { s += lumAt(x, y); n++; }
      blockMeans.push(s / n);
    }
  }
  let blemScore = 0.8;
  if (blockMeans.length > 4) {
    const bMean = blockMeans.reduce((a, c) => a + c, 0) / blockMeans.length;
    const bSd = Math.sqrt(blockMeans.reduce((a, c) => a + (c - bMean) ** 2, 0) / blockMeans.length) || 1;
    const anomalies = blockMeans.filter(m => Math.abs(m - bMean) / bSd > 2.4).length;
    blemScore = clamp(1 - (anomalies / blockMeans.length) * 3.2, 0, 1);
  }

  const glarePenalty = clamp(glare * 4, 0, 0.35);
  const score = clamp(scratchScore * 0.55 + blemScore * 0.45 - glarePenalty, 0, 1);
  const confidence = variance < 40 ? 0.4 : glare > 0.06 ? 0.5 : 0.72;

  return {
    score,
    confidence,
    condition: conditionLabel(score),
    glare,
    sharpnessIndex,
    scratchScore,
    blemScore,
  };
}


/* ---------- A2. DIMENSIONS ----------
   A standard modern trading card is 63mm x 88mm, an aspect ratio of about
   0.716. A trimmed card loses material on one or more edges, which shifts
   that ratio. This is TAG's fifth graded attribute and catches a class of
   alteration nothing else here can see.

   Honest limits: this detects DISPROPORTIONATE trimming. A card trimmed
   evenly on all four sides keeps its ratio and will not be caught, and the
   measurement is only meaningful once perspective has been corrected. */
const CARD_ASPECT = 63 / 88;          // 0.7159

function analyzeDimensions(bounds, opts) {
  opts = opts || {};
  const w = bounds.right - bounds.left;
  const h = bounds.bottom - bounds.top;
  if (w <= 0 || h <= 0) {
    return { ratio: 0, expected: CARD_ASPECT, deviationPct: 0, score: 0.7,
             confidence: 0.2, verdict: 'unknown', suspectTrim: false };
  }
  // short side over long side, so landscape cards (Riftbound Battlefields)
  // are judged the same way as portrait ones
  const landscape = w > h;
  const ratio = Math.min(w, h) / Math.max(w, h);
  const dev = (ratio - CARD_ASPECT) / CARD_ASPECT;      // signed
  const devPct = Math.abs(dev) * 100;

  // Camera perspective alone can shift the ratio a percent or two, so only
  // treat a clear excursion as meaningful.
  let verdict, score, suspectTrim = false;
  if (devPct <= 1.5)      { verdict = 'standard';            score = 1.0; }
  else if (devPct <= 3.0) { verdict = 'within tolerance';    score = 0.9; }
  else if (devPct <= 5.0) { verdict = 'slightly off-ratio';  score = 0.72; }
  else if (devPct <= 8.0) { verdict = 'off-ratio';           score = 0.5; suspectTrim = true; }
  else                    { verdict = 'well off-ratio';      score = 0.28; suspectTrim = true; }

  // Only trustworthy once the card has been rectified, AND only when little
  // perspective correction was needed - a strong dewarp shifts the apparent
  // ratio enough that a trim call would be guesswork.
  const skew = opts.skew || 0;
  const geometryOK = skew < 0.06;
  let confidence = opts.userCropped ? 0.8 : 0.45;
  if (!geometryOK) confidence = Math.min(confidence, 0.3);
  if (!geometryOK || !opts.userCropped) suspectTrim = false;

  if (!geometryOK) verdict += ' (perspective-corrected, not reliable)';

  return {
    ratio, expected: CARD_ASPECT, deviationPct: devPct, geometryOK, skew, landscape,
    tooNarrow: dev < 0, tooWide: dev > 0,
    widthPx: w, heightPx: h,
    score, confidence, verdict, suspectTrim,
  };
}

/* ---------- A4. PRINT LINES / ROLLER MARKS ----------
   Print lines are long, straight, axis-aligned defects from the printing
   press. They are almost invisible in a per-pixel texture measure because
   they are faint, but they stand out strongly when energy is projected onto
   an axis: a horizontal line lights up one whole row of the profile. */
function analyzePrintLines(img, b, borders) {
  const cw = b.right - b.left, ch = b.bottom - b.top;
  // Scan only the artwork interior. The border-to-artwork boundary is a huge
  // straight gradient and would otherwise be reported as a print line, so
  // inset past the measured border band (plus a little) before looking.
  const fb = Math.floor(Math.min(cw, ch) * 0.14);
  const padL = Math.floor((borders ? borders.left   : fb) + Math.min(cw, ch) * 0.03);
  const padR = Math.floor((borders ? borders.right  : fb) + Math.min(cw, ch) * 0.03);
  const padT = Math.floor((borders ? borders.top    : fb) + Math.min(cw, ch) * 0.03);
  const padB = Math.floor((borders ? borders.bottom : fb) + Math.min(cw, ch) * 0.03);
  const x0 = b.left + padL, x1 = b.right - padR;
  const y0 = b.top + padT, y1 = b.bottom - padB;
  const W = x1 - x0, H = y1 - y0;
  if (W < 30 || H < 30) return { score: 0.85, lines: [], confidence: 0.3 };

  const lumAt = (x, y) => { const p = px(img, x, y); return lum(p[0], p[1], p[2]); };

  // local high-pass, then project |hp| onto each axis
  const rowE = new Float64Array(H), colE = new Float64Array(W);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const gx = Math.abs(lumAt(x0 + x + 1, y0 + y) - lumAt(x0 + x - 1, y0 + y));
      const gy = Math.abs(lumAt(x0 + x, y0 + y + 1) - lumAt(x0 + x, y0 + y - 1));
      rowE[y] += gy;      // horizontal lines create vertical gradient
      colE[x] += gx;      // vertical lines create horizontal gradient
    }
  }
  for (let y = 0; y < H; y++) rowE[y] /= Math.max(1, W);
  for (let x = 0; x < W; x++) colE[x] /= Math.max(1, H);

  function peaks(prof, span, orient) {
    const arr = Array.from(prof).slice(2, prof.length - 2);
    if (arr.length < 12) return [];
    const med = median(arr);
    const dev = median(arr.map(v => Math.abs(v - med))) || 1;
    const out = [];
    for (let i = 2; i < prof.length - 2; i++) {
      const z = (prof[i] - med) / (dev * 1.4826);
      // a genuine print line is a narrow, isolated ridge
      if (z > 9 && prof[i] >= prof[i - 1] && prof[i] >= prof[i + 1]) {
        out.push({ orientation: orient, position: i, z: +z.toFixed(1),
                   at: orient === 'horizontal' ? (i / span) : (i / span) });
      }
    }
    // merge adjacent
    const merged = [];
    for (const p of out) {
      const last = merged[merged.length - 1];
      if (last && p.position - last.position <= 3) { if (p.z > last.z) merged[merged.length - 1] = p; }
      else merged.push(p);
    }
    return merged.slice(0, 6);
  }

  let hLines = peaks(rowE, H, 'horizontal');
  let vLines = peaks(colE, W, 'vertical');

  /* Printed design is full of straight lines too: a text box's edge, a name
     bar, Riftbound's frame rules. Those are STEPS (one side lighter than
     the other) and strong. A roller or print line is a faint, thin RIDGE
     on otherwise unchanged artwork. Keep only the ridges. */
  const rowM = new Float64Array(H), colM = new Float64Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x += 2) { const v = lumAt(x0 + x, y0 + y); rowM[y] += v; colM[x] += v; colM[Math.min(W - 1, x + 1)] += v; }
  for (let y = 0; y < H; y++) rowM[y] /= Math.ceil(W / 2);
  for (let x = 0; x < W; x++) colM[x] /= H;
  const k = Math.max(3, Math.round(Math.min(W, H) * 0.006));
  // A gradient peak sits on one EDGE of a line, so look around it: the far
  // neighbours (3k away) are clear of a thin line on both sides.
  const ridgeOnly = (set, m) => set.filter(l => {
    const i = l.position, n = m.length;
    const a = m[Math.max(0, i - 3 * k)], c = m[Math.min(n - 1, i + 3 * k)], base = (a + c) / 2;
    let ridge = 0;
    for (let j = Math.max(0, i - 2 * k); j <= Math.min(n - 1, i + 2 * k); j++) ridge = Math.max(ridge, Math.abs(m[j] - base));
    const step = Math.abs(a - c);
    return ridge > step * 1.5 && ridge > 3 && ridge < 30;
  });
  const oneEach = (set) => set.filter((l, idx) => !set.some((o, j) => j < idx && Math.abs(o.position - l.position) <= 2 * k));
  hLines = oneEach(ridgeOnly(hLines, rowM));
  vLines = oneEach(ridgeOnly(vLines, colM));

  /* A press defect is one or a few ISOLATED lines. A holo pattern, screen
     texture or engraved background produces many, evenly-spaced ridges.
     Reject a set that looks periodic rather than reporting the whole
     texture as damage. */
  const looksPeriodic = (set) => {
    if (set.length > 5) return true;      // a whole field of ridges is texture
    if (set.length < 4) return false;
    const gaps = [];
    for (let i = 1; i < set.length; i++) gaps.push(set[i].position - set[i - 1].position);
    if (!gaps.length) return false;
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (mean <= 0) return false;
    const sd = Math.sqrt(gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length);
    return (sd / mean) < 0.35;          // regular spacing => texture, not defects
  };
  let periodic = false;
  if (looksPeriodic(hLines)) { hLines = []; periodic = true; }
  if (looksPeriodic(vLines)) { vLines = []; periodic = true; }

  const lines = hLines.concat(vLines);
  const worstZ = lines.reduce((m, l) => Math.max(m, l.z), 0);
  // Saturating penalty: a print line is a real defect, but one faint line
  // should not zero the surface score the way a linear penalty would.
  const excess = Math.max(0, worstZ - 9);
  const penalty = 0.5 * (1 - Math.exp(-excess / 22)) + Math.min(0.15, (lines.length - 1) * 0.05);
  const score = clamp(1 - Math.max(0, penalty), 0.3, 1);

  return { score, lines, periodic, confidence: periodic ? 0.4 : 0.6 };
}


/* ---------- D1. SURFACE ZONE GRID ----------
   Splits the card interior into a grid and scores each cell against the
   card's own baseline, so a defect can be located rather than just totalled. */
function analyzeZoneGrid(img, b, cols, rows) {
  cols = cols || 4; rows = rows || 6;
  const cw = b.right - b.left, ch = b.bottom - b.top;
  const pad = Math.floor(Math.min(cw, ch) * 0.05);
  const x0 = b.left + pad, y0 = b.top + pad;
  const gw = (cw - pad * 2) / cols, gh = (ch - pad * 2) / rows;
  if (gw < 4 || gh < 4) return { cells: [], baseline: 0 };

  const lumAt = (x, y) => { const p = px(img, x, y); return lum(p[0], p[1], p[2]); };
  const cells = [];
  const energies = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx0 = Math.round(x0 + c * gw), cy0 = Math.round(y0 + r * gh);
      const cx1 = Math.round(cx0 + gw), cy1 = Math.round(cy0 + gh);
      let e = 0, n = 0, sum = 0;
      const step = Math.max(1, Math.round(Math.min(gw, gh) / 22));
      for (let y = cy0 + 1; y < cy1 - 1; y += step) {
        for (let x = cx0 + 1; x < cx1 - 1; x += step) {
          const cv = lumAt(x, y);
          const l = Math.abs(4 * cv - lumAt(x - 1, y) - lumAt(x + 1, y) - lumAt(x, y - 1) - lumAt(x, y + 1));
          e += l; sum += cv; n++;
        }
      }
      const energy = n ? e / n : 0;
      energies.push(energy);
      cells.push({ r, c, energy, mean: n ? sum / n : 0,
                   x0: cx0, y0: cy0, x1: cx1, y1: cy1 });
    }
  }
  // score each cell against the card's own median texture
  const med = median(energies) || 1;
  const mad = median(energies.map(v => Math.abs(v - med))) || 1;
  cells.forEach(cell => {
    const z = (cell.energy - med) / (mad * 1.4826);
    cell.z = z;
    cell.score = clamp(1 - Math.max(0, z - 2.2) / 7, 0, 1);
  });
  return { cells, baseline: med, cols, rows };
}

/* ---------- D1. DEFECT LIST ("what actually drove this grade") ---------- */
function buildDefectList(a) {
  const out = [];
  const sev = (s) => s < 0.5 ? 'major' : s < 0.72 ? 'moderate' : 'minor';
  const zoneName = (r, c, rows, cols) => {
    const v = r < rows / 3 ? 'upper' : r < rows * 2 / 3 ? 'middle' : 'lower';
    const h = c < cols / 3 ? 'left' : c < cols * 2 / 3 ? 'centre' : 'right';
    return v + ' ' + h;
  };

  ['front', 'back'].forEach(side => {
    const co = a.corners && a.corners[side];
    if (co && co.corners) {
      for (const [name, c] of Object.entries(co.corners)) {
        if (c.score < 0.87) out.push({
          type: 'Corner', side, where: name.replace('-', ' '), severity: sev(c.score),
          score: c.score,
          detail: c.sharpness < c.whitening ? 'rounding or loss of point' : 'whitening at the tip'
        });
      }
    }
    const ed = a.edges && a.edges[side];
    if (ed && ed.sides) {
      for (const [name, sc] of Object.entries(ed.sides)) {
        if (sc < 0.87) out.push({
          type: 'Edge', side, where: name + ' edge', severity: sev(sc), score: sc,
          detail: 'whitening or chipping along the cut'
        });
      }
    }
  });
  if (a.zones && a.zones.cells) {
    const bad = a.zones.cells.filter(c => c.score < 0.8)
      .sort((x, y) => x.score - y.score).slice(0, 6);
    for (const c of bad) out.push({
      type: 'Surface', side: 'front', where: zoneName(c.r, c.c, a.zones.rows, a.zones.cols),
      severity: sev(c.score), score: c.score,
      detail: 'localised texture anomaly (scratch, scuff or print flaw)',
      cell: { r: c.r, c: c.c }
    });
  }
  if (a.printLines && a.printLines.lines.length) {
    for (const l of a.printLines.lines.slice(0, 4)) out.push({
      type: 'Print line', side: 'front', where: l.orientation + ' line',
      severity: l.z > 16 ? 'major' : l.z > 11 ? 'moderate' : 'minor',
      score: clamp(1 - l.z / 30, 0, 1),
      detail: 'straight ' + l.orientation + ' line consistent with a press or roller mark'
    });
  }
  if (a.dimensions && a.dimensions.suspectTrim) out.push({
    type: 'Dimensions', side: 'both', where: 'whole card',
    severity: a.dimensions.deviationPct > 8 ? 'major' : 'moderate',
    score: a.dimensions.score,
    detail: 'aspect ratio is ' + a.dimensions.deviationPct.toFixed(1) +
            '% off the 63x88mm standard - possible trimming'
  });
  if (a.centeringBack && a.centeringBack.reliable && a.centeringBack.worstOffset > 15) out.push({
    type: 'Centering', side: 'back',
    where: a.centeringBack.hOffset >= a.centeringBack.vOffset ? 'horizontal' : 'vertical',
    severity: a.centeringBack.worstOffset > 35 ? 'major' : a.centeringBack.worstOffset > 25 ? 'moderate' : 'minor',
    score: a.centeringBack.score,
    detail: 'back borders measure ' + (50 + a.centeringBack.worstOffset).toFixed(0) + '/' +
            (50 - a.centeringBack.worstOffset).toFixed(0)
  });
  if (a.centering && a.centering.reliable && a.centering.worstOffset > 5) out.push({
    type: 'Centering', side: 'front', where: (a.centering.verticalDesign || a.centering.hOffset >= a.centering.vOffset) ? 'horizontal' : 'vertical',
    severity: a.centering.worstOffset > 15 ? 'major' : a.centering.worstOffset > 10 ? 'moderate' : 'minor',
    score: a.centering.score,
    detail: 'borders measure ' + (50 + a.centering.worstOffset).toFixed(0) + '/' +
            (50 - a.centering.worstOffset).toFixed(0)
  });

  const rank = { major: 0, moderate: 1, minor: 2 };
  return out.sort((x, y) => rank[x.severity] - rank[y.severity] || x.score - y.score);
}

/* ---------- B3. GRADE PROBABILITY DISTRIBUTION ----------
   A point estimate hides how much the measurement could move. We spread the
   estimate into a distribution whose width comes from the confidence, then
   zero out grades the hard caps forbid and renormalise. */
function gradeProbabilities(pointEstimate, confidence, steps, cap) {
  const sd = clamp((1 - confidence) * 1.7 + 0.28, 0.28, 2.2);
  const dist = steps.map(g => {
    const d = g - pointEstimate;
    let p = Math.exp(-(d * d) / (2 * sd * sd));
    if (cap !== undefined && g > cap + 1e-9) p = 0;
    return { grade: g, p };
  });
  const total = dist.reduce((s, d) => s + d.p, 0) || 1;
  return dist.map(d => ({ grade: d.grade, p: d.p / total }))
             .filter(d => d.p > 0.008)
             .sort((a, b) => b.p - a.p);
}

/* ---------- 6. PHOTO QUALITY ---------- */
/* Detects holographic/foil printing via chroma spread. Rainbow foil produces
   both high average chroma and high chroma variance across the card, which
   otherwise reads as surface damage. */
function detectFoil(img, b) {
  const step = Math.max(1, Math.floor(Math.min(b.right - b.left, b.bottom - b.top) / 120));
  const vals = [];
  for (let y = b.top; y <= b.bottom; y += step) {
    for (let x = b.left; x <= b.right; x += step) {
      const p = px(img, x, y);
      vals.push(Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]));
    }
  }
  if (!vals.length) return { foil: false, chromaMean: 0, chromaSd: 0 };
  const m = vals.reduce((a, c) => a + c, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, c) => a + (c - m) ** 2, 0) / vals.length);
  return { foil: m > 38 && sd > 34, chromaMean: m, chromaSd: sd };
}

function assessPhotoQuality(img, b, surface, centering) {
  const notes = [];
  const cw = b.right - b.left, ch = b.bottom - b.top;

  // --- card fills the entire frame: edges could not be isolated ---
  const W = img.width, H = img.height;
  const noMargin = b.left <= 1 && b.top <= 1 && b.right >= W - 2 && b.bottom >= H - 2;
  if (noMargin) {
    notes.push({ level: 'warn', key: 'nomargin', text:
      'The card fills the entire frame, so its cut edges could not be located. Re-shoot with a clear margin of plain background on all four sides — centering, corner and edge scores are unreliable without it.' });
  }

  // --- resolution: grading needs real detail ---
  if (Math.min(cw, ch) < 600 || Math.max(cw, ch) < 800) {
    notes.push({ level: 'warn', key: 'res', text:
      'Resolution is low for grading (' + cw + '×' + ch + '). Aim for at least 1200×1600 across the card so corner and surface defects are actually visible.' });
  }

  // --- borderless / full-art ---
  if (centering) {
    const minB = Math.min(centering.borders.left, centering.borders.right,
                          centering.borders.top, centering.borders.bottom);
    if (minB < Math.max(4, Math.min(cw, ch) * 0.02)) {
      notes.push({ level: 'warn', key: 'borderless', text:
        'No measurable border band was found — this looks like a full-art or borderless card. Centering figures below are not trustworthy for this design.' });
    }
  }

  // --- foil ---
  const f = detectFoil(img, b);
  if (f.foil) {
    notes.push({ level: 'info', key: 'foil', text:
      'Holographic or foil printing detected. Foil texture registers as surface variance, so the surface score is likely pessimistic — judge scratches by eye on this one.' });
  }

  if (surface.sharpnessIndex < 40) notes.push({ level: 'warn', key: 'blur', text: 'Image looks soft or out of focus — surface and corner scores will be unreliable.' });
  if (surface.glare > 0.05) notes.push({ level: 'warn', key: 'glare', text: 'Strong glare detected — diffuse your lighting and reshoot to avoid false surface flaws.' });

  const ratio = Math.min(cw, ch) / Math.max(cw, ch);
  if (!noMargin && (ratio < 0.55 || ratio > 0.85)) notes.push({ level: 'info', key: 'ratio', text: 'Card proportions look unusual — make sure the whole card is flat and square to the camera.' });

  return { notes, foil: f, noMargin };
}
