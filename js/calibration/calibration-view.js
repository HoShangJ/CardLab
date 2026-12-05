/* ============================================================
   E1. CALIBRATION VIEW
   ============================================================ */
function renderCalibration() {
  var el = document.getElementById('calBody');
  if (!el) return;
  var m = CAL.model || {};
  var have = CAL.samples.length;

  var modelRows = ['psa', 'bgs', 'cgc', 'tag'].map(function (co) {
    var f = m[co];
    var label = co.toUpperCase();
    if (!f) return '<tr><td>' + label + '</td><td class="v muted">needs 3+ samples</td>' +
                   '<td class="v muted">&mdash;</td><td class="v muted">&mdash;</td></tr>';
    var better = f.maeAfter < f.maeBefore;
    return '<tr><td>' + label + '</td>' +
      '<td class="v">' + f.n + '</td>' +
      '<td class="v">' + f.maeBefore.toFixed(2) + '</td>' +
      '<td class="v" style="color:' + (better ? 'var(--good)' : 'var(--warn)') + '">' +
        f.maeAfter.toFixed(2) + (better ? ' &darr;' : '') + '</td></tr>';
  }).join('');

  var sampleRows = CAL.samples.slice(0, 30).map(function (s, i) {
    var p = s.predicted, a = s.actual;
    var pair = function (pv, av) {
      if (av == null) return '<span class="muted">&mdash;</span>';
      var d = av - pv;
      var col = Math.abs(d) < 0.5 ? 'var(--good)' : Math.abs(d) <= 1 ? 'var(--warn)' : 'var(--bad)';
      return pv + ' &rarr; <b style="color:' + col + '">' + av + '</b>';
    };
    return '<tr><td>' + esc(s.name).slice(0, 22) + '</td>' +
      '<td class="v">' + pair(p.psa, a.psa) + '</td>' +
      '<td class="v">' + pair(p.bgs, a.bgs) + '</td>' +
      '<td class="v">' + pair(p.cgc, a.cgc) + '</td>' +
      '<td class="v">' + pair(p.tag, a.tag) + '</td>' +
      '<td class="v"><span class="linkbtn" role="button" tabindex="0" onclick="removeCalSample(' + i + ')">remove</span></td></tr>';
  }).join('');

  el.innerHTML =
    '<div class="card pad" style="margin-bottom:16px">' +
      '<p class="eyebrow">Record a result</p>' +
      '<p class="muted" style="font-size:13.5px;max-width:62ch">Grade a card here, send it away, then come back and enter what it actually received. After three results on a scale Cardlab learns a correction for it. This is the only thing that ties these estimates to your camera and your cards.</p>' +
      (state.result
        ? '<p class="mono" style="font-size:11px;margin:10px 0 4px;color:var(--muted)">CURRENT ESTIMATE &nbsp; PSA ' +
            state.result.grades.psa + ' &nbsp;BGS ' + state.result.grades.bgs.overall.toFixed(1) +
            ' &nbsp;CGC ' + state.result.grades.cgc.toFixed(1) + ' &nbsp;TAG ' + state.result.grades.tag.points + '</p>'
        : '<p class="muted" style="font-size:13px;margin:10px 0 4px"><b>No card graded yet.</b> Grade one on the Grade tab first.</p>') +
      '<div class="calgrid">' +
        '<label>PSA actual<input id="calPsa" type="number" min="1" max="10" step="1" placeholder="e.g. 9"></label>' +
        '<label>BGS actual<input id="calBgs" type="number" min="1" max="10" step="0.5" placeholder="e.g. 9.5"></label>' +
        '<label>CGC actual<input id="calCgc" type="number" min="1" max="10" step="0.5" placeholder="e.g. 9"></label>' +
        '<label>TAG actual<input id="calTag" type="number" min="1" max="1000" step="1" placeholder="e.g. 880"></label>' +
      '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">' +
        '<button class="btn" onclick="addCalibrationSample()">Add result</button>' +
        '<label class="switch"><input type="checkbox" ' + (CAL.enabled ? 'checked' : '') +
          ' onchange="toggleCalEnabled(this.checked)"> Apply calibration to new grades</label>' +
      '</div>' +
    '</div>' +

    '<div class="card pad" style="margin-bottom:16px">' +
      '<p class="eyebrow">Learned correction</p>' +
      (have < 3
        ? '<p class="muted" style="margin:0;font-size:13.5px">Add ' + (3 - have) + ' more result' + (3 - have === 1 ? '' : 's') + ' to fit a correction. Mean absolute error will appear here so you can see whether calibration actually helps.</p>'
        : '<div class="tablewrap"><table class="ref"><tr><th>Scale</th><th style="text-align:right">Samples</th>' +
          '<th style="text-align:right">Error before</th><th style="text-align:right">Error after</th></tr>' +
          modelRows + '</table></div>' +
          '<p class="muted" style="font-size:12.5px;margin:6px 0 0">Mean absolute error, in grade points. A lower "after" means the correction is helping. Cardlab refuses implausible corrections from small, noisy samples.</p>') +
    '</div>' +

    '<div class="card pad">' +
      '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap">' +
        '<p class="eyebrow" style="margin:0">Recorded results (' + have + ')</p>' +
        (have ? '<span class="linkbtn" role="button" tabindex="0" onclick="resetCalibration()">reset all</span>' : '') +
      '</div>' +
      (have
        ? '<div class="tablewrap" style="margin-top:10px"><table class="ref"><tr><th>Card</th><th style="text-align:right">PSA</th>' +
          '<th style="text-align:right">BGS</th><th style="text-align:right">CGC</th><th style="text-align:right">TAG</th><th></th></tr>' +
          sampleRows + '</table></div>'
        : '<p class="muted" style="margin:8px 0 0;font-size:13.5px">Nothing recorded yet.</p>') +
      (!STORE_OK ? '<p class="muted" style="font-size:12.5px;margin:10px 0 0">This browser will not let Cardlab save data locally, so calibration will reset when you close the tab.</p>' : '') +
    '</div>';
}
