/* ============================================================
   C2. PERSISTENT COLLECTION
   localStorage-backed, with graceful degradation when unavailable
   (private mode, file:// restrictions, quota exceeded).
   ============================================================ */
var STORE_KEY = 'cardlab-history-v1';
var STORE_OK = (function () {
  try { localStorage.setItem('__cl', '1'); localStorage.removeItem('__cl'); return true; }
  catch (e) { return false; }
})();

/* Thumbnails are shrunk hard before storing - full data URLs would blow the
   ~5MB localStorage quota after a handful of cards. */
function makeThumb(img, maxW) {
  maxW = maxW || 110;
  try {
    var k = Math.min(1, maxW / img.naturalWidth);
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6);
  } catch (e) { return null; }
}

function loadHistory() {
  if (!STORE_OK) return [];
  try {
    var raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    var arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(function (h) { h.when = new Date(h.when); return h; }) : [];
  } catch (e) { return []; }
}

function saveHistory() {
  if (!STORE_OK) return false;
  try {
    var slim = state.history.slice(0, 200).map(function (h) {
      return { when: h.when instanceof Date ? h.when.toISOString() : h.when,
               game: h.game, thumb: h.thumb, name: h.name,
               grades: h.grades, confidence: h.confidence, actual: h.actual || null,
               scores: h.scores || null };
    });
    localStorage.setItem(STORE_KEY, JSON.stringify(slim));
    return true;
  } catch (e) {
    // quota exceeded - drop the oldest half and retry once
    try {
      state.history = state.history.slice(0, Math.max(10, Math.floor(state.history.length / 2)));
      localStorage.setItem(STORE_KEY, JSON.stringify(state.history));
      return true;
    } catch (e2) { return false; }
  }
}

function clearHistory() {
  if (!confirm('Delete all saved cards from this device? This cannot be undone.')) return;
  state.history = [];
  try { if (STORE_OK) localStorage.removeItem(STORE_KEY); } catch (e) {}
  updateHistCount(); renderHistory();
}

function download(filename, text, mime) {
  var blob = new Blob([text], { type: mime || 'text/plain' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

function exportCSV() {
  if (!state.history.length) return;
  var rows = [['date', 'name', 'game', 'psa', 'bgs_overall', 'bgs_centering', 'bgs_corners',
               'bgs_edges', 'bgs_surface', 'cgc', 'tag_points', 'confidence_pct',
               'actual_psa', 'actual_bgs', 'actual_cgc', 'actual_tag']];
  state.history.forEach(function (h) {
    var g = h.grades, a = h.actual || {};
    rows.push([
      (h.when instanceof Date ? h.when : new Date(h.when)).toISOString(),
      h.name, h.game, g.psa, g.bgs.overall, g.bgs.centering, g.bgs.corners,
      g.bgs.edges, g.bgs.surface, g.cgc, g.tag.points, Math.round(h.confidence * 100),
      a.psa != null ? a.psa : '', a.bgs != null ? a.bgs : '',
      a.cgc != null ? a.cgc : '', a.tag != null ? a.tag : ''
    ]);
  });
  var csv = rows.map(function (r) {
    return r.map(function (v) {
      v = String(v == null ? '' : v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }).join(',');
  }).join('\n');
  download('cardlab-collection.csv', csv, 'text/csv');
}

function exportJSON() {
  if (!state.history.length) return;
  download('cardlab-collection.json', JSON.stringify({
    exported: new Date().toISOString(),
    calibration: CAL.model || null,
    cards: state.history.map(function (h) {
      return { when: h.when, name: h.name, game: h.game, grades: h.grades,
               confidence: h.confidence, scores: h.scores || null, actual: h.actual || null };
    })
  }, null, 2), 'application/json');
}
