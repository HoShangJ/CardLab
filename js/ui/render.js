/* ============================================================
   RENDERING
   ============================================================ */
function esc(s){ return String(s).replace(/[&<>"']/g, function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function pct1(n){ return n.toFixed(1); }

function toneFor(score){ return score>=0.87?'ok':score>=0.68?'mid':'bad'; }

function renderResults(r){
  var g = r.grades;
  var cal = (typeof applyCalibration === 'function') ? applyCalibration(g) : null;
  var el = document.getElementById('results');
  var conf = Math.round(r.confidence*100);
  var c = r.centering;

  var html = '';

  /* reliability banner - shown before any numbers when the read is compromised */
  if(r.flags && (r.flags.noMargin || r.flags.borderless || r.flags.lowRes)){
    var reasons = [];
    if(r.flags.noMargin)   reasons.push('the card fills the whole frame, so its cut edges could not be found');
    if(r.flags.borderless) reasons.push('no measurable border band was located (full-art or borderless design)');
    if(r.flags.lowRes)     reasons.push('the images are low resolution for grading purposes');
    html +=
    '<div class="card pad" style="margin-bottom:16px;border-color:#EAD3A4;background:var(--warn-bg)">'+
      '<p class="eyebrow" style="color:var(--warn)">Low-reliability read</p>'+
      '<h3 style="margin-bottom:6px;color:#4A3105">Treat the numbers below as rough at best</h3>'+
      '<p style="margin:0;font-size:13.5px;color:#6B4708">These grades were produced, but '+
      reasons.join(', and ')+'. Re-shoot following the '+
      '<a href="#" onclick="go(\'guide\');return false" style="color:#6B4708">photography guide</a> '+
      'for a read worth acting on.</p>'+
    '</div>';
  }

  /* auto-align failed outright - this is the most important thing to say */
  if((state.front&&state.front.autoFailed&&!state.front.edited) ||
     (state.back&&state.back.autoFailed&&!state.back.edited)){
    html +=
    '<div class="card pad" style="margin-bottom:16px;border-color:var(--bad-line);background:var(--bad-bg)">'+
      '<p class="eyebrow" style="color:var(--bad)">Card edges not found</p>'+
      '<h3 style="margin-bottom:6px">Place the corners yourself before trusting this</h3>'+
      '<p style="margin:0 0 10px;font-size:13.5px">Cardlab could not locate the card automatically &mdash; usually a dark card on a dark surface, uneven lighting, or the card sitting small in the frame. '+
      'Rather than grade the wrong rectangle it has left the image as shot, so the numbers below are unreliable.</p>'+
      '<button class="btn" onclick="openEditor(\''+((state.front&&state.front.autoFailed&&!state.front.edited)?'front':'back')+'\')">Place corners</button>'+
    '</div>';
  }

  /* prompt to align when the user has not used the crop tool */
  if(!(r.flags && r.flags.userCropped) && !(state.front&&state.front.autoFailed)){
    html +=
    '<div class="card pad" style="margin-bottom:16px;border-color:#C6D3FF;background:var(--accent-soft)">'+
      '<p class="eyebrow" style="color:var(--accent)">Improve this read</p>'+
      '<p style="margin:0;font-size:13.5px">Use <b>Crop &amp; align</b> on both images to square the card up. '+
      'Correcting perspective is the single biggest accuracy gain available: on a test card a 20\u00b0 tilt that reads 54/46 straight off the photo '+
      'comes back to 49/51 once aligned.</p>'+
    '</div>';
  }

  /* the back says this is a different game from the one picked */
  html += mismatchBanner(r);

  /* verdict */
  html +=
  '<div class="card pad" style="margin-bottom:16px">'+
    '<div class="verdict">'+
      '<div style="flex:1;min-width:240px">'+
        '<p class="eyebrow">Verdict</p>'+
        '<h2 style="margin-bottom:6px">'+esc(r.worth.text)+'</h2>'+
        '<p class="muted" style="margin:0;max-width:52ch;font-size:13.5px">'+verdictCopy(r)+'</p>'+
        '<div class="confmeter">'+
          '<span>Confidence '+conf+'%</span>'+
          '<span class="track2"><i style="width:'+conf+'%;background:'+
            (conf>=70?'var(--good)':conf>=45?'var(--warn)':'var(--bad)')+'"></i></span>'+
        '</div>'+
        '<p class="mono" style="margin:8px 0 0;font-size:10.5px;color:var(--muted)">'+
          esc(gameName(r.game))+'  ·  '+r.when.toLocaleString()+
        '</p>'+
      '</div>'+
      '<span class="stamp '+r.worth.verdict+'">'+
        (r.worth.verdict==='strong'?'Submit':r.worth.verdict==='borderline'?'Maybe':'Keep raw')+
      '</span>'+
    '</div>'+
  '</div>';

  /* grade slabs */
  if(cal){
    html +=
    '<div class="card pad" style="margin-bottom:16px;border-color:var(--good-line);background:var(--good-bg)">'+
      '<p class="eyebrow" style="color:var(--good)">Calibrated to your results</p>'+
      '<p style="margin:0;font-size:13.5px">Adjusted from your recorded outcomes: '+
        '<b>PSA '+cal.psa+'</b> · <b>BGS '+cal.bgs.toFixed(1)+'</b> · '+
        '<b>CGC '+cal.cgc.toFixed(1)+'</b> · <b>TAG '+cal.tag+'</b>. '+
        'Raw estimates are shown below.</p>'+
    '</div>';
  }

  html += '<div class="slabs">'+
    slab('PSA','var(--psa)', g.psa.toFixed(0), '/10', gradeLabel('psa',g.psa), 'Whole-number scale', r.ranges&&r.ranges.psa, 0)+
    slabBGS(g, r.ranges&&r.ranges.bgs)+
    slab('CGC','var(--cgc)', g.cgc.toFixed(1), '/10', g.cgcPristine ? 'Pristine' : gradeLabel('cgc',g.cgc), 'Half-point scale', r.ranges&&r.ranges.cgc, 1)+
    slab('TAG','var(--tag)', String(g.tag.points), '/1000', g.tag.label+' '+(g.tag.grade===10?'10':String(g.tag.grade)), '1000-point scale · no 9.5', r.ranges&&r.ranges.tag, 0)+
  '</div>';

  /* condition map - shows WHERE the problems are */
  html +=
  '<div class="card pad" style="margin-bottom:16px">'+
    '<p class="eyebrow">Condition map · front</p>'+
    ((r.flags&&(r.flags.noMargin||r.flags.borderless))?'<p class="muted" style="font-size:12.5px;margin:-4px 0 12px">Border band could not be isolated reliably on this image — centering figures are indicative only.</p>':'')+
    '<div class="layers" role="group" aria-label="Map layers">'+
      '<button aria-pressed="true" onclick="toggleLayer(\'centering\',this)">Centering</button>'+
      '<button aria-pressed="true" onclick="toggleLayer(\'corners\',this)">Corners</button>'+
      '<button aria-pressed="true" onclick="toggleLayer(\'edges\',this)">Edges</button>'+'<button aria-pressed="false" onclick="toggleLayer(\'zones\',this)">Surface zones</button>'+
    '</div>'+
    '<div class="map-wrap">'+
      '<div>'+
        '<canvas id="mapCanvas" role="img" aria-label="Card diagram with measured border widths and per-corner and per-edge condition scores"></canvas>'+
        '<div class="maplegend">'+
          '<span><i style="background:var(--good)"></i>Strong</span>'+
          '<span><i style="background:var(--warn)"></i>Some wear</span>'+
          '<span><i style="background:var(--bad)"></i>Weak</span>'+
          '<span><i style="background:var(--accent)"></i>Border measurement</span>'+
        '</div>'+
      '</div>'+
      '<div>'+ zoneTables(r) +'</div>'+
    '</div>'+
    (r.centering.verticalDesign ?
      '<p class="muted" style="font-size:12.5px;margin:14px 0 0;padding-top:12px;border-top:1px solid var(--line)">'+
      '<b style="color:var(--ink);font-weight:500">Vertical centering:</b> '+pct1(r.centering.topPct)+'/'+pct1(r.centering.bottomPct)+
      ' measured, but Riftbound fronts carry the collector line below the printed frame, so the bottom gap is wider by design. '+
      'Only left/right centering ('+pct1(r.centering.leftPct)+'/'+pct1(r.centering.rightPct)+') is used for the grades.</p>' : '')+
    (r.centeringBack && r.centeringBack.reliable ?
      '<p class="muted" style="font-size:12.5px;margin:14px 0 0;padding-top:12px;border-top:1px solid var(--line)">'+
      '<b style="color:var(--ink);font-weight:500">Back centering:</b> '+
      pct1(r.centeringBack.leftPct)+'/'+pct1(r.centeringBack.rightPct)+' horizontal, '+
      pct1(r.centeringBack.topPct)+'/'+pct1(r.centeringBack.bottomPct)+' vertical. '+
      'Backs are judged more leniently than fronts by every company.</p>' : '')+
  '</div>';

  /* attributes */
  html +=
  '<div class="card pad" style="margin-bottom:16px">'+
    '<p class="eyebrow">Attribute breakdown</p>'+
    '<div class="metrics">'+
      metric('Centering', c.score, centeringDetail(c))+
      metric('Corners', r.corners.score, 'Weakest: '+r.corners.worst.replace('-',' ')+' · '+r.corners.condition)+
      metric('Edges', r.edges.score, 'Weakest: '+r.edges.worst+' edge · '+r.edges.condition)+
      metric('Surface', r.surface.score, r.surface.condition+(r.flags&&r.flags.foil?' · foil detected, likely pessimistic':'')+(r.surface.glare>0.04?' · glare present':''))+
      (r.dimensions? metric('Dimensions', r.dimensions.score,
          r.dimensions.verdict+' · '+r.dimensions.deviationPct.toFixed(1)+'% off 63×88mm'
          +(r.dimensions.suspectTrim?' · possible trim':'')) : '')+
    '</div>'+
    (r.printLines && r.printLines.lines.length
      ? '<p class="muted" style="font-size:12.5px;margin:14px 0 0;padding-top:12px;border-top:1px solid var(--line)">'+
        '<b style="color:var(--ink);font-weight:500">Print lines:</b> '+r.printLines.lines.length+
        ' straight line'+(r.printLines.lines.length===1?'':'s')+' detected in the artwork, consistent with press or roller marks.</p>'
      : '')+
  '</div>';

  /* TAG's own report format: eight sub-grades and the defects that matter */
  html += tagPanel(r);

  /* D1 - what actually drove the grade */
  if(r.defects && r.defects.length){
    html +=
    '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">Identified defects ('+r.defects.length+')</p>'+
      '<div class="tablewrap"><table class="deftable">'+
        '<tr><th>Severity</th><th>Type</th><th>Location</th><th>Detail</th><th style="text-align:right">Score</th></tr>'+
        r.defects.slice(0,14).map(function(d){
          return '<tr><td><span class="sev sev-'+d.severity+'">'+d.severity+'</span></td>'+
                 '<td><b>'+esc(d.type)+'</b></td>'+
                 '<td>'+(d.side&&d.side!=='front'?'<span class="muted">'+esc(d.side)+' \u00b7 </span>':'')+esc(d.where)+'</td>'+
                 '<td class="muted">'+esc(d.detail)+'</td>'+
                 '<td class="v">'+(d.score*10).toFixed(1)+'</td></tr>';
        }).join('')+
      '</table></div>'+
      (r.defects.length>14?'<p class="muted" style="font-size:12px;margin:8px 0 0">Showing the 14 most significant of '+r.defects.length+'.</p>':'')+
    '</div>';
  } else {
    html +=
    '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">Identified defects</p>'+
      '<p style="margin:0;font-size:13.5px">No individual defects rose above the reporting threshold. On a photograph that means none were <em>visible</em> &mdash; it is not proof the card is flawless.</p>'+
    '</div>';
  }

  /* B3 - grade probability distribution */
  if(r.probabilities){
    html +=
    '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">Grade probability</p>'+
      '<p class="muted" style="font-size:13px;margin:-2px 0 14px;max-width:62ch">How the estimate spreads once measurement uncertainty is taken into account. Wider bars mean the photo could not pin the grade down precisely.</p>'+
      '<div class="probgrid">'+
        probBlock('PSA', r.probabilities.psa, 0)+
        probBlock('BGS', r.probabilities.bgs, 1)+
        probBlock('CGC', r.probabilities.cgc, 1)+
        probBlock('TAG', r.probabilities.tag, 1)+
      '</div>'+
    '</div>';
    /* what those probabilities are worth in money */
    html += worthPanel(r);
  }

  /* D3 - why this grade */
  if(r.grades.reasons){
    html +=
    '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">Why these grades</p>'+
      '<div class="whygrid">'+
        ['psa','bgs','cgc','tag'].map(function(co){
          var rs = r.grades.reasons[co]||[];
          return '<div class="why"><h4>'+co.toUpperCase()+'</h4>'+
            rs.map(function(x){
              return '<p><b>'+esc(x.source)+'</b><span>'+esc(x.detail)+'</span></p>';
            }).join('')+'</div>';
        }).join('')+
      '</div>'+
    '</div>';
  }

  /* what matters for this particular game */
  html += gameNotesPanel(r);

  /* photo notes */
  if(r.notes.length){
    html += '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">Photo quality notes</p><ul class="notes">'+
      r.notes.map(function(n){
        return '<li class="'+n.level+'"><span class="ic">'+(n.level==='warn'?'Fix':'Note')+'</span>'+
               '<span><b style="font-weight:500">'+n.side+'</b> — '+esc(n.text)+'</span></li>';
      }).join('')+'</ul></div>';
  }

  /* what to actually do next */
  if(r.nextSteps && r.nextSteps.length){
    html +=
    '<div class="card pad" style="margin-bottom:16px">'+
      '<p class="eyebrow">What to do next</p>'+
      '<ol class="nextlist">'+
        r.nextSteps.map(function(n){
          return '<li class="ns-'+n.tone+'"><span class="ns-ic"></span>'+
                 '<div><h4>'+esc(n.title)+'</h4><p>'+esc(n.text)+'</p></div></li>';
        }).join('')+
      '</ol>'+
    '</div>';
  }

  /* actions + disclaimer */
  html +=
  '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">'+
    '<button class="btn ghost" onclick="openInspector(\'front\')">Inspect surface</button>'+
    '<button class="btn ghost" onclick="shareReportImage()">Save report image</button>'+
    '<button class="btn ghost" onclick="window.print()">Print / save PDF</button>'+
    '<button class="btn ghost" onclick="copyReport()">Copy report text</button>'+
    '<button class="btn ghost" onclick="resetAll()">Grade another card</button>'+
  '</div>'+
  '<div class="disclaimer"><b>Estimate only.</b> Cardlab is not affiliated with PSA, Beckett, CGC or TAG and does not replicate their grading systems. '+
  'A photograph cannot reveal print lines, gloss loss, bends or alterations. Use this to decide what is worth submitting — not as a substitute for grading.</div>'+
  '<p class="privacy">Graded on this device'+(r.ms?' in '+(r.ms/1000).toFixed(1)+' s':'')+'. Your photos are never uploaded anywhere.</p>';

  el.innerHTML = html;
  el.hidden = false;
  calcWorth();
  drawConditionMap();
  updateStepper();
  el.scrollIntoView({behavior:'smooth', block:'start'});
}

function rangeLine(rg, dp){
  if(!rg) return '<p class="rng">high confidence</p>';
  var f = function(v){ return dp===0 ? String(Math.round(v)) : v.toFixed(dp); };
  return '<p class="rng">likely '+f(rg.lo)+'&ndash;'+f(rg.hi)+'</p>';
}
function slab(code,color,val,suffix,name,foot,rg,dp){
  return '<div class="slab"><div class="cap" style="background:'+color+'"></div>'+
    '<div class="body"><p class="co">'+code+'</p>'+
    '<p class="g">'+val+'<small>'+suffix+'</small></p>'+
    '<p class="nm">'+esc(name)+'</p>'+ rangeLine(rg, dp) +'</div>'+
    '<div class="foot">'+foot+'</div></div>';
}
function slabBGS(g, rg){
  var s=g.bgs;
  return '<div class="slab"><div class="cap" style="background:var(--bgs)"></div>'+
    '<div class="body"><p class="co">BGS</p>'+
    '<p class="g">'+s.overall.toFixed(1)+'<small>/10</small></p>'+
    '<p class="nm">'+esc(g.bgsBlackLabel ? 'Pristine · Black Label' : gradeLabel('bgs',s.overall))+'</p>'+ rangeLine(rg,1) +'</div>'+
    '<div class="subs">'+
      '<div><span>CENTERING</span><b>'+s.centering.toFixed(1)+'</b></div>'+
      '<div><span>CORNERS</span><b>'+s.corners.toFixed(1)+'</b></div>'+
      '<div><span>EDGES</span><b>'+s.edges.toFixed(1)+'</b></div>'+
      '<div><span>SURFACE</span><b>'+s.surface.toFixed(1)+'</b></div>'+
    '</div></div>';
}

function axis(title,a,b,pxA,pxB){
  var off = Math.abs(a-50);
  var tone = off<=5?'ok':off<=15?'mid':'bad';
  return '<div class="axis">'+
    '<div class="hd"><b>'+title+'</b><span class="pill '+tone+'">'+pct1(a)+' / '+pct1(b)+'</span></div>'+
    '<div class="track">'+
      '<div class="fill" style="width:'+a.toFixed(2)+'%"></div>'+
      '<div class="mid"></div>'+
      '<div class="ptr" style="left:'+a.toFixed(2)+'%"></div>'+
      '<span class="lb l">'+Math.round(pxA)+'px</span>'+
      '<span class="lb r">'+Math.round(pxB)+'px</span>'+
    '</div></div>';
}

function centeringVerdict(c){
  var off = c.worstOffset;
  var rows = [
    ['PSA', centeringGradeCap(off,'psa').toFixed(0)],
    ['BGS', centeringGradeCap(off,'bgs').toFixed(1)],
    ['CGC', centeringGradeCap(off,'cgc').toFixed(1)]
  ];
  return '<div class="tolerance"><table>'+
    '<tr><th>Centering alone allows up to</th><th style="text-align:right">Max grade</th></tr>'+
    rows.map(function(r){ return '<tr><td>'+r[0]+'</td><td class="v">'+r[1]+'</td></tr>'; }).join('')+
    '</table>'+
    (!c.reliable ? '<p class="muted" style="font-size:12px;margin:8px 0 0">Border band was thin or hard to isolate — centering confidence is reduced. Common on borderless or full-art cards.</p>' : '')+
    '</div>';
}

function centeringDetail(c){
  var off = c.worstOffset, r = pct1(50+off)+'/'+pct1(50-off);
  var axis = c.verticalDesign ? ' left/right' : '';
  if(!c.reliable) return 'Border could not be measured reliably';
  if(off<=2.5) return 'Essentially perfect at '+r+axis;
  if(off<=5)   return r+axis+' \u2014 inside the 55/45 a 10 allows';
  if(off<=10)  return r+axis+' \u2014 past 55/45, so no PSA, CGC or TAG 10';
  if(off<=15)  return r+axis+' \u2014 a noticeable shift';
  return 'Severe shift at '+r+axis;
}

function probBlock(label, dist, dp){
  if(!dist || !dist.length) return '';
  var top = dist.slice(0,5);
  var max = top[0].p;
  return '<div class="probcol"><h4>'+label+'</h4>'+
    top.map(function(d){
      var pct = Math.round(d.p*100);
      var w = Math.max(4, (d.p/max)*100);
      return '<div class="probrow"><span class="pg">'+(dp?d.grade.toFixed(1):d.grade)+'</span>'+
             '<span class="pb"><i style="width:'+w.toFixed(1)+'%"></i></span>'+
             '<span class="pp">'+pct+'%</span></div>';
    }).join('')+'</div>';
}

function metric(name, score, detail){
  var v = score*10;
  var tone = toneFor(score);
  var color = tone==='ok'?'var(--good)':tone==='mid'?'var(--warn)':'var(--bad)';
  return '<div class="metric">'+
    '<div class="hd"><b>'+name+'</b><span>'+v.toFixed(1)+'/10</span></div>'+
    '<div class="meter"><i style="width:'+Math.max(2,v*10).toFixed(1)+'%;background:'+color+'"></i></div>'+
    '<small>'+esc(detail)+'</small></div>';
}

function verdictCopy(r){
  if(r.worth.verdict==='strong')
    return 'Measured condition is strong across the board. At these grades a slab typically returns more than the submission cost for a card with real market value.';
  if(r.worth.verdict==='borderline')
    return 'Condition sits in the range where grading only pays off if the card itself is valuable. Check recent sold prices for graded vs raw copies before submitting.';
  return 'One or more attributes fall short of the range where grading usually adds value. A well-photographed raw listing is often the better route.';
}
function gameName(g){
  if(GAME_PROFILES[g]) return GAME_PROFILES[g].label;
  // older saved results
  return {pokemon:'Pokémon',gundam:'Gundam TCG',other:'Other TCG'}[g]||'TCG';
}

/* ---------- per-zone readouts beside the map ---------- */
function zoneTables(r){
  function rows(obj, label){
    return Object.keys(obj).map(function(k){
      var v = typeof obj[k]==='number' ? obj[k] : obj[k].score;
      var col = v>=0.87?'var(--good)':v>=0.68?'var(--warn)':'var(--bad)';
      return '<tr><td><span class="zdot" style="background:'+col+'"></span>'+
             esc(k.replace('-',' '))+'</td><td class="v">'+(v*10).toFixed(1)+'</td></tr>';
    }).join('');
  }
  var out = '';
  if(r.corners.front && r.corners.front.corners){
    out += '<table class="zonetable" style="margin-bottom:16px">'+
      '<tr><th>Corner</th><th style="text-align:right">Score</th></tr>'+
      rows(r.corners.front.corners)+'</table>';
  }
  if(r.edges.front && r.edges.front.sides){
    out += '<table class="zonetable" style="margin-bottom:16px">'+
      '<tr><th>Edge</th><th style="text-align:right">Score</th></tr>'+
      rows(r.edges.front.sides)+'</table>';
  }
  var off = r.centering.worstOffset;
  out += '<table class="zonetable">'+
    '<tr><th>Centering allows</th><th style="text-align:right">Max</th></tr>'+
    '<tr><td>PSA</td><td class="v">'+centeringGradeCap(off,'psa').toFixed(0)+'</td></tr>'+
    '<tr><td>BGS</td><td class="v">'+centeringGradeCap(off,'bgs').toFixed(1)+'</td></tr>'+
    '<tr><td>CGC</td><td class="v">'+centeringGradeCap(off,'cgc').toFixed(1)+'</td></tr>'+
    '<tr><td>TAG</td><td class="v">'+(function(cap){ return cap>=990?'10 P':cap>=950?'10':String(tagGradeFromPoints(cap)); })(tagCentCap(TAG_FRONT, off))+'</td></tr>'+
    '</table>'+
    (!r.centering.reliable ? '<p class="muted" style="font-size:11.5px;margin:6px 0 0">Not applied: the border could not be measured reliably.</p>' :
     r.centering.verticalDesign ? '<p class="muted" style="font-size:11.5px;margin:6px 0 0">Left/right only: this design is not symmetric top to bottom.</p>' : '');
  return out;
}

/* ---------- signature: centering overlay ---------- */
function drawOverlay(r){
  var cv = document.getElementById('overlay');
  if(!cv) return;
  var img = state.front.img;
  var b = r.bounds.front, c = r.centering;

  var srcW = img.naturalWidth, srcH = img.naturalHeight;
  var scale = Math.min(1, 900/Math.max(srcW,srcH));
  var aw = Math.round(srcW*scale), ah = Math.round(srcH*scale);

  var PAD = 46;
  var maxW = 520;
  var k = Math.min(1, (maxW-PAD*2)/aw);
  var W = Math.round(aw*k)+PAD*2, H = Math.round(ah*k)+PAD*2;

  var dpr = window.devicePixelRatio||1;
  cv.width = W*dpr; cv.height = H*dpr;
  cv.style.width='100%'; cv.style.maxWidth=W+'px';
  var x = cv.getContext('2d');
  x.scale(dpr,dpr);

  x.fillStyle='#F4F5F7'; x.fillRect(0,0,W,H);
  x.drawImage(img, PAD, PAD, aw*k, ah*k);

  var L = PAD + b.left*k,   T = PAD + b.top*k;
  var R = PAD + b.right*k,  B = PAD + b.bottom*k;
  var iL = L + c.borders.left*k,  iR = R - c.borders.right*k;
  var iT = T + c.borders.top*k,   iB = B - c.borders.bottom*k;

  /* dim outside the card */
  x.fillStyle='rgba(244,245,247,.72)';
  x.fillRect(0,0,W,T); x.fillRect(0,B,W,H-B);
  x.fillRect(0,T,L,B-T); x.fillRect(R,T,W-R,B-T);

  /* card outline */
  x.strokeStyle='#14161A'; x.lineWidth=1.5;
  x.strokeRect(L,T,R-L,B-T);

  /* inner frame */
  x.strokeStyle='#2D5BFF'; x.lineWidth=1.5; x.setLineDash([5,4]);
  x.strokeRect(iL,iT,iR-iL,iB-iT);
  x.setLineDash([]);

  /* measurement bars */
  var midY=(T+B)/2, midX=(L+R)/2;
  x.strokeStyle='#2D5BFF'; x.fillStyle='#2D5BFF'; x.lineWidth=1;
  bar(x,L,midY,iL,midY,true);
  bar(x,iR,midY,R,midY,true);
  bar(x,midX,T,midX,iT,false);
  bar(x,midX,iB,midX,B,false);

  /* labels */
  x.font='600 11px JetBrains Mono, monospace';
  x.textAlign='center'; x.textBaseline='middle';
  label(x, (L+iL)/2, midY-13, Math.round(c.borders.left)+'px');
  label(x, (iR+R)/2, midY-13, Math.round(c.borders.right)+'px');
  label(x, midX, (T+iT)/2-1, Math.round(c.borders.top)+'px');
  label(x, midX, (iB+B)/2-1, Math.round(c.borders.bottom)+'px');

  /* ratio callouts in the padding */
  x.font='700 12px JetBrains Mono, monospace';
  x.fillStyle='#14161A';
  x.fillText(pct1(c.leftPct)+' / '+pct1(c.rightPct), W/2, 18);
  x.save();
  x.translate(16, H/2); x.rotate(-Math.PI/2);
  x.fillText(pct1(c.topPct)+' / '+pct1(c.bottomPct), 0, 0);
  x.restore();

  x.font='400 9.5px JetBrains Mono, monospace';
  x.fillStyle='#6A7180';
  x.fillText('HORIZONTAL', W/2, 33);
  x.save(); x.translate(31, H/2); x.rotate(-Math.PI/2);
  x.fillText('VERTICAL', 0, 0); x.restore();

  function bar(ctx,x1,y1,x2,y2,horiz){
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    var t=4;
    ctx.beginPath();
    if(horiz){ ctx.moveTo(x1,y1-t); ctx.lineTo(x1,y1+t); ctx.moveTo(x2,y2-t); ctx.lineTo(x2,y2+t); }
    else     { ctx.moveTo(x1-t,y1); ctx.lineTo(x1+t,y1); ctx.moveTo(x2-t,y2); ctx.lineTo(x2+t,y2); }
    ctx.stroke();
  }
  function label(ctx,cx,cy,text){
    var w = ctx.measureText(text).width + 8;
    ctx.fillStyle='#FFFFFF'; ctx.globalAlpha=.92;
    ctx.fillRect(cx-w/2, cy-8, w, 16);
    ctx.globalAlpha=1; ctx.fillStyle='#2D5BFF';
    ctx.fillText(text, cx, cy);
  }
}

/* ---------- history ---------- */
function updateHistCount(){
  var n = state.history.length;
  document.getElementById('histCount').textContent = n? '('+n+')' : '';
}
function renderHistory(){
  var el = document.getElementById('histBody');
  var tools = '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;align-items:center">'+
    '<button class="btn ghost" onclick="exportCSV()">Export CSV</button>'+
    '<button class="btn ghost" onclick="exportJSON()">Export JSON</button>'+
    '<span style="flex:1"></span>'+
    '<span class="linkbtn" role="button" tabindex="0" onclick="clearHistory()">Clear all</span>'+
    '</div>';
  if(!state.history.length){
    el.innerHTML = '<div class="empty"><p>No cards saved yet.</p>'+
      '<button class="btn ghost" onclick="go(\'grade\')">Grade a card</button></div>';
    return;
  }
  el.innerHTML = tools + historyList();
  return;
}
function historyList(){
  return '<div class="hist">'+ state.history.map(function(h){
    var w = h.when instanceof Date ? h.when : new Date(h.when);
    var a = h.actual;
    return '<div class="hrow">'+
      (h.thumb?'<img src="'+h.thumb+'" alt="">':'<div style="width:46px;height:64px;background:var(--sunken);border-radius:4px;flex:none"></div>')+
      '<div class="info"><b>'+esc(h.name)+'</b>'+
      '<span>PSA '+h.grades.psa+' · BGS '+h.grades.bgs.overall.toFixed(1)+' · CGC '+h.grades.cgc.toFixed(1)+' · TAG '+h.grades.tag.points+'</span><br>'+
      '<span style="color:var(--muted)">'+gameName(h.game)+' · '+w.toLocaleDateString()+' '+w.toLocaleTimeString()+'</span>'+
      (a?'<br><span class="badge-edit" style="margin-top:4px">actual PSA '+(a.psa!=null?a.psa:'—')+'</span>':'')+
      '</div>'+
    '</div>';
  }).join('') +'</div>';
}

/* ---------- export ---------- */
function copyReport(){
  var r = state.result; if(!r) return;
  var g = r.grades, c = r.centering;
  var t = [
    'CARDLAB PRE-GRADE ESTIMATE',
    r.when.toLocaleString()+'  ·  '+gameName(r.game),
    '',
    'PSA  '+g.psa+'/10  ('+gradeLabel('psa',g.psa)+')',
    'BGS  '+g.bgs.overall.toFixed(1)+'/10  ('+gradeLabel('bgs',g.bgs.overall)+')',
    '     centering '+g.bgs.centering.toFixed(1)+' · corners '+g.bgs.corners.toFixed(1)+
    ' · edges '+g.bgs.edges.toFixed(1)+' · surface '+g.bgs.surface.toFixed(1),
    'CGC  '+g.cgc.toFixed(1)+'/10  ('+(g.cgcPristine?'Pristine':gradeLabel('cgc',g.cgc))+')',
    'TAG  '+g.tag.points+'/1000  ('+g.tag.label+' '+(g.tag.grade===10?'10':g.tag.grade)+')',
    '     front: centering '+g.tag.sub.front.centering+' · corners '+g.tag.sub.front.corners+' · edges '+g.tag.sub.front.edges+' · surface '+g.tag.sub.front.surface,
    '     back:  centering '+g.tag.sub.back.centering+' · corners '+g.tag.sub.back.corners+' · edges '+g.tag.sub.back.edges+' · surface '+g.tag.sub.back.surface,
    '',
    'CENTERING (front)',
    '  Horizontal  '+pct1(c.leftPct)+' / '+pct1(c.rightPct)+'   ('+Math.round(c.borders.left)+'px / '+Math.round(c.borders.right)+'px)',
    '  Vertical    '+pct1(c.topPct)+' / '+pct1(c.bottomPct)+'   ('+Math.round(c.borders.top)+'px / '+Math.round(c.borders.bottom)+'px)',
    (r.centeringBack ? 'CENTERING (back)\n  Horizontal  '+pct1(r.centeringBack.leftPct)+' / '+pct1(r.centeringBack.rightPct)+
      '\n  Vertical    '+pct1(r.centeringBack.topPct)+' / '+pct1(r.centeringBack.bottomPct) : ''),
    '',
    'ATTRIBUTES (0-10)',
    '  Centering '+(c.score*10).toFixed(1),
    '  Corners   '+(r.corners.score*10).toFixed(1)+'  ('+r.corners.condition+')',
    '  Edges     '+(r.edges.score*10).toFixed(1)+'  ('+r.edges.condition+')',
    '  Surface   '+(r.surface.score*10).toFixed(1)+'  ('+r.surface.condition+')',
    '',
    'VERDICT   '+r.worth.text,
    'CONFIDENCE '+Math.round(r.confidence*100)+'%',
    '',
    'Estimate only. Not affiliated with PSA, Beckett, CGC or TAG.'
  ].join('\n');

  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(t).then(function(){ flash('Report copied'); },
                                          function(){ fallbackCopy(t); });
  } else fallbackCopy(t);
}
function fallbackCopy(t){
  var ta=document.createElement('textarea');
  ta.value=t; ta.style.position='fixed'; ta.style.opacity='0';
  document.body.appendChild(ta); ta.select();
  try{ document.execCommand('copy'); flash('Report copied'); }
  catch(e){ alert('Copy failed — select the report text manually.'); }
  document.body.removeChild(ta);
}
function flash(msg){
  var d=document.createElement('div');
  d.textContent=msg;
  d.style.cssText='position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#14161A;color:#F4F5F7;padding:9px 18px;border-radius:999px;font-size:13px;z-index:99';
  document.body.appendChild(d);
  setTimeout(function(){ d.remove(); }, 1800);
}

function resetAll(){
  state.front=null; state.back=null; state.result=null;
  paintSlot('front'); paintSlot('back');
  document.getElementById('frontInput').value='';
  document.getElementById('backInput').value='';
  document.getElementById('results').hidden=true;
  refreshButton(); updateStepper();
  window.scrollTo({top:0,behavior:'smooth'});
}

/* ---------- boot ---------- */
setupSlot('front'); setupSlot('back');
paintSlot('front'); paintSlot('back');
/* Boot runs from the very end of the bundle so that every module's
   top-level state (storage availability, calibration) is initialised first.
   Calling it here would run before those vars are assigned. */
function bootCardlab(){
  loadCalibration();
  state.history = loadHistory();
  setGame(state.game);
  refreshButton(); updateHistCount(); updateStepper();
}
