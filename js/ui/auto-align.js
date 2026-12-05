/* ============================================================
   AUTO-ALIGN ON UPLOAD
   Tilt is the single largest source of error, so correcting it should not
   depend on the user knowing to press a button. We align automatically and
   make adjusting or undoing it obvious.
   ============================================================ */
/* Crop the card's region out of the FULL-resolution source, refine the
   corners there and warp. Precision comes from the source pixels rather than
   the ~900px preview the detector ran on: on a 12 MP phone photo that is
   roughly twice the pixels across every border. */
function warpFromSource(srcImg, quadN, opts){
  opts = opts || {};
  var W = srcImg.naturalWidth, H = srcImg.naturalHeight;
  var d = function(a,b){ return Math.hypot(quadN[b][0]-quadN[a][0], quadN[b][1]-quadN[a][1]); };
  var cardLong = Math.max(d(0,3), d(1,2), d(0,1), d(2,3));
  if(!(cardLong > 8)) return null;
  var k = Math.min(1, (opts.maxCard || (SMALL_SCREEN ? 1500 : 2100)) / cardLong);
  var xs = quadN.map(function(p){ return p[0]; }), ys = quadN.map(function(p){ return p[1]; });
  var pad = cardLong * 0.06;
  var x0 = Math.max(0, Math.floor(Math.min.apply(null, xs) - pad));
  var y0 = Math.max(0, Math.floor(Math.min.apply(null, ys) - pad));
  var x1 = Math.min(W, Math.ceil(Math.max.apply(null, xs) + pad));
  var y1 = Math.min(H, Math.ceil(Math.max.apply(null, ys) + pad));
  var cw = Math.max(8, Math.round((x1 - x0) * k)), ch = Math.max(8, Math.round((y1 - y0) * k));
  var c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  var cx = c.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = true;
  if('imageSmoothingQuality' in cx) cx.imageSmoothingQuality = 'high';
  cx.drawImage(srcImg, x0, y0, x1 - x0, y1 - y0, 0, 0, cw, ch);
  var id = cx.getImageData(0, 0, cw, ch);
  var q = quadN.map(function(p){ return [(p[0] - x0) * k, (p[1] - y0) * k]; });
  var ref = opts.refine === false ? { quad: q, refined: 0 } : refineQuadNorm(id, q);
  // a 7% margin keeps enough surround for the corner and edge checks without
  // paying for ~50% more pixels than the card itself
  var w = warpQuad(id, ref.quad, { maxDim: opts.maxDim || PERF.warp, margin: 0.07 });
  if(!w) return null;
  return { warp: w, refined: ref.refined,
           quadN: ref.quad.map(function(p){ return [p[0] / k + x0, p[1] / k + y0]; }) };
}

/* Turn a warp result into the slot's working image. toBlob encodes off the
   main thread, unlike toDataURL. */
function commitWarp(side, res, flags, done){
  var s = state[side];
  if(!s){ if(done) done(false); return; }
  var w = res.warp;
  var cv = document.createElement('canvas');
  cv.width = w.img.width; cv.height = w.img.height;
  var od = cv.getContext('2d').createImageData(w.img.width, w.img.height);
  od.data.set(w.img.data);
  cv.getContext('2d').putImageData(od, 0, 0);
  var finish = function(url){
    var im = new Image();
    im.onload = function(){
      var st = state[side];
      if(!st){ if(done) done(false); return; }
      st.original    = st.original || { img: st.img, url: st.url };
      st.img         = im;
      st.url         = url;
      st.edited      = true;
      st.autoAligned = !!flags.auto;
      st.autoFailed  = false;
      st.bounds      = w.bounds;
      st.imageData   = w.img;
      st.quadN       = res.quadN;
      st.snapped     = res.refined || 0;
      paintSlot(side); refreshButton(); updateStepper();
      if(done) done(true);
    };
    im.onerror = function(){ if(done) done(false); };
    im.src = url;
  };
  if(cv.toBlob) cv.toBlob(function(b){ finish(b ? URL.createObjectURL(b) : cv.toDataURL('image/png')); }, 'image/png');
  else finish(cv.toDataURL('image/png'));
}

function sourceOf(s){ return s.original ? s.original.img : s.img; }

function autoAlign(side, done){
  var s = state[side];
  if(!s){ if(done) done(false); return; }
  try{
    var src = sourceOf(s);
    var id = toImageData(src, SMALL_SCREEN ? 700 : 900);
    var k  = src.naturalWidth / id.width;
    var d  = autoDetectQuad(id, { profile: profileFor(state.game, side) });
    if(!d.detected || d.plausible === false){
      // Better to admit the failure than to silently grade the wrong rectangle.
      s.autoFailed = true;
      s.suggestQuadN = d.quad ? d.quad.map(function(p){ return [p[0]*k, p[1]*k]; }) : null;
      paintSlot(side); refreshButton();
      if(done) done(false);
      return;
    }
    var quadN = d.quad.map(function(p){ return [p[0]*k, p[1]*k]; });
    var res = warpFromSource(src, quadN);
    if(!res){ s.autoFailed = true; paintSlot(side); refreshButton(); if(done) done(false); return; }
    s.detect = { flush: !!d.flush, confidence: d.confidence || 0, ms: d.info ? d.info.ms : 0 };
    commitWarp(side, res, { auto: true }, done);
  }catch(e){
    console.error('auto-align failed', e);
    if(state[side]){ state[side].autoFailed = true; paintSlot(side); refreshButton(); }
    if(done) done(false);
  }
}

function undoAlign(side){
  var s = state[side];
  if(!s || !s.original) return;
  s.img = s.original.img; s.url = s.original.url;
  s.edited = false; s.autoAligned = false;
  s.bounds = null; s.imageData = null; s.original = null; s.quadN = null;
  paintSlot(side); refreshButton(); updateStepper();
}
