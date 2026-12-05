/* ============================================================
   E1. CALIBRATION
   You tell Cardlab the real grade a card came back as; it learns a linear
   correction per company and applies it to future estimates. This is the
   only way to tie these heuristics to your camera and your cards.
   ============================================================ */
var CAL_KEY = 'cardlab-calibration-v1';
var CAL = { samples: [], model: null, enabled: true };

function loadCalibration() {
  if (!STORE_OK) return;
  try {
    var raw = localStorage.getItem(CAL_KEY);
    if (!raw) return;
    var o = JSON.parse(raw);
    CAL.samples = o.samples || [];
    CAL.model = o.model || null;
    CAL.enabled = o.enabled !== false;
  } catch (e) {}
}
function saveCalibration() {
  if (!STORE_OK) return false;
  try { localStorage.setItem(CAL_KEY, JSON.stringify(CAL)); return true; }
  catch (e) { return false; }
}

/* least-squares fit of actual = a*predicted + b, per company */
function fitCalibration() {
  var companies = ['psa', 'bgs', 'cgc', 'tag'];
  var model = {};
  companies.forEach(function (co) {
    var pts = CAL.samples
      .filter(function (s) { return s.predicted[co] != null && s.actual[co] != null; })
      .map(function (s) { return [s.predicted[co], s.actual[co]]; });
    if (pts.length < 3) { model[co] = null; return; }
    var n = pts.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
    pts.forEach(function (p) { sx += p[0]; sy += p[1]; sxx += p[0] * p[0]; sxy += p[0] * p[1]; });
    var den = n * sxx - sx * sx;
    var a, b;
    if (Math.abs(den) < 1e-9) { a = 1; b = (sy - sx) / n; }         // all same prediction -> bias only
    else { a = (n * sxy - sx * sy) / den; b = (sy - a * sx) / n; }
    // keep the correction sane: refuse wild slopes from noisy small samples
    if (!isFinite(a) || a < 0.4 || a > 2.2) { a = 1; b = (sy - sx) / n; }
    // error before and after, so we can show whether it actually helps
    var mae0 = pts.reduce(function (s, p) { return s + Math.abs(p[1] - p[0]); }, 0) / n;
    var mae1 = pts.reduce(function (s, p) { return s + Math.abs(p[1] - (a * p[0] + b)); }, 0) / n;
    model[co] = { a: a, b: b, n: n, maeBefore: mae0, maeAfter: mae1 };
  });
  CAL.model = model;
  saveCalibration();
  return model;
}

function applyCalibration(grades) {
  if (!CAL.enabled || !CAL.model) return null;
  var m = CAL.model, out = {}, any = false;
  var adj = function (co, v, lo, hi, step) {
    if (!m[co]) return null;
    var v2 = m[co].a * v + m[co].b;
    v2 = Math.max(lo, Math.min(hi, v2));
    any = true;
    return step ? Math.round(v2 / step) * step : Math.round(v2);
  };
  out.psa = adj('psa', grades.psa, 1, 10, 1);
  out.bgs = adj('bgs', grades.bgs.overall, 1, 10, 0.5);
  out.cgc = adj('cgc', grades.cgc, 1, 10, 0.5);
  out.tag = adj('tag', grades.tag.points, 1, 1000, 1);
  return any ? out : null;
}

function addCalibrationSample() {
  var r = state.result;
  if (!r) { alert('Grade a card first, then record what it actually came back as.'); return; }
  var get = function (id) {
    var v = document.getElementById(id).value.trim();
    if (!v) return null;
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  };
  var actual = { psa: get('calPsa'), bgs: get('calBgs'), cgc: get('calCgc'), tag: get('calTag') };
  if (actual.psa == null && actual.bgs == null && actual.cgc == null && actual.tag == null) {
    alert('Enter at least one grade the card actually received.'); return;
  }
  CAL.samples.unshift({
    when: new Date().toISOString(),
    name: (state.front && state.front.name) || 'card',
    predicted: { psa: r.grades.psa, bgs: r.grades.bgs.overall, cgc: r.grades.cgc, tag: r.grades.tag.points },
    actual: actual
  });
  CAL.samples = CAL.samples.slice(0, 300);
  fitCalibration();
  ['calPsa', 'calBgs', 'calCgc', 'calTag'].forEach(function (id) { document.getElementById(id).value = ''; });
  renderCalibration();
  flash('Calibration sample added');
}

function removeCalSample(i) {
  CAL.samples.splice(i, 1);
  fitCalibration();
  renderCalibration();
}
function resetCalibration() {
  if (!confirm('Delete all calibration samples and the learned correction?')) return;
  CAL.samples = []; CAL.model = null;
  saveCalibration(); renderCalibration();
}
function toggleCalEnabled(on) {
  CAL.enabled = on; saveCalibration();
  if (state.result) renderResults(state.result);
  renderCalibration();
}
