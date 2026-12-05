/* ============================================================
   REPORT PANELS
   TAG-style breakdown, game notes, back-mismatch prompt, the
   "is it worth grading?" calculator and the shareable report image.
   ============================================================ */

/* ---------- back says it is a different game ---------- */
function mismatchBanner(r){
  if(!r.mismatch) return '';
  var target = gameProfile(r.mismatch.game);
  return '<div class="card pad mismatch" style="margin-bottom:16px">'+
    '<p class="eyebrow" style="color:var(--warn)">Check the card type</p>'+
    '<h3 style="margin-bottom:6px">This looks like a '+esc(target.label)+' card</h3>'+
    '<p style="margin:0 0 12px;font-size:13.5px">'+esc(r.mismatch.text)+' You picked <b>'+esc(gameName(r.game))+
    '</b>. The card type decides which back Cardlab expects and which notes apply; the grades themselves barely change.</p>'+
    '<button class="btn small-ink" onclick="setGame(\''+target.id+'\');runAnalysis()">Switch to '+esc(target.label)+' and re-grade</button>'+
  '</div>';
}

/* ---------- TAG: eight sub-grades and DINGS ---------- */
/* TAG calls a defect that changes the grade a DING. Here: every defect the
   report rates moderate or major, plus centering past TAG's Gem Mint limits. */
function tagDings(r){
  var out = (r.defects||[]).filter(function(d){ return d.severity !== 'minor'; });
  return out;
}
function tagCell(p){
  var tone = p >= 950 ? 'ok' : p >= 850 ? 'mid' : 'bad';
  return '<td class="tg tg-'+tone+'">'+p+'</td>';
}
function tagPanel(r){
  var t = r.grades.tag;
  if(!t || !t.sub) return '';
  var rows = [['Centering','centering'],['Corners','corners'],['Edges','edges'],['Surface','surface']];
  var dings = tagDings(r);
  var groups = {};
  dings.forEach(function(d){
    var key = (d.side==='back'?'Back':d.side==='both'?'Card':'Front')+' '+d.type.toLowerCase();
    (groups[key] = groups[key] || []).push(d);
  });
  var gKeys = Object.keys(groups);
  return '<div class="card pad" style="margin-bottom:16px">'+
    '<p class="eyebrow">TAG-style breakdown</p>'+
    '<div class="tag-head">'+
      '<div class="tag-score"><b>'+t.points+'</b><span>/1000</span></div>'+
      '<div><p class="tag-label">'+esc(t.label)+' '+(t.grade===10?'10':t.grade.toFixed(t.grade%1?1:0))+
        (t.pristine?' <span class="ribbon">Pristine</span>':'')+'</p>'+
      '<p class="muted" style="margin:2px 0 0;font-size:12.5px">TAG’s bands: Pristine 10 at 990+, Gem Mint 10 at 950–989, Mint 9 at 900–949, then half a grade every 50 points. TAG has no 9.5.</p></div>'+
    '</div>'+
    '<div class="tablewrap"><table class="tagtable">'+
      '<tr><th></th><th>Front</th><th>Back</th></tr>'+
      rows.map(function(rw){ return '<tr><td>'+rw[0]+'</td>'+tagCell(t.sub.front[rw[1]])+tagCell(t.sub.back[rw[1]])+'</tr>'; }).join('')+
    '</table></div>'+
    '<p class="dings-hd"><b>'+dings.length+'</b> DING'+(dings.length===1?'':'S')+' <span class="muted">(defects that move the grade)</span></p>'+
    (gKeys.length ?
      '<ul class="dings">'+gKeys.map(function(k){
        var list = groups[k];
        return '<li><span class="dk">'+esc(k)+'</span><span class="dn">'+list.length+'</span>'+
          '<span class="dd">'+list.slice(0,3).map(function(d){ return esc(d.where)+' — '+esc(d.detail); }).join('; ')+'</span></li>';
      }).join('')+'</ul>'
      : '<p class="muted" style="font-size:13px;margin:6px 0 0">None found on these photos.</p>')+
    '<p class="muted" style="font-size:11.5px;margin:12px 0 0">The bands and centering limits are TAG’s published ones (front 51/49 for Pristine, 55/45 for Gem Mint; TCG backs 52/48 and 65/35). '+
    'TAG does not publish how it combines sub-grades, so that part is Cardlab’s model.</p>'+
  '</div>';
}

/* ---------- notes for this game ---------- */
function gameNotesPanel(r){
  var p = gameProfile(r.game);
  if(!p || !p.notes) return '';
  var relevant = {
    'en-centering': r.centering.reliable && r.centering.worstOffset > 4,
    'en-printlines': r.printLines && r.printLines.lines.length > 0 || (r.flags && r.flags.foil),
    'jp-gloss': r.surface.score < 0.88,
    'jp-centering': r.centering.reliable && r.centering.worstOffset > 7,
    'rb-edges': r.edges.score < 0.88,
    'rb-backs': r.backId && r.backId.kind === 'riftbound'
  };
  var notes = p.notes.slice().sort(function(a,b){ return (relevant[b.key]?1:0) - (relevant[a.key]?1:0); });
  return '<div class="card pad" style="margin-bottom:16px">'+
    '<p class="eyebrow">For '+esc(p.label)+' cards</p>'+
    '<ul class="gnotes">'+notes.map(function(n){
      return '<li'+(relevant[n.key]?' class="hit"':'')+'><b>'+esc(n.title)+(relevant[n.key]?' <span class="applies">applies here</span>':'')+'</b>'+
        '<span>'+esc(n.text)+'</span></li>';
    }).join('')+'</ul>'+
  '</div>';
}

/* ---------- is it worth grading? ----------
   Uses the grade probabilities, so a card that is 60% likely to be a 9 and
   30% a 10 is valued as exactly that, not as "a 9". Prices come from the
   user: Cardlab has no market data and makes no guesses. */
var WORTH = { company: 'psa', cur: '$', fee: '' };
(function(){ try{ var w = JSON.parse(localStorage.getItem('cardlab.worth')||'null'); if(w){ WORTH.company = w.company||'psa'; WORTH.cur = w.cur||'$'; WORTH.fee = w.fee||''; } }catch(e){} })();

var WORTH_TIERS = {
  psa: [['PSA 10', function(g){ return g >= 10; }], ['PSA 9', function(g){ return g >= 9 && g < 10; }], ['PSA 8 or lower', function(g){ return g < 9; }]],
  bgs: [['BGS 9.5 or 10', function(g){ return g >= 9.5; }], ['BGS 9', function(g){ return g >= 9 && g < 9.5; }], ['BGS 8.5 or lower', function(g){ return g < 9; }]],
  cgc: [['CGC 10', function(g){ return g >= 10; }], ['CGC 9 or 9.5', function(g){ return g >= 9 && g < 10; }], ['CGC 8.5 or lower', function(g){ return g < 9; }]],
  tag: [['TAG 10', function(g){ return g >= 10; }], ['TAG 9', function(g){ return g >= 9 && g < 10; }], ['TAG 8.5 or lower', function(g){ return g < 9; }]]
};

function tierProbs(r, co){
  var dist = (r.probabilities && r.probabilities[co]) || [];
  return WORTH_TIERS[co].map(function(t){
    var p = 0; dist.forEach(function(d){ if(t[1](d.grade)) p += d.p; });
    return p;
  });
}

function worthPanel(r){
  var co = WORTH.company;
  var probs = tierProbs(r, co);
  var tabs = ['psa','bgs','cgc','tag'].map(function(c){
    return '<button type="button" aria-pressed="'+(c===co)+'" onclick="setWorthCompany(\''+c+'\')">'+c.toUpperCase()+'</button>';
  }).join('');
  return '<div class="card pad" style="margin-bottom:16px" id="worthCard">'+
    '<p class="eyebrow">Is it worth grading?</p>'+
    '<p class="muted" style="font-size:13px;margin:-2px 0 12px;max-width:64ch">Enter what the card sells for raw and graded (check recent sold listings), and what grading will cost you all-in. '+
    'Cardlab weighs each price by how likely that grade is.</p>'+
    '<div class="layers" role="group" aria-label="Grading company">'+tabs+'</div>'+
    '<div class="worth-grid">'+
      worthInput('wRaw','Raw, ungraded','')+
      worthInput('wFee','Grading cost, all-in',WORTH.fee)+
      WORTH_TIERS[co].map(function(t,i){
        return worthInput('wT'+i, t[0]+' <span class="muted">('+Math.round(probs[i]*100)+'% likely)</span>','');
      }).join('')+
      '<label class="wcur">Currency <input id="wCur" value="'+esc(WORTH.cur)+'" maxlength="4" oninput="calcWorth()"></label>'+
    '</div>'+
    '<div class="worth-out" id="worthOut" aria-live="polite"></div>'+
  '</div>';
}
function worthInput(id, label, val){
  return '<label class="wfield"><span>'+label+'</span><input id="'+id+'" type="number" inputmode="decimal" min="0" step="any" value="'+esc(val)+'" oninput="calcWorth()" placeholder="0"></label>';
}
function setWorthCompany(c){
  // keep what was typed for the shared fields
  var keep = {};
  ['wRaw','wFee','wT0','wT1','wT2'].forEach(function(id){ var e = document.getElementById(id); if(e) keep[id] = e.value; });
  WORTH.company = c; saveWorth();
  var card = document.getElementById('worthCard');
  if(card && state.result){
    card.outerHTML = worthPanel(state.result);
    Object.keys(keep).forEach(function(id){ var e = document.getElementById(id); if(e) e.value = keep[id]; });
    calcWorth();
  }
}
function saveWorth(){ try{ localStorage.setItem('cardlab.worth', JSON.stringify(WORTH)); }catch(e){} }
function money(v){
  var cur = WORTH.cur || '';
  var a = Math.abs(v), s = a >= 100 ? a.toFixed(0) : a.toFixed(2);
  return (v < 0 ? '−' : '') + cur + s;
}
function calcWorth(){
  var r = state.result, out = document.getElementById('worthOut');
  if(!r || !out) return;
  var num = function(id){ var e = document.getElementById(id); var v = e ? parseFloat(e.value) : NaN; return isFinite(v) ? v : null; };
  var cur = document.getElementById('wCur'); WORTH.cur = cur ? cur.value : WORTH.cur;
  var fee = num('wFee'); WORTH.fee = fee === null ? '' : String(fee); saveWorth();
  var raw = num('wRaw'), t = [num('wT0'), num('wT1'), num('wT2')];
  if(raw === null || fee === null || t[0] === null){
    out.innerHTML = '<p class="muted" style="margin:0;font-size:13px">Fill in at least the raw price, the cost and the top-grade price.</p>';
    return;
  }
  // a missing lower tier defaults to the raw price: you can always sell it on
  if(t[1] === null) t[1] = raw;
  if(t[2] === null) t[2] = raw;
  var probs = tierProbs(r, WORTH.company);
  var ev = probs[0]*t[0] + probs[1]*t[1] + probs[2]*t[2];
  var gain = ev - fee - raw;
  // the gem price at which grading breaks even, holding the others fixed
  var be = probs[0] > 0.01 ? (raw + fee - probs[1]*t[1] - probs[2]*t[2]) / probs[0] : null;
  var tone = gain > fee * 0.25 ? 'ok' : gain >= 0 ? 'mid' : 'bad';
  out.innerHTML =
    '<div class="wres wres-'+tone+'">'+
      '<p class="wbig">'+(gain >= 0 ? '+' : '')+money(gain)+'</p>'+
      '<p>expected gain from grading vs selling raw</p>'+
    '</div>'+
    '<div class="wdetail">'+
      '<p>Expected graded value <b>'+money(ev)+'</b> − cost '+money(fee)+' − raw '+money(raw)+'</p>'+
      (be !== null ? '<p>Breaks even if a '+WORTH_TIERS[WORTH.company][0][0]+' sells for at least <b>'+money(be)+'</b></p>' : '')+
      '<p class="muted">Based on the probabilities above, which come from photos. A lower confidence spreads them wider.</p>'+
    '</div>';
}

/* ---------- shareable report image ---------- */
function reportImageCanvas(r){
  var W = 1080, H = 1350, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  var x = cv.getContext('2d');
  var dark = currentDark();
  var C = dark ? { bg:'#0E1014', card:'#171A20', ink:'#EEF0F4', mut:'#9AA1AD', line:'#282C34' }
               : { bg:'#F2F3F5', card:'#FFFFFF', ink:'#111318', mut:'#6B7280', line:'#E4E6EB' };
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  var F = function(w, s, fam){ return w+' '+s+'px '+(fam||'Inter, -apple-system, Segoe UI, sans-serif'); };
  var D = 'Barlow Condensed, Impact, Arial Narrow, sans-serif';

  // header
  x.fillStyle = C.ink; x.font = F('700', 46, D); x.textBaseline = 'top';
  x.fillText('CARDLAB', 64, 56);
  x.fillStyle = C.mut; x.font = F('400', 24);
  x.fillText('Pre-grade estimate from photos · '+gameName(r.game), 64, 112);

  // card image
  var img = state.front && state.front.img;
  var cx0 = 64, cy0 = 176, cw = 420, ch = Math.round(420 / (63/88));
  if(img){
    var b = state.front.bounds;
    try{
      if(b) x.drawImage(img, b.left, b.top, b.right - b.left, b.bottom - b.top, cx0, cy0, cw, ch);
      else x.drawImage(img, cx0, cy0, cw, ch);
    }catch(e){}
  }

  // grades column
  var g = r.grades, gx = 540, gy = 176;
  var rows = [
    ['PSA', String(g.psa), gradeLabel('psa', g.psa), cssVar('--psa')],
    ['BGS', g.bgs.overall.toFixed(1), g.bgsBlackLabel ? 'Pristine · Black Label' : gradeLabel('bgs', g.bgs.overall), cssVar('--bgs')],
    ['CGC', g.cgc.toFixed(1), g.cgcPristine ? 'Pristine' : gradeLabel('cgc', g.cgc), cssVar('--cgc')],
    ['TAG', String(g.tag.points), g.tag.label+' '+(g.tag.grade===10?'10':g.tag.grade), cssVar('--tag')]
  ];
  rows.forEach(function(rw, i){
    var y = gy + i * 142;
    x.fillStyle = C.card; roundRect(x, gx, y, 476, 124, 18); x.fill();
    x.fillStyle = rw[3] || C.ink; roundRect(x, gx, y, 12, 124, 6); x.fill();
    x.fillStyle = C.mut; x.font = F('600', 22, 'JetBrains Mono, Consolas, monospace'); x.fillText(rw[0], gx + 36, y + 22);
    x.fillStyle = C.ink; x.font = F('700', 64, D); x.fillText(rw[1], gx + 36, y + 46);
    var lw = x.measureText(rw[1]).width;
    x.fillStyle = C.mut; x.font = F('500', 24);
    x.fillText(rw[2], gx + 36 + lw + 20, y + 72);
  });

  // centering + confidence
  var y2 = cy0 + ch + 40, c = r.centering, cb = r.centeringBack;
  x.fillStyle = C.ink; x.font = F('600', 28);
  x.fillText('Centering', 64, y2);
  x.font = F('400', 26); x.fillStyle = C.mut;
  x.fillText('Front  '+(c.reliable ? pct1(c.leftPct)+'/'+pct1(c.rightPct)+'  ·  '+pct1(c.topPct)+'/'+pct1(c.bottomPct) : 'not measurable (full art)'), 64, y2 + 44);
  if(cb) x.fillText('Back   '+(cb.reliable ? pct1(cb.leftPct)+'/'+pct1(cb.rightPct)+'  ·  '+pct1(cb.topPct)+'/'+pct1(cb.bottomPct) : 'not measurable'), 64, y2 + 84);
  x.fillStyle = C.ink; x.font = F('600', 28);
  x.fillText('Confidence '+Math.round(r.confidence*100)+'%', 540, y2);
  x.fillStyle = C.mut; x.font = F('400', 26);
  var dings = tagDings(r).length;
  x.fillText(dings+' significant defect'+(dings===1?'':'s')+' found', 540, y2 + 44);
  x.fillText(r.worth.text.length > 34 ? r.worth.text.slice(0, 33)+'…' : r.worth.text, 540, y2 + 84);

  // eight sub-grades, TAG-style
  var t = g.tag && g.tag.sub;
  if(t){
    var ty = y2 + 150;
    x.fillStyle = C.ink; x.font = F('600', 28);
    x.fillText('Sub-grades (TAG-style, out of 1000)', 64, ty);
    var cols = [['Centering','centering'],['Corners','corners'],['Edges','edges'],['Surface','surface']];
    var colW = (W - 128 - 140) / 4;
    x.font = F('500', 22); x.fillStyle = C.mut;
    cols.forEach(function(c, i){ x.fillText(c[0], 64 + 140 + i * colW, ty + 50); });
    [['Front', t.front], ['Back', t.back]].forEach(function(row, ri){
      var ry = ty + 92 + ri * 56;
      x.fillStyle = C.card; roundRect(x, 64, ry - 12, W - 128, 48, 10); x.fill();
      x.fillStyle = C.ink; x.font = F('600', 24); x.fillText(row[0], 84, ry);
      cols.forEach(function(c, i){
        var v = row[1][c[1]];
        x.fillStyle = v >= 950 ? cssVar('--good') : v >= 850 ? cssVar('--warn') : cssVar('--bad');
        x.font = F('600', 26, 'JetBrains Mono, Consolas, monospace');
        x.fillText(String(v), 64 + 140 + i * colW, ry - 2);
      });
    });
  }

  // footer
  x.fillStyle = C.line; x.fillRect(64, H - 120, W - 128, 2);
  x.fillStyle = C.mut; x.font = F('400', 22);
  x.fillText('Estimate only — not an official grade. Not affiliated with PSA, Beckett, CGC or TAG.', 64, H - 96);
  x.fillText(r.when.toLocaleDateString()+' · made with Cardlab, graded entirely on-device', 64, H - 62);
  return cv;
}

function shareReportImage(){
  var r = state.result; if(!r) return;
  var cv = reportImageCanvas(r);
  var name = 'cardlab-'+(r.game||'card')+'-'+r.when.toISOString().slice(0,10)+'.png';
  cv.toBlob(function(blob){
    if(!blob){ flash('Could not create the image'); return; }
    var file = null;
    try{ file = new File([blob], name, { type:'image/png' }); }catch(e){}
    if(file && navigator.canShare && navigator.canShare({ files:[file] })){
      navigator.share({ files:[file], title:'Cardlab estimate' }).catch(function(){});
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 800);
    flash('Report image saved');
  }, 'image/png');
}
