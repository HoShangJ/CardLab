/* ---------- 7. LABELS + GRADE MAPPING ---------- */
function conditionLabel(s) {
  if (s >= 0.95) return 'pristine';
  if (s >= 0.87) return 'near mint';
  if (s >= 0.75) return 'light wear';
  if (s >= 0.60) return 'moderate wear';
  if (s >= 0.42) return 'heavy wear';
  return 'poor';
}

function half(v) { return Math.round(v * 2) / 2; }

/* Centering scores are graded against each company's published tolerances. */
/* Back centering is judged far more leniently than the front. PSA's published
   Gem Mint standard is ~55/45 front but ~75/25 back; PSA 9 allows ~60/40 front
   and ~90/10 back. Offsets below are deviation from 50 (so 75/25 => 25). */
function centeringGradeCapBack(worstOffset, company) {
  const t = {
    psa: [[25, 10], [40, 9], [40, 8], [40, 7], [45, 6]],
    // Beckett: 9.5 needs ~60/40 on the back, a Pristine 10 tighter still
    bgs: [[5, 10], [10, 9.5], [15, 9], [20, 8.5], [25, 8], [35, 7], [40, 6]],
    cgc: [[25, 10], [32.5, 9.5], [40, 9], [45, 8]],
  }[company];
  for (const [lim, g] of t) if (worstOffset <= lim) return g;
  return 6;
}

function centeringGradeCap(worstOffset, company) {
  // worstOffset is deviation from 50/50, so 55/45 => 5
  const t = {
    psa: [[5, 10], [10, 9], [15, 8], [20, 7], [25, 6], [30, 5], [35, 4]],
    // Beckett: Pristine 10 50/50, Gem Mint 9.5 55/45, Mint 9 60/40, then
    // roughly 5 points per half grade
    bgs: [[2.5, 10], [5, 9.5], [10, 9], [15, 8.5], [20, 8], [25, 7], [30, 6]],
    // CGC Gem Mint 10 ~55/45, 9 ~60/40, 8 ~65/35
    cgc: [[5, 10], [7.5, 9.5], [10, 9], [12.5, 8.5], [15, 8], [20, 7], [30, 6]],
  }[company];
  for (const [lim, g] of t) if (worstOffset <= lim) return g;
  return 3;
}

/* ---------- TAG ----------
   TAG publishes its score bands and centering limits (taggrading.com/pages/
   scale and /rubric). It does not publish how sub-grades combine, so the
   combination below is Cardlab's model; the bands and limits are TAG's.
   Score bands: Pristine 10 990-1000, Gem Mint 10 950-989, Mint 9 900-949,
   then a half grade every 50 points down to Poor 1 at 100-149. No 9.5. */
const TAG_FRONT = [[0, 1000], [1, 990], [5, 950], [10, 900], [12.5, 850], [15, 800], [17.5, 750],
                   [20, 700], [22.5, 650], [25, 600], [27.5, 550], [30, 500], [32.5, 450], [35, 400],
                   [37.5, 350], [40, 300], [42.5, 250], [45, 200], [48.33, 150], [50, 100]];
// TCG backs: Pristine 52/48, Gem Mint 65/35, 9 75/25, 8.5 85/15, 8 95/5
const TAG_BACK = [[0, 1000], [2, 990], [15, 950], [25, 900], [35, 850], [45, 800], [50, 600]];

function tagInterp(table, off) {
  if (off <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (off <= table[i][0]) {
      const [x0, y0] = table[i - 1], [x1, y1] = table[i];
      return y0 + (y1 - y0) * (off - x0) / (x1 - x0);
    }
  }
  return table[table.length - 1][1];
}
// the best score a given centering allows: the ceiling of its band
function tagCentCap(table, off) {
  const p = tagInterp(table, off);
  if (p >= 990) return 1000;
  if (p >= 950) return 989;
  return Math.floor(p / 50) * 50 + 49;
}
function tagGradeFromPoints(p) {
  if (p >= 950) return 10;
  return clamp(Math.floor(p / 50) / 2, 1, 9);
}
function tagLabel(p) {
  if (p >= 990) return 'Pristine';
  if (p >= 950) return 'Gem Mint';
  const g = tagGradeFromPoints(p);
  const n = { 9: 'Mint', 8.5: 'NM MT+', 8: 'NM MT', 7.5: 'NM+', 7: 'NM', 6.5: 'EX MT+', 6: 'EX MT',
              5.5: 'EX+', 5: 'EX', 4.5: 'VG EX+', 4: 'VG EX', 3.5: 'VG+', 3: 'VG', 2.5: 'Good+',
              2: 'Good', 1.5: 'Fair', 1: 'Poor' };
  return n[g] || 'Graded';
}
const subPts = (s) => Math.round(100 + 900 * clamp(s, 0, 1));

function calculateGrades(a) {
  const centReliable = a.centering.reliable !== false;
  const backReliable = a.centeringBack && a.centeringBack.reliable !== false;
  const dims = a.dimensions;
  const s = {
    centering: a.centering.score,
    corners: a.corners.score,
    edges: a.edges.score,
    surface: a.surface.score,
  };
  // reasons record WHY each grade landed where it did (D3)
  const reasons = { psa: [], bgs: [], cgc: [], tag: [] };

  const capFor = (company) => {
    let cap = 10, why = null;
    if (centReliable) {
      const c = centeringGradeCap(a.centering.worstOffset, company);
      if (c < cap) { cap = c; why = { source: 'Front centering',
        detail: (50 + a.centering.worstOffset).toFixed(0) + '/' + (50 - a.centering.worstOffset).toFixed(0) +
                ' limits this scale to ' + c }; }
    }
    // A1: backs are judged far more leniently, but they still cap the grade
    if (backReliable) {
      const bc = centeringGradeCapBack(a.centeringBack.worstOffset, company);
      if (bc < cap) { cap = bc; why = { source: 'Back centering',
        detail: (50 + a.centeringBack.worstOffset).toFixed(0) + '/' + (50 - a.centeringBack.worstOffset).toFixed(0) +
                ' on the reverse limits this scale to ' + bc }; }
    }
    // A2: a card that may have been trimmed cannot grade high
    if (dims && dims.suspectTrim) {
      const dc = dims.deviationPct > 8 ? 4 : 8;
      if (dc < cap) { cap = dc; why = { source: 'Dimensions',
        detail: 'aspect ratio ' + dims.deviationPct.toFixed(1) + '% off standard - possible trim' }; }
    }
    return { cap, why };
  };

  const weakestName = Object.entries(s).sort((x, y) => x[1] - y[1])[0][0];
  const weakestVal = Math.min(...Object.values(s));

  // ---- PSA: single whole-number grade, held back by the weakest attribute
  const psaComposite = s.centering * 0.2 + s.corners * 0.3 + s.edges * 0.2 + s.surface * 0.3;
  let psaRaw = Math.round(1 + psaComposite * 9);
  const pc = capFor('psa');
  let psa = Math.min(psaRaw, pc.cap);
  if (pc.cap < psaRaw && pc.why) reasons.psa.push(pc.why);
  const psaWeakest = Math.round(1 + weakestVal * 9);
  if (psaWeakest + 1 < psa) reasons.psa.push({ source: 'Weakest attribute',
    detail: weakestName + ' at ' + (weakestVal * 10).toFixed(1) + '/10 holds the overall grade down' });
  psa = clamp(Math.min(psa, psaWeakest + 1), 1, 10);
  if (!reasons.psa.length) reasons.psa.push({ source: 'Overall condition',
    detail: 'no single attribute capped this grade' });

  // ---- BGS: four subgrades, overall capped near the weakest
  const bgsCap = capFor('bgs');
  const sub = {
    centering: clamp(half(centReliable
      ? Math.min(1 + s.centering * 9, centeringGradeCap(a.centering.worstOffset, 'bgs'))
      : 1 + s.centering * 9), 1, 10),
    corners:   clamp(half(1 + s.corners * 9), 1, 10),
    edges:     clamp(half(1 + s.edges * 9), 1, 10),
    surface:   clamp(half(1 + s.surface * 9), 1, 10),
  };
  const subVals = Object.values(sub);
  const bgsAvg = subVals.reduce((x, y) => x + y, 0) / 4;
  const bgsWeak = Math.min(...subVals);
  const bgsWeakName = Object.entries(sub).sort((x, y) => x[1] - y[1])[0][0];
  let bgsOverall = clamp(half(Math.min(bgsAvg, bgsWeak + 1)), 1, 10);
  if (bgsCap.cap < bgsOverall && bgsCap.why) { bgsOverall = clamp(half(Math.min(bgsOverall, bgsCap.cap)), 1, 10); reasons.bgs.push(bgsCap.why); }
  reasons.bgs.push({ source: 'Weakest subgrade',
    detail: bgsWeakName + ' at ' + bgsWeak.toFixed(1) + ' pins the overall near it' });

  // ---- CGC: half-point scale, surface and corners weighted a little heavier
  const cgcComposite = s.centering * 0.2 + s.corners * 0.3 + s.edges * 0.2 + s.surface * 0.3;
  let cgcRaw = half(1 + cgcComposite * 9);
  const cc = capFor('cgc');
  let cgc = Math.min(cgcRaw, cc.cap);
  if (cc.cap < cgcRaw && cc.why) reasons.cgc.push(cc.why);
  const cgcWeak = half(1 + weakestVal * 9) + 1;
  if (cgcWeak < cgc) reasons.cgc.push({ source: 'Weakest attribute',
    detail: weakestName + ' at ' + (weakestVal * 10).toFixed(1) + '/10' });
  cgc = clamp(Math.min(cgc, cgcWeak), 1, 10);
  if (!reasons.cgc.length) reasons.cgc.push({ source: 'Overall condition', detail: 'no single attribute capped this grade' });

  // ---- TAG: eight sub-grades (front and back x centering, corners, edges,
  // surface) on the 1000-point scale, held to TAG's centering bands
  const side = (k, sd) => (a[k] && a[k][sd] && typeof a[k][sd].score === 'number') ? a[k][sd].score : s[k];
  const fOff = a.centering.worstOffset, bOff = a.centeringBack ? a.centeringBack.worstOffset : 0;
  const tagSub = {
    front: {
      centering: centReliable ? Math.round(tagInterp(TAG_FRONT, fOff)) : subPts(s.centering),
      corners: subPts(side('corners', 'front')),
      edges: subPts(side('edges', 'front')),
      surface: subPts(a.surface.score),
    },
    back: {
      centering: backReliable ? Math.round(tagInterp(TAG_BACK, bOff)) : 900,
      corners: subPts(side('corners', 'back')),
      edges: subPts(side('edges', 'back')),
      surface: subPts(side('surface', 'back')),
    },
  };
  const sideMean = (o) => (o.centering + o.corners + o.edges + o.surface) / 4;
  // Front carries more of the score than the back. A single weak attribute
  // holds the total near it (as one significant defect does), judged on the
  // front/back-blended attribute like the other scales so one worn back
  // corner is not treated as if every corner were worn.
  const tagWeak = subPts(weakestVal) + 100;
  let tagPoints = Math.round(Math.min(sideMean(tagSub.front) * 0.62 + sideMean(tagSub.back) * 0.38, tagWeak));
  let tagCap = 1000, tagCapWhy = null;
  if (centReliable) {
    const c = tagCentCap(TAG_FRONT, fOff);
    if (c < tagCap) { tagCap = c; tagCapWhy = { source: 'Front centering',
      detail: (50 + fOff).toFixed(0) + '/' + (50 - fOff).toFixed(0) + ' caps the TAG score at ' + c + ' (' + tagLabel(c) + ')' }; }
  }
  if (backReliable) {
    const c = tagCentCap(TAG_BACK, bOff);
    if (c < tagCap) { tagCap = c; tagCapWhy = { source: 'Back centering',
      detail: (50 + bOff).toFixed(0) + '/' + (50 - bOff).toFixed(0) + ' on the back caps the TAG score at ' + c }; }
  }
  if (dims && dims.suspectTrim) {
    const c = dims.deviationPct > 8 ? 449 : 849;
    if (c < tagCap) { tagCap = c; tagCapWhy = { source: 'Dimensions',
      detail: 'aspect ratio ' + dims.deviationPct.toFixed(1) + '% off standard - possible trim' }; }
  }
  if (tagPoints > tagCap) { tagPoints = tagCap; if (tagCapWhy) reasons.tag.push(tagCapWhy); }
  tagPoints = clamp(tagPoints, 100, 1000);
  const tagGrade = tagGradeFromPoints(tagPoints);
  const tagNames = { centering: 'centering', corners: 'corners', edges: 'edges', surface: 'surface' };
  let weakKey = null, weakSide = null;
  ['front', 'back'].forEach(sd => Object.keys(tagSub[sd]).forEach(k => {
    if (weakKey === null || tagSub[sd][k] < tagSub[weakSide][weakKey]) { weakKey = k; weakSide = sd; }
  }));
  if (tagWeak < Math.min(tagCap, sideMean(tagSub.front) * 0.62 + sideMean(tagSub.back) * 0.38)) reasons.tag.push({ source: 'Weakest attribute',
    detail: weakestName + ' at ' + subPts(weakestVal) + ' holds the score near it (lowest sub-grade: ' + weakSide + ' ' + tagNames[weakKey] + ' ' + tagSub[weakSide][weakKey] + ')' });
  if (!reasons.tag.length) reasons.tag.push({ source: 'Eight sub-grades',
    detail: 'front ' + Math.round(sideMean(tagSub.front)) + ', back ' + Math.round(sideMean(tagSub.back)) + '; nothing capped it' });

  // Pristine designations: perfect-centred and essentially flawless
  const flawless = Math.min(s.corners, s.edges, s.surface) >= 0.985;
  const cgcPristine = cgc === 10 && centReliable && fOff <= 1.5 && flawless;
  const bgsBlackLabel = bgsOverall === 10 && Math.min(sub.centering, sub.corners, sub.edges, sub.surface) >= 10;

  return {
    psa,
    bgs: { overall: bgsOverall, ...sub },
    cgc,
    tag: { points: tagPoints, grade: tagGrade, label: tagLabel(tagPoints), pristine: tagPoints >= 990,
           sub: tagSub, cap: tagCap },
    cgcPristine, bgsBlackLabel,
    reasons,
    caps: { psa: pc.cap, bgs: bgsCap.cap, cgc: cc.cap, tag: tagCap },
  };
}

function gradeLabel(company, g) {
  const psaNames = {10:'Gem Mint',9:'Mint',8:'NM-MT',7:'Near Mint',6:'EX-MT',5:'Excellent',4:'VG-EX',3:'Very Good',2:'Good',1:'Poor'};
  const bgsNames = {10:'Pristine',9.5:'Gem Mint',9:'Mint',8.5:'NM-MT+',8:'NM-MT',7.5:'Near Mint+',7:'Near Mint',6.5:'EX-MT+',6:'EX-MT',5.5:'Excellent+',5:'Excellent'};
  // CGC's current scale: Pristine 10 and Gem Mint 10, then Mint+ 9.5
  const cgcNames = {10:'Gem Mint',9.5:'Mint+',9:'Mint',8.5:'NM/Mint+',8:'NM/Mint',7.5:'NM+',7:'Near Mint',6.5:'EX/NM+',6:'EX/NM',5.5:'EX+',5:'Excellent',4.5:'VG/EX+',4:'VG/EX',3.5:'VG+',3:'Very Good',2.5:'Good+',2:'Good',1.5:'Fair',1:'Poor'};
  if (company === 'psa') return psaNames[g] || 'Graded';
  if (company === 'bgs') return bgsNames[g] || (g >= 4 ? 'Very Good' : 'Good');
  if (company === 'cgc') return cgcNames[g] || (g >= 4 ? 'Very Good' : 'Good');
  if (company === 'tag') return tagLabel(g);
  return '';
}

function overallConfidence(a) {
  const w = [
    [a.centering.confidence, 0.3],
    [a.corners.confidence, 0.25],
    [a.edges.confidence, 0.2],
    [a.surface.confidence, 0.25],
  ];
  return w.reduce((s, [c, k]) => s + c * k, 0);
}

function worthGrading(grades) {
  const norm = (grades.psa / 10 + grades.bgs.overall / 10 + grades.cgc / 10 + grades.tag.points / 1000) / 4;
  if (norm >= 0.88) return { verdict: 'strong', text: 'Strong candidate for submission' };
  if (norm >= 0.78) return { verdict: 'borderline', text: 'Borderline — worth submitting only if the card carries value' };
  return { verdict: 'raw', text: 'Likely better kept raw' };
}

/* ---------- MASTER ---------- */
/* A point estimate at 55% confidence implies precision the data cannot
   support. Widen each grade into a plausible range, tightening as the
   confidence in the underlying measurements rises. */
function gradeRanges(grades, confidence) {
  const spread = clamp((1 - confidence) * 2.6, 0, 1.6);
  const w10 = Math.round(spread * 2) / 2;                 // half-point scales
  const wPsa = Math.round(spread);                        // whole-number scale
  const wTag = Math.round(spread * 90);                   // 1000-point scale

  const band = (v, w, lo, hi, step) => {
    if (w <= 0) return null;
    const a = Math.max(lo, v - w), b = Math.min(hi, v + w);
    if (a >= b) return null;
    return { lo: step ? Math.round(a / step) * step : a,
             hi: step ? Math.round(b / step) * step : b };
  };

  return {
    psa: band(grades.psa, wPsa, 1, 10, 1),
    bgs: band(grades.bgs.overall, w10, 1, 10, 0.5),
    cgc: band(grades.cgc, w10, 1, 10, 0.5),
    tag: band(grades.tag.points, wTag, 1, 1000, 1),
  };
}

function analyzeCard(frontImg, backImg, opts) {
  opts = opts || {};
  // When the user has aligned the card in the crop tool we know exactly where
  // it sits, which is far more reliable than inferring it from the background.
  const fb = opts.boundsFront
    ? Object.assign({ detected: true, bg: sampleBackground(frontImg) }, opts.boundsFront)
    : detectCardBounds(frontImg);
  const bb = opts.boundsBack
    ? Object.assign({ detected: true, bg: sampleBackground(backImg) }, opts.boundsBack)
    : detectCardBounds(backImg);

  const centering = analyzeCentering(frontImg, fb, { verticalDesign: opts.game === 'riftbound' });
  const centeringBack = analyzeCentering(backImg, bb);
  const cornerMm = opts.game === 'riftbound' ? 3.8 : 2.6;
  const cornersF = analyzeCorners(frontImg, fb, fb.bg, { cornerMm });
  const cornersB = analyzeCorners(backImg, bb, bb.bg, { cornerMm });
  const edgesF = analyzeEdges(frontImg, fb);
  const edgesB = analyzeEdges(backImg, bb);
  const surfF = analyzeSurface(frontImg, fb);
  const surfB = analyzeSurface(backImg, bb);

  const merge = (f, b, wf = 0.6) => ({
    score: f.score * wf + b.score * (1 - wf),
    confidence: (f.confidence + b.confidence) / 2,
  });

  const corners = { ...cornersF, ...merge(cornersF, cornersB), front: cornersF, back: cornersB };
  corners.condition = conditionLabel(corners.score);
  const edges = { ...edgesF, ...merge(edgesF, edgesB), front: edgesF, back: edgesB };
  edges.condition = conditionLabel(edges.score);
  const surface = { ...surfF, ...merge(surfF, surfB), front: surfF, back: surfB };
  surface.condition = conditionLabel(surface.score);

  // A2 dimensions, A4 print lines, D1 zone grid
  const dimensions = analyzeDimensions(fb, { userCropped: !!opts.userCropped, skew: fb.skew || 0 });
  const printLines = analyzePrintLines(frontImg, fb, centering.reliable ? centering.borders : null);
  const zones = analyzeZoneGrid(frontImg, fb, 4, 6);

  // print lines are a surface defect, so let them pull the surface score down
  const surfaceAdj = Object.assign({}, surface, {
    score: clamp(surface.score * 0.82 + printLines.score * 0.18, 0, 1)
  });
  surfaceAdj.condition = conditionLabel(surfaceAdj.score);

  const a = { centering, centeringBack, corners, edges, surface: surfaceAdj,
              dimensions, printLines, zones,
              bounds: { front: fb, back: bb } };
  const grades = calculateGrades(a);

  const qF = assessPhotoQuality(frontImg, fb, surfF, centering);
  const qB = assessPhotoQuality(backImg, bb, surfB, centeringBack);
  // None of the three supported games prints a foil back; a colourful back
  // (the English swirl, the Japanese rainbow) only looks like foil to a
  // colour-variance test.
  if (qB.foil && qB.foil.foil) {
    qB.foil.foil = false;
    qB.notes = qB.notes.filter(n => n.key !== 'foil');
  }
  const notes = [
    ...qF.notes.map(n => ({ ...n, side: 'front' })),
    ...qB.notes.map(n => ({ ...n, side: 'back' })),
  ];

  // Reliability flags materially change how much the numbers should be trusted.
  const userCropped = !!opts.userCropped;
  const flags = {
    userCropped,
    // A user-aligned card has verified geometry, so the auto-detection
    // warnings about framing no longer apply.
    noMargin: userCropped ? false : (qF.noMargin || qB.noMargin),
    foil: qF.foil.foil || qB.foil.foil,
    borderless: notes.some(n => n.key === 'borderless'),
    lowRes: notes.some(n => n.key === 'res'),
  };
  if (userCropped) {
    for (let i = notes.length - 1; i >= 0; i--) {
      if (notes[i].key === 'nomargin' || notes[i].key === 'ratio') notes.splice(i, 1);
    }
  }

  let conf = overallConfidence(a);
  if (flags.noMargin) conf *= 0.55;
  if (flags.borderless) conf *= 0.7;
  if (flags.lowRes) conf *= 0.8;
  if (flags.foil) conf *= 0.88;
  // Verified geometry removes the largest single source of measurement error.
  if (userCropped) conf = conf + (0.95 - conf) * 0.35;
  conf = clamp(conf, 0.1, 0.95);

  // Game awareness: what the back says about the card, and whether that
  // agrees with what the user picked
  const game = opts.game || 'pokemon-en';
  let backId = null, mismatch = null, frameAgrees = null;
  if (typeof classifyBack === 'function') {
    backId = classifyBack(backImg, bb);
    mismatch = backMismatch(game, backId);
    frameAgrees = backFrameAgrees(game, backId);
    if (frameAgrees === false && !mismatch && centeringBack.reliable) {
      centeringBack.confidence = Math.min(centeringBack.confidence, 0.45);
      notes.push({ key: 'backframe', side: 'back', level: 'warn',
        text: 'The back\u2019s frame does not look like a ' + gameProfile(game).backName +
              '. Glare, a sleeve or the wrong game selected can cause this; back centering is less certain.' });
    }
  }

  const worth = worthGrading(grades);
  const defects = buildDefectList(a);
  const half10 = [1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10];
  const probabilities = {
    psa: gradeProbabilities(grades.psa, conf, [1,2,3,4,5,6,7,8,9,10], grades.caps.psa),
    bgs: gradeProbabilities(grades.bgs.overall, conf, half10, grades.caps.bgs),
    cgc: gradeProbabilities(grades.cgc, conf, half10, grades.caps.cgc),
    tag: gradeProbabilities(grades.tag.grade, conf, [1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,8.5,9,10],
                            tagGradeFromPoints(grades.caps.tag)),
  };
  return {
    ...a,
    grades,
    defects,
    probabilities,
    ranges: gradeRanges(grades, conf),
    confidence: conf,
    flags,
    worth,
    game, backId, mismatch,
    nextSteps: buildNextSteps({ grades, confidence: conf, flags, notes, worth,
                                centering, corners, edges, surface }),
    notes,
  };
}

/* Turns the analysis into a short, ordered list of what the person should
   actually do next - the thing a report is for. */
function buildNextSteps(r) {
  const steps = [];
  const g = r.grades;

  // 1. Anything that makes the read itself untrustworthy comes first.
  if (r.flags.noMargin) {
    steps.push({ tone: 'fix', title: 'Re-shoot with background visible',
      text: 'The card fills the whole frame, so its cut edges cannot be located. Leave a clear margin of plain background on all four sides.' });
  }
  if (!r.flags.userCropped) {
    steps.push({ tone: 'fix', title: 'Align both images',
      text: 'Crop & Align corrects camera tilt, which is the largest single source of grading error. On a test card a 20\u00b0 tilt that reads 54/46 straight off the photo comes back to 49/51 once aligned.' });
  }
  if (r.flags.lowRes) {
    steps.push({ tone: 'fix', title: 'Shoot at a higher resolution',
      text: 'Corner wear and fine scratches are not resolvable at this size. Aim for at least 1200×1600 across the card itself.' });
  }
  if (r.confidence < 0.5 && steps.length === 0) {
    steps.push({ tone: 'fix', title: 'Improve the photographs',
      text: 'Confidence is low, so treat every number here as provisional. The photography guide covers lighting, framing and focus.' });
  }

  // 2. The weakest attribute is what a grader would knock the card for.
  const attrs = [
    { k: 'Centering', s: r.centering.score },
    { k: 'Corners',   s: r.corners.score },
    { k: 'Edges',     s: r.edges.score },
    { k: 'Surface',   s: r.surface.score },
  ].sort((x, y) => x.s - y.s);
  const weakest = attrs[0];
  if (weakest.s < 0.8) {
    const detail = {
      Centering: 'Centering is fixed at printing and cannot be improved — it caps the grade regardless of everything else.',
      Corners:   'Check the weakest corner under the Surface Inspector before paying to submit; corner wear is the most common reason a card misses a 10.',
      Edges:     'Look along the weakest edge for whitening. On dark-bordered cards this is what usually separates a 9 from a 10.',
      Surface:   'Inspect the surface with the Gloss & relief filter to confirm whether these are real defects or just foil texture.'
    }[weakest.k];
    steps.push({ tone: 'check', title: weakest.k + ' is the limiting factor',
      text: detail + ' It scores ' + (weakest.s * 10).toFixed(1) + '/10 here.' });
  }

  // 3. Where to send it, if anywhere.
  if (r.worth.verdict === 'strong') {
    // compare like with like: TAG on its 10-point equivalent, not points/1000
    const scales = [
      { n: 'PSA', v: g.psa }, { n: 'BGS', v: g.bgs.overall },
      { n: 'CGC', v: g.cgc }, { n: 'TAG', v: g.tag.grade }
    ];
    const top = Math.max.apply(null, scales.map(x => x.v));
    const leaders = scales.filter(x => x.v === top).map(x => x.n);
    const where = leaders.length === scales.length
      ? 'All four scales land on the same grade here, so price and turnaround can decide where to send it.'
      : 'It reads highest on ' + leaders.join(' and ') + ' here.';
    steps.push({ tone: 'go', title: 'Worth submitting',
      text: where + ' Check recent sold prices for graded versus raw copies of this exact card before paying submission fees \u2014 the calculator above does the sums.' });
  } else if (r.worth.verdict === 'borderline') {
    steps.push({ tone: 'check', title: 'Only submit if the card carries value',
      text: 'At these grades the slab premium may not cover submission and shipping. Compare sold listings for graded and raw copies before deciding.' });
  } else {
    steps.push({ tone: 'hold', title: 'Likely better sold raw',
      text: 'Measured condition falls short of where grading usually adds value. A sharp, well-lit raw listing often nets more than a low-grade slab.' });
  }

  return steps;
}
