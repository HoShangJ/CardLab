/* ============================================================
   SAMPLE CARD  (generated, so the file stays self-contained)
   ============================================================ */
// Fixed geometry of the generated sample card, in the coordinate space
// makeSampleCard() draws at (W=880,H=1178). The demo bypasses the photo
// auto-detector entirely and warps this known quad directly — we drew the
// card, so we already know exactly where its edges are; running it through
// the same heuristic used for real photos only risks a false "can't find
// the edges" on an image that never had that problem in the first place.
var SAMPLE_CARD_W = 880, SAMPLE_CARD_H = 1178;
var SAMPLE_CARD_QUAD = [[90,100],[790,100],[790,1078],[90,1078]];

function makeSampleCard(back){
  var W=SAMPLE_CARD_W, H=SAMPLE_CARD_H, cv=document.createElement('canvas');
  cv.width=W; cv.height=H;
  var x=cv.getContext('2d');
  x.fillStyle='#4A4E57'; x.fillRect(0,0,W,H);

  // slightly off-centre on purpose so the report has something to say
  var cx=90, cy=100, cw=700, ch=978;   // 700/978 = 0.7157, true card ratio
  var bL = back?56:66, bR = back?56:46, bT=58, bB=54;

  x.fillStyle = back ? '#2B3A8C' : '#E8C63A';
  roundRect(x, cx, cy, cw, ch, 10); x.fill();

  var ax=cx+bL, ay=cy+bT, aw=cw-bL-bR, ah=ch-bT-bB;
  var g=x.createLinearGradient(ax,ay,ax+aw,ay+ah);
  if(back){ g.addColorStop(0,'#1B2A6B'); g.addColorStop(.5,'#3A55B8'); g.addColorStop(1,'#16204F'); }
  else    { g.addColorStop(0,'#2E4A7D'); g.addColorStop(.45,'#6E9BD4'); g.addColorStop(1,'#22345B'); }
  x.fillStyle=g; roundRect(x, ax, ay, aw, ah, 5); x.fill();

  // some structure so texture analysis has real content
  x.save(); roundRect(x, ax, ay, aw, ah, 5); x.clip();
  // irregular soft shapes rather than a regular hatch: a repeating pattern
  // is exactly what the print-line detector is meant to treat as texture
  x.globalAlpha=.16; x.fillStyle='#FFFFFF';
  var seed=7;
  function rnd(){ seed=(seed*1103515245+12345)&0x7fffffff; return seed/0x7fffffff; }
  for(var i=0;i<26;i++){
    var rx=ax+rnd()*aw, ry=ay+rnd()*ah, rr=18+rnd()*70;
    x.beginPath(); x.ellipse(rx,ry,rr,rr*(0.5+rnd()),rnd()*3.14,0,6.28); x.fill();
  }
  x.globalAlpha=.5;
  x.beginPath(); x.arc(ax+aw*0.5, ay+ah*0.42, Math.min(aw,ah)*0.24, 0, Math.PI*2);
  x.fillStyle='rgba(255,255,255,.22)'; x.fill();
  x.globalAlpha=1;
  x.fillStyle='rgba(255,255,255,.85)';
  x.font='600 38px Barlow Condensed, sans-serif'; x.textAlign='center';
  x.fillText(back?'TRADING CARD':'SAMPLE CARD', ax+aw/2, ay+ah-38);
  x.restore();

  // faint speckle: realistic surface noise
  for(var n=0;n<6200;n++){
    var px2=cx+Math.random()*cw, py=cy+Math.random()*ch;
    x.fillStyle='rgba(255,255,255,'+(Math.random()*0.05)+')';
    x.fillRect(px2,py,1,1);
  }
  // a little corner wear on the front so corners don't read as perfect
  if(!back){
    x.fillStyle='rgba(250,250,248,.72)';
    x.beginPath(); x.arc(cx+cw-6, cy+ch-6, 20, 0, Math.PI*2); x.fill();
  }
  return cv.toDataURL('image/png');
}
function roundRect(x,rx,ry,rw,rh,r){
  x.beginPath();
  x.moveTo(rx+r,ry); x.arcTo(rx+rw,ry,rx+rw,ry+rh,r);
  x.arcTo(rx+rw,ry+rh,rx,ry+rh,r); x.arcTo(rx,ry+rh,rx,ry,r);
  x.arcTo(rx,ry,rx+rw,ry,r); x.closePath();
}

function alignSampleCard(side, done){
  // Same pipeline as a real photo, fed the sample's known true corners.
  var s = state[side];
  var k = s.img.naturalWidth / SAMPLE_CARD_W;
  var quadN = SAMPLE_CARD_QUAD.map(function(p){ return [p[0]*k, p[1]*k]; });
  var res = warpFromSource(s.img, quadN, { refine: false });
  if(!res){ if(done) done(false); return; }
  commitWarp(side, res, { auto: true }, done);
}

function loadDemo(){
  var pending = 2;
  ['front','back'].forEach(function(side){
    var url = makeSampleCard(side==='back');
    var im = new Image();
    im.onload = function(){
      state[side] = { file:{name:'sample-'+side+'.png'}, url:url, img:im,
                      name:'sample-'+side+'.png', edited:false, bounds:null,
                      imageData:null, original:null };
      paintSlot(side); refreshButton(); updateStepper();
      if(--pending===0){
        var left = 2;
        ['front','back'].forEach(function(sd){
          alignSampleCard(sd, function(){ if(--left===0){ updateStepper(); runAnalysis(); } });
        });
      }
    };
    im.src = url;
  });
}
