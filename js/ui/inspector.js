/* ============================================================
   SURFACE INSPECTOR  ("transparency filter")
   ============================================================ */
var INS = { side:'front', filter:'detail', opacity:1, zoom:1, panX:0, panY:0,
            base:null, layer:null, dragging:false, lx:0, ly:0 };

function openInspector(side){
  side = side || 'front';
  if(!state[side]) return;
  INS.side = side;
  INS.zoom=1; INS.panX=0; INS.panY=0; DEEP.key=null; DEEP.layer=null;
  LAST_FOCUS = document.activeElement;
  var mo = document.getElementById('inspectModal');
  mo.hidden = false;
  document.body.style.overflow='hidden';
  trapFocus(mo);
  document.querySelectorAll('[data-insside]').forEach(function(b){
    b.setAttribute('aria-pressed', b.dataset.insside===side ? 'true':'false');
  });
  bindInspector();
  rebuildInspector();
}

function setInsFilter(key){
  INS.filter = key; DEEP.key=null; DEEP.layer=null;
  document.querySelectorAll('[data-insfilter]').forEach(function(b){
    b.setAttribute('aria-pressed', b.dataset.insfilter===key ? 'true':'false');
  });
  document.getElementById('insHint').textContent = INSPECT_FILTERS[key].hint;
  rebuildInspector();
}
function setInsSide(side){
  if(!state[side]) return;
  INS.side=side; INS.zoom=1; INS.panX=0; INS.panY=0; DEEP.key=null; DEEP.layer=null;
  document.querySelectorAll('[data-insside]').forEach(function(b){
    b.setAttribute('aria-pressed', b.dataset.insside===side ? 'true':'false');
  });
  rebuildInspector();
}

var INS_TOKEN = 0;
function rebuildInspector(){
  var s = state[INS.side];
  var busy = document.getElementById('insBusy');
  var token = ++INS_TOKEN;
  busy.hidden = false;
  setTimeout(function(){
    if(token !== INS_TOKEN) return;   // superseded by a newer request
    try{
      var id = s.imageData || toImageData(s.img, PERF.inspect);
      INS.base = id;
      INS.layer = INSPECT_FILTERS[INS.filter].fn(id);
      var st = inspectStats(id, s.bounds || null);
      document.getElementById('insStats').innerHTML =
        '<span>TEXTURE <b>'+st.rough.toFixed(1)+'</b></span>'+
        '<span>DEFECT AREA <b>'+(st.hotspots*100).toFixed(2)+'%</b></span>'+
        '<span>SOURCE <b>'+(s.edited?'aligned':'original')+'</b></span>';
      drawInspector();
    }catch(err){
      console.error(err);
      document.getElementById('insHint').textContent = 'Could not process that image.';
    }finally{
      if(token === INS_TOKEN) busy.hidden = true;
    }
  }, 30);
}

function drawInspector(fromDeep){
  var cv = document.getElementById('insCanvas');
  if(!cv || !INS.base) return;   // nothing loaded yet
  var stage = document.getElementById('insStage');
  var iw = INS.base.width, ih = INS.base.height;
  var maxW = stage.clientWidth - 8;
  var maxH = Math.max(240, Math.min(window.innerHeight - 300, 560));
  var fit = Math.min(maxW/iw, maxH/ih);
  var dw = Math.round(iw*fit), dh = Math.round(ih*fit);
  var dpr = window.devicePixelRatio||1;
  cv.width = dw*dpr; cv.height = dh*dpr;
  cv.style.width=dw+'px'; cv.style.height=dh+'px';
  var x = cv.getContext('2d');
  x.setTransform(dpr,0,0,dpr,0,0);
  x.imageSmoothingEnabled = false;
  x.fillStyle='#0E1014'; x.fillRect(0,0,dw,dh);

  // offscreen buffers
  if(!INS._b1){ INS._b1 = document.createElement('canvas'); INS._b2 = document.createElement('canvas'); }
  var b1=INS._b1, b2=INS._b2;
  b1.width=iw; b1.height=ih; b2.width=iw; b2.height=ih;
  var c1=b1.getContext('2d'), c2=b2.getContext('2d');
  var d1=c1.createImageData(iw,ih); d1.data.set(INS.base.data); c1.putImageData(d1,0,0);
  var d2=c2.createImageData(iw,ih); d2.data.set(INS.layer.data); c2.putImageData(d2,0,0);

  var z = INS.zoom;
  var sw = iw/z, sh = ih/z;
  var sx = Math.max(0, Math.min(iw-sw, (iw-sw)/2 + INS.panX));
  var sy = Math.max(0, Math.min(ih-sh, (ih-sh)/2 + INS.panY));

  var deepOK = DEEP.layer && DEEP.rect &&
               Math.abs(DEEP.rect.sx-sx)<1 && Math.abs(DEEP.rect.sy-sy)<1 &&
               Math.abs(DEEP.rect.sw-sw)<1;
  if(deepOK){
    // full-resolution crop: draw it 1:1 instead of magnifying the small copy
    if(!INS._d1){ INS._d1=document.createElement('canvas'); INS._d2=document.createElement('canvas'); }
    var dW=DEEP.base.width, dH=DEEP.base.height;
    INS._d1.width=dW; INS._d1.height=dH; INS._d2.width=dW; INS._d2.height=dH;
    var e1=INS._d1.getContext('2d'), e2=INS._d2.getContext('2d');
    var i1=e1.createImageData(dW,dH); i1.data.set(DEEP.base.data); e1.putImageData(i1,0,0);
    var i2=e2.createImageData(dW,dH); i2.data.set(DEEP.layer.data); e2.putImageData(i2,0,0);
    x.imageSmoothingEnabled = true;
    x.drawImage(INS._d1, 0,0,dW,dH, 0,0,dw,dh);
    x.globalAlpha = INS.opacity;
    x.drawImage(INS._d2, 0,0,dW,dH, 0,0,dw,dh);
    x.globalAlpha = 1;
  } else {
    x.drawImage(b1, sx,sy,sw,sh, 0,0,dw,dh);
    x.globalAlpha = INS.opacity;
    x.drawImage(b2, sx,sy,sw,sh, 0,0,dw,dh);
    x.globalAlpha = 1;
  }

  var lbl = document.getElementById('insZoomLabel');
  if(lbl) lbl.textContent = Math.round(z*100)+'%' + (deepOK ? ' · full res' : '');
}

function bindInspector(){
  var cv = document.getElementById('insCanvas');
  if(cv._bound) return; cv._bound = true;
  var pts = new Map();
  var pinchStart = 0, zoomStart = 1;

  function spread(){
    var a = [...pts.values()];
    return Math.hypot(a[0].x-a[1].x, a[0].y-a[1].y);
  }
  cv.addEventListener('pointerdown', function(e){
    pts.set(e.pointerId, {x:e.clientX, y:e.clientY});
    cv.setPointerCapture(e.pointerId);
    if(pts.size===2){ pinchStart = spread(); zoomStart = INS.zoom; INS.dragging=false; }
    else { INS.dragging=true; INS.lx=e.clientX; INS.ly=e.clientY; }
  });
  cv.addEventListener('pointermove', function(e){
    if(!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, {x:e.clientX, y:e.clientY});

    if(pts.size===2 && pinchStart>0){          // pinch to zoom
      var f = spread()/pinchStart;
      INS.zoom = Math.max(1, Math.min(16, zoomStart*f));
      if(INS.zoom===1){ INS.panX=0; INS.panY=0; DEEP.key=null; DEEP.layer=null; }
      drawInspector();
      return;
    }
    if(!INS.dragging) return;                   // one finger pans
    var k = (INS.base.width/INS.zoom)/parseFloat(cv.style.width);
    INS.panX -= (e.clientX-INS.lx)*k;
    INS.panY -= (e.clientY-INS.ly)*k;
    INS.lx=e.clientX; INS.ly=e.clientY;
    drawInspector();
  });
  ['pointerup','pointercancel','pointerleave'].forEach(function(ev){
    cv.addEventListener(ev, function(e){
      pts.delete(e.pointerId);
      if(pts.size<2) pinchStart = 0;
      if(pts.size===0){ INS.dragging = false; maybeDeepZoom(); }
      else { var r=[...pts.values()][0]; INS.lx=r.x; INS.ly=r.y; INS.dragging=true; }
    });
  });
  cv.addEventListener('wheel', function(e){
    e.preventDefault();
    insZoom(e.deltaY<0 ? 1.15 : 1/1.15);
  }, {passive:false});
}

function insZoom(f){
  INS.zoom = Math.max(1, Math.min(16, INS.zoom*f));
  if(INS.zoom===1){ INS.panX=0; INS.panY=0; DEEP.key=null; DEEP.layer=null; }
  drawInspector();
  maybeDeepZoom();
}
function setInsOpacity(v){
  INS.opacity = v/100;
  document.getElementById('insOpacityLabel').textContent = v+'%';
  drawInspector();
}
function closeInspector(){
  var mo = document.getElementById('inspectModal');
  mo.hidden = true;
  document.body.style.overflow='';
  releaseFocus(mo);
}

/* esc closes whichever modal is open */
document.addEventListener('keydown', function(e){
  if(e.key!=='Escape') return;
  if(!document.getElementById('editorModal').hidden) closeEditor();
  if(!document.getElementById('inspectModal').hidden) closeInspector();
});
function relayoutModals(){
  if(!document.getElementById('editorModal').hidden){ layoutEditor(); drawEditor(); }
  if(!document.getElementById('inspectModal').hidden && INS.base) drawInspector();
}
window.addEventListener('resize', relayoutModals);
window.addEventListener('orientationchange', function(){ setTimeout(relayoutModals, 250); });
if(window.visualViewport) window.visualViewport.addEventListener('resize', relayoutModals);
