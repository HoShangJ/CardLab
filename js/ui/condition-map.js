/* ============================================================
   CONDITION MAP
   Shows *where* the problems are, rather than only naming them.
   ============================================================ */
var MAP = { layers: { centering:true, corners:true, edges:true, zones:false } };

function toggleLayer(k, btn){
  MAP.layers[k] = !MAP.layers[k];
  btn.setAttribute('aria-pressed', MAP.layers[k] ? 'true':'false');
  drawConditionMap();
}

function zoneColor(score){
  return score >= 0.87 ? cssVar('--good')
       : score >= 0.68 ? cssVar('--warn')
       : cssVar('--bad');
}

function drawConditionMap(){
  var cv = document.getElementById('mapCanvas');
  var r  = state.result;
  if(!cv || !r) return;

  var img = state.front.img;
  var b = r.bounds.front, c = r.centering;
  var srcW = img.naturalWidth, srcH = img.naturalHeight;

  // the analysis ran on a scaled copy, so map its coordinates onto the source
  var analysedW = (state.front.imageData ? state.front.imageData.width
                                         : Math.min(srcW, PERF.analyse));
  var q = srcW / analysedW;

  var PAD = 44, maxW = 560;
  var k = Math.min(1, (maxW - PAD*2) / srcW);
  var dw = srcW*k, dh = srcH*k;
  var W = Math.round(dw + PAD*2), H = Math.round(dh + PAD*2);

  var dpr = window.devicePixelRatio || 1;
  cv.width = W*dpr; cv.height = H*dpr;
  cv.style.maxWidth = W+'px';
  var x = cv.getContext('2d');
  x.setTransform(dpr,0,0,dpr,0,0);

  x.fillStyle = cssVar('--sunken'); x.fillRect(0,0,W,H);
  x.drawImage(img, PAD, PAD, dw, dh);

  var L = PAD + b.left*q*k,  T = PAD + b.top*q*k;
  var R = PAD + b.right*q*k, B = PAD + b.bottom*q*k;

  // dim everything outside the card
  x.fillStyle = currentDark() ? 'rgba(10,12,15,.72)' : 'rgba(242,243,245,.74)';
  x.fillRect(0,0,W,T); x.fillRect(0,B,W,H-B);
  x.fillRect(0,T,L,B-T); x.fillRect(R,T,W-R,B-T);

  x.strokeStyle = cssVar('--ink'); x.lineWidth = 1.4;
  x.strokeRect(L,T,R-L,B-T);

  var cw = R-L, ch = B-T;

  /* ---- surface zones (D1) ---- */
  if(MAP.layers.zones && r.zones && r.zones.cells && r.zones.cells.length){
    r.zones.cells.forEach(function(cell){
      if(cell.score >= 0.9) return;               // only draw what deviates
      var zx0 = PAD + cell.x0*q*k, zy0 = PAD + cell.y0*q*k;
      var zx1 = PAD + cell.x1*q*k, zy1 = PAD + cell.y1*q*k;
      x.save();
      x.globalAlpha = clamp((0.9 - cell.score) * 1.5, 0.08, 0.55);
      x.fillStyle = zoneColor(cell.score);
      x.fillRect(zx0, zy0, zx1-zx0, zy1-zy0);
      x.restore();
    });
  }

  /* ---- edges ---- */
  if(MAP.layers.edges && r.edges.front && r.edges.front.sides){
    var st = Math.max(4, Math.min(cw,ch)*0.030);
    var sides = r.edges.front.sides;
    var rects = {
      top:    [L, T, cw, st],
      bottom: [L, B-st, cw, st],
      left:   [L, T, st, ch],
      right:  [R-st, T, st, ch]
    };
    Object.keys(rects).forEach(function(side){
      var col = zoneColor(sides[side]);
      var rc = rects[side];
      x.save(); x.globalAlpha = .22; x.fillStyle = col;
      x.fillRect(rc[0],rc[1],rc[2],rc[3]); x.restore();
      x.strokeStyle = col; x.lineWidth = 1.3;
      x.strokeRect(rc[0],rc[1],rc[2],rc[3]);
    });
  }

  /* ---- corners ---- */
  if(MAP.layers.corners && r.corners.front && r.corners.front.corners){
    var CR = Math.max(15, Math.min(cw,ch)*0.105);
    var cs = r.corners.front.corners;
    var spots = {
      'top-left':     [L, T],
      'top-right':    [R-CR, T],
      'bottom-left':  [L, B-CR],
      'bottom-right': [R-CR, B-CR]
    };
    x.font = '700 11px ' + 'JetBrains Mono, monospace';
    x.textAlign='center'; x.textBaseline='middle';
    Object.keys(spots).forEach(function(nm){
      if(!cs[nm]) return;
      var col = zoneColor(cs[nm].score), p = spots[nm];
      x.save(); x.globalAlpha=.20; x.fillStyle=col;
      x.fillRect(p[0],p[1],CR,CR); x.restore();
      x.strokeStyle=col; x.lineWidth=2;
      x.strokeRect(p[0],p[1],CR,CR);
      // only label corners that actually need attention - a clean card
      // should not be covered in numbers
      if(cs[nm].score < 0.87){
        var lx=p[0]+CR/2, ly=p[1]+CR/2;
        var t=(cs[nm].score*10).toFixed(1);
        var tw=x.measureText(t).width+9;
        x.fillStyle= currentDark()? 'rgba(23,26,32,.92)':'rgba(255,255,255,.94)';
        x.fillRect(lx-tw/2, ly-8, tw, 16);
        x.fillStyle=col; x.fillText(t, lx, ly);
      }
    });
  }

  /* ---- centering ---- */
  if(MAP.layers.centering){
    var iL = L + c.borders.left*q*k,  iR = R - c.borders.right*q*k;
    var iT = T + c.borders.top*q*k,   iB = B - c.borders.bottom*q*k;
    x.strokeStyle = cssVar('--accent'); x.lineWidth=1.6; x.setLineDash([5,4]);
    x.strokeRect(iL,iT,iR-iL,iB-iT);
    x.setLineDash([]);

    var midY=(T+B)/2, midX=(L+R)/2;
    x.strokeStyle=cssVar('--accent'); x.fillStyle=cssVar('--accent'); x.lineWidth=1;
    caliper(x,L,midY,iL,midY,true); caliper(x,iR,midY,R,midY,true);
    caliper(x,midX,T,midX,iT,false); caliper(x,midX,iB,midX,B,false);

    x.font='600 10.5px JetBrains Mono, monospace';
    x.textAlign='center'; x.textBaseline='middle';
    tag(x,(L+iL)/2, midY-13, Math.round(c.borders.left)+'px');
    tag(x,(iR+R)/2, midY-13, Math.round(c.borders.right)+'px');
    tag(x,midX,(T+iT)/2, Math.round(c.borders.top)+'px');
    tag(x,midX,(iB+B)/2, Math.round(c.borders.bottom)+'px');

    x.font='700 12px JetBrains Mono, monospace';
    x.fillStyle=cssVar('--ink');
    x.fillText(pct1(c.leftPct)+' / '+pct1(c.rightPct), W/2, 17);
    x.save(); x.translate(15,H/2); x.rotate(-Math.PI/2);
    x.fillText(pct1(c.topPct)+' / '+pct1(c.bottomPct), 0, 0); x.restore();
    x.font='400 9px JetBrains Mono, monospace'; x.fillStyle=cssVar('--muted');
    x.fillText('HORIZONTAL', W/2, 31);
    x.save(); x.translate(29,H/2); x.rotate(-Math.PI/2);
    x.fillText('VERTICAL', 0, 0); x.restore();
  }

  function caliper(ctx,x1,y1,x2,y2,horiz){
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    var t=4; ctx.beginPath();
    if(horiz){ ctx.moveTo(x1,y1-t); ctx.lineTo(x1,y1+t); ctx.moveTo(x2,y2-t); ctx.lineTo(x2,y2+t); }
    else     { ctx.moveTo(x1-t,y1); ctx.lineTo(x1+t,y1); ctx.moveTo(x2-t,y2); ctx.lineTo(x2+t,y2); }
    ctx.stroke();
  }
  function tag(ctx,cx2,cy2,text){
    var w=ctx.measureText(text).width+8;
    ctx.fillStyle= currentDark()? 'rgba(23,26,32,.92)':'rgba(255,255,255,.93)';
    ctx.fillRect(cx2-w/2, cy2-8, w, 16);
    ctx.fillStyle=cssVar('--accent'); ctx.fillText(text, cx2, cy2);
  }
}

function redrawResultCanvases(){
  if(document.getElementById('mapCanvas')) drawConditionMap();
}
