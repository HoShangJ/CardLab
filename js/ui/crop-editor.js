/* ============================================================
   CROP & ALIGN EDITOR
   ============================================================ */
var ED = { side:null, img:null, quad:null, scale:1, ox:0, oy:0,
           drag:-1, cv:null, ctx:null, pointer:null };

var LAST_FOCUS = null;
function trapFocus(modal){
  var f = modal.querySelectorAll('button, [href], input, select, textarea, canvas[tabindex], [tabindex]:not([tabindex="-1"])');
  if(!f.length) return;
  var first=f[0], last=f[f.length-1];
  modal._trap = function(e){
    if(e.key!=='Tab') return;
    if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
  };
  modal.addEventListener('keydown', modal._trap);
  setTimeout(function(){ first.focus(); }, 60);
}
function releaseFocus(modal){
  if(modal._trap){ modal.removeEventListener('keydown', modal._trap); modal._trap=null; }
  if(LAST_FOCUS && LAST_FOCUS.focus){ LAST_FOCUS.focus(); LAST_FOCUS=null; }
}

function openEditor(side){
  var s = state[side];
  if(!s) return;
  LAST_FOCUS = document.activeElement;
  ED.side = side;
  // always edit on the untouched source photo, starting from the corners
  // auto-align (or the last manual edit) chose
  ED.img  = sourceOf(s);
  document.getElementById('editorTitle').textContent = 'Align the ' + side;
  var mo = document.getElementById('editorModal');
  mo.hidden = false;
  document.body.style.overflow='hidden';
  trapFocus(mo);

  var cv = document.getElementById('edCanvas');
  ED.cv = cv; ED.ctx = cv.getContext('2d');
  layoutEditor();
  var startQ = s.quadN || s.suggestQuadN;
  if(startQ){
    ED.quad = startQ.map(function(p){ return p.slice(); });
    drawEditor();
    document.getElementById('edHint').textContent = s.quadN
      ? 'These are the corners Cardlab used. Drag any corner to adjust.'
      : 'Cardlab was not sure about these corners. Drag each one onto the card\u2019s corner.';
  } else autoQuad();
  bindEditor();
}

function layoutEditor(){
  var wrap = document.getElementById('edStage');
  var maxW = Math.max(140, wrap.clientWidth - 8);
  // measure what's actually left after the header, footer and hint text
  var sheet = wrap.closest('.sheet');
  var used = 0;
  if(sheet){
    var hd = sheet.querySelector('.sheet-hd'), ft = sheet.querySelector('.sheet-ft');
    used = (hd?hd.offsetHeight:0) + (ft?ft.offsetHeight:0) + 150;
  } else used = 260;
  var avail = (window.visualViewport ? window.visualViewport.height : window.innerHeight) - used;
  var maxH = Math.max(210, Math.min(avail, 560));
  var iw = ED.img.naturalWidth, ih = ED.img.naturalHeight;
  var k = Math.min(maxW/iw, maxH/ih);
  var dw = Math.round(iw*k), dh = Math.round(ih*k);
  var dpr = window.devicePixelRatio||1;
  ED.cv.width = dw*dpr; ED.cv.height = dh*dpr;
  ED.cv.style.width = dw+'px'; ED.cv.style.height = dh+'px';
  ED.ctx.setTransform(dpr,0,0,dpr,0,0);
  ED.scale = k;
}

/* image coords <-> canvas coords */
function i2c(p){ return [p[0]*ED.scale, p[1]*ED.scale]; }
function c2i(p){ return [p[0]/ED.scale, p[1]/ED.scale]; }

function autoQuad(){
  var id = toImageData(ED.img, SMALL_SCREEN ? 700 : 900);
  var k = ED.img.naturalWidth / id.width;
  var d = autoDetectQuad(id, { profile: profileFor(state.game, ED.side) });
  ED.quad = d.quad.map(function(p){ return [p[0]*k, p[1]*k]; });
  drawEditor();
  document.getElementById('edHint').textContent = d.detected && d.plausible
    ? 'Card edges detected. Drag any corner to fine-tune.'
    : (d.detected ? 'Not confident about these corners \u2014 check each one sits on the card\u2019s corner.'
                  : 'Could not detect edges automatically \u2014 drag the corners onto the card.');
}

function resetQuad(){
  var w = ED.img.naturalWidth, h = ED.img.naturalHeight;
  var mx = w*0.08, my = h*0.08;
  ED.quad = [[mx,my],[w-mx,my],[w-mx,h-my],[mx,h-my]];
  drawEditor();
}

function drawEditor(){
  var x = ED.ctx, cv = ED.cv;
  var W = parseFloat(cv.style.width), H = parseFloat(cv.style.height);
  x.clearRect(0,0,W,H);
  x.drawImage(ED.img, 0,0, W,H);

  var q = ED.quad.map(i2c);

  /* dim outside the quad */
  x.save();
  x.beginPath();
  x.rect(0,0,W,H);
  x.moveTo(q[0][0],q[0][1]);
  for(var i=3;i>=1;i--) x.lineTo(q[i][0],q[i][1]);
  x.closePath();
  x.fillStyle='rgba(20,22,26,.55)';
  x.fill('evenodd');
  x.restore();

  /* quad outline */
  x.beginPath();
  x.moveTo(q[0][0],q[0][1]);
  for(var j=1;j<4;j++) x.lineTo(q[j][0],q[j][1]);
  x.closePath();
  x.strokeStyle='#2D5BFF'; x.lineWidth=2; x.stroke();

  /* thirds guides inside the quad */
  x.save(); x.globalAlpha=.35; x.strokeStyle='#FFFFFF'; x.lineWidth=1;
  for(var t=1;t<3;t++){
    var f=t/3;
    var a=[q[0][0]+(q[1][0]-q[0][0])*f, q[0][1]+(q[1][1]-q[0][1])*f];
    var b=[q[3][0]+(q[2][0]-q[3][0])*f, q[3][1]+(q[2][1]-q[3][1])*f];
    x.beginPath(); x.moveTo(a[0],a[1]); x.lineTo(b[0],b[1]); x.stroke();
    var c=[q[0][0]+(q[3][0]-q[0][0])*f, q[0][1]+(q[3][1]-q[0][1])*f];
    var d=[q[1][0]+(q[2][0]-q[1][0])*f, q[1][1]+(q[2][1]-q[1][1])*f];
    x.beginPath(); x.moveTo(c[0],c[1]); x.lineTo(d[0],d[1]); x.stroke();
  }
  x.restore();

  /* handles - larger on touch so a fingertip can land on them */
  var hr = IS_TOUCH ? 14 : 9;
  for(var h=0;h<4;h++){
    var p=q[h];
    x.beginPath(); x.arc(p[0],p[1], ED.drag===h?hr+3:hr, 0, Math.PI*2);
    x.fillStyle = ED.drag===h ? '#2D5BFF' : '#FFFFFF';
    x.fill();
    x.strokeStyle='#2D5BFF'; x.lineWidth=2.5; x.stroke();
  }

  if(ED.drag>=0 && ED.pointer) drawLoupe(q[ED.drag]);
}

/* magnified inset so corners can be placed precisely */
function drawLoupe(cp){
  var x = ED.ctx;
  var W = parseFloat(ED.cv.style.width), H = parseFloat(ED.cv.style.height);
  var R = 58, Z = 4;
  var lx = cp[0] < W/2 ? W - R - 14 : R + 14;
  var ly = cp[1] < H/2 ? H - R - 14 : R + 14;

  x.save();
  x.beginPath(); x.arc(lx,ly,R,0,Math.PI*2); x.closePath();
  x.fillStyle='#14161A'; x.fill();
  x.clip();
  // cp is in canvas px; convert to image px, and size the sample window in
  // image px too so the magnification factor is actually Z.
  var srcX = cp[0]/ED.scale, srcY = cp[1]/ED.scale;
  var half = (R/Z)/ED.scale;
  x.drawImage(ED.img,
    srcX-half, srcY-half, half*2, half*2,
    lx-R, ly-R, R*2, R*2);
  x.strokeStyle='#2D5BFF'; x.lineWidth=1;
  x.beginPath(); x.moveTo(lx-R,ly); x.lineTo(lx+R,ly);
  x.moveTo(lx,ly-R); x.lineTo(lx,ly+R); x.stroke();
  x.restore();
  x.beginPath(); x.arc(lx,ly,R,0,Math.PI*2);
  x.strokeStyle='#FFFFFF'; x.lineWidth=2; x.stroke();
}

function bindEditor(){
  var cv = ED.cv;
  if(cv._bound) return;
  cv._bound = true;

  function pos(e){
    var r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  cv.addEventListener('pointerdown', function(e){
    var p = pos(e);
    var q = ED.quad.map(i2c);
    var best=-1, bd=IS_TOUCH?40:26;
    for(var i=0;i<4;i++){
      var d=Math.hypot(q[i][0]-p[0], q[i][1]-p[1]);
      if(d<bd){ bd=d; best=i; }
    }
    if(best>=0){
      ED.drag=best; ED.pointer=p;
      cv.setPointerCapture(e.pointerId);
      drawEditor();
    }
  });
  cv.addEventListener('pointermove', function(e){
    if(ED.drag<0) return;
    var p = pos(e);
    var W = parseFloat(cv.style.width), H = parseFloat(cv.style.height);
    p[0]=Math.max(0,Math.min(W,p[0])); p[1]=Math.max(0,Math.min(H,p[1]));
    ED.pointer=p;
    ED.quad[ED.drag] = c2i(p);
    drawEditor();
  });
  ['pointerup','pointercancel'].forEach(function(ev){
    cv.addEventListener(ev, function(){ ED.drag=-1; ED.pointer=null; drawEditor(); });
  });
}

function applyEditor(){
  var side = ED.side;
  var snap = document.getElementById('edSnap');
  var res = warpFromSource(ED.img, ED.quad, { refine: !snap || snap.checked });
  if(!res){ alert('That selection is too small \u2014 drag the corners to cover the card.'); return; }
  commitWarp(side, res, { auto: false }, function(){ closeEditor(); });
}

function closeEditor(){
  var mo = document.getElementById('editorModal');
  mo.hidden = true;
  document.body.style.overflow='';
  releaseFocus(mo);
}
