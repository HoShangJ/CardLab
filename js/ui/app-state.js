/* ============================================================
   UI STATE + WIRING
   ============================================================ */
var IS_TOUCH = (navigator.maxTouchPoints||0) > 0 ||
               (window.matchMedia && matchMedia('(pointer:coarse)').matches);
var SMALL_SCREEN = Math.min(screen.width||9999, screen.height||9999) <= 500;
/* Phones have less CPU and memory, so cap the pixels we crunch. */
var PERF = {
  analyse:  SMALL_SCREEN ? 760  : 900,
  warp:     SMALL_SCREEN ? 1000 : 1400,
  inspect:  SMALL_SCREEN ? 760  : 1100,
  editor:   SMALL_SCREEN ? 1100 : 1800
};

var state = { game:'pokemon-en', front:null, back:null, result:null, history:[] };

var GAME_TIPS = {
  'pokemon-en': 'Yellow border before Scarlet & Violet, silver after. The back\u2019s blue frame is measured for back centering.',
  'pokemon-jp': 'Silver border on modern cards. The back\u2019s gold frame is measured for back centering \u2014 it is a different back from the English one.',
  'riftbound':  'Centering is measured to the printed frame rule. The collector line sits below the frame, so only left/right centering counts on the front. Landscape Battlefields are fine.'
};
(function(){ try{ var g = localStorage.getItem('cardlab.game'); if(g && GAME_TIPS[g]) state.game = g; }catch(e){} })();

function go(view){
  ['grade','guide','history','calibrate'].forEach(function(v){
    document.getElementById('v-'+v).classList.toggle('on', v===view);
    var b = document.querySelector('[data-nav="'+v+'"]');
    if(b){ if(v===view) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); }
  });
  if(view==='history') renderHistory();
  if(view==='calibrate') renderCalibration();
  window.scrollTo({top:0,behavior:'smooth'});
}

function pickGame(btn){ setGame(btn.dataset.game); }
function setGame(id){
  if(!GAME_TIPS[id]) id = 'pokemon-en';
  state.game = id;
  document.querySelectorAll('.games button').forEach(function(b){
    b.setAttribute('aria-pressed', b.dataset.game === id ? 'true' : 'false');
  });
  var tip = document.getElementById('gameTip');
  if(tip) tip.textContent = GAME_TIPS[id];
  try{ localStorage.setItem('cardlab.game', id); }catch(e){}
}

/* ---------- file intake ---------- */
function setupSlot(side){
  var btn   = document.getElementById(side+'Btn');
  var input = document.getElementById(side+'Input');
  var cam   = document.getElementById(side+'Cam');

  btn.addEventListener('click', function(){ input.click(); });
  btn.addEventListener('keydown', function(e){
    if(e.key==='Enter'||e.key===' '){ e.preventDefault(); input.click(); }
  });
  input.addEventListener('change', function(e){
    if(e.target.files && e.target.files[0]) loadFile(side, e.target.files[0]);
  });
  cam.addEventListener('change', function(e){
    if(e.target.files && e.target.files[0]) loadFile(side, e.target.files[0]);
  });
  ['dragenter','dragover'].forEach(function(ev){
    btn.addEventListener(ev, function(e){ e.preventDefault(); btn.classList.add('over'); });
  });
  ['dragleave','drop'].forEach(function(ev){
    btn.addEventListener(ev, function(e){ e.preventDefault(); btn.classList.remove('over'); });
  });
  btn.addEventListener('drop', function(e){
    var f = e.dataTransfer.files && e.dataTransfer.files[0];
    if(f) loadFile(side, f);
  });
}

function loadFile(side, file){
  if(!file.type || file.type.indexOf('image/') !== 0){
    alert('That file is not an image. Please use a JPG, PNG or WEBP.');
    return;
  }
  // An object URL hands the browser the file as-is: no base64 copy of a
  // 6 MB photo in memory, and decoding starts immediately.
  var url = URL.createObjectURL(file);
  var img = new Image();
  img.onload = function(){
    state[side] = { file:file, url:url, img:img, name:file.name,
                    edited:false, bounds:null, imageData:null, original:null, quadN:null };
    paintSlot(side); refreshButton(); updateStepper();
    // Tilt is the biggest source of error, so straighten automatically
    // rather than relying on the user knowing to press a button.
    setAligning(side, true);
    // let the slot paint before the (short) detection runs
    setTimeout(function(){ autoAlign(side, function(){ setAligning(side, false); }); }, 16);
  };
  img.onerror = function(){
    URL.revokeObjectURL(url);
    alert('That image could not be opened. Try re-saving it as a JPG or PNG.');
  };
  img.src = url;
}

function paintSlot(side){
  var s = state[side], btn = document.getElementById(side+'Btn');
  var bar = document.getElementById(side+'Bar');
  if(!s){
    btn.classList.remove('has');
    btn.innerHTML = '<div class="ph"><strong>Add the '+side+' image</strong><em>'+
      (IS_TOUCH ? 'tap to choose, or use the camera below' : 'or drag one in')+'</em></div>';
    bar.innerHTML = IS_TOUCH
      ? '<button type="button" class="primary" onclick="document.getElementById(\''+side+'Cam\').click()">Take photo</button>'+
        '<button type="button" onclick="document.getElementById(\''+side+'Input\').click()">Choose file</button>'
      : '';
    return;
  }
  btn.classList.add('has');
  btn.innerHTML =
    '<div class="thumb" id="thumb-'+side+'"><img src="'+s.url+'" alt="Card '+side+'"></div>'+
    '<div class="fname"><b>'+esc(s.name)+'</b>'+
    (s.edited?'<span class="badge-edit">'+(s.autoAligned?'Auto-aligned':'Aligned')+'</span>':'')+
    (s.autoFailed&&!s.edited?'<span class="badge-warn">Align manually</span>':'')+
    (s.original?'<span class="linkbtn" role="button" tabindex="0" onclick="undoAlign(\''+side+'\')" '+
      'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){undoAlign(\''+side+'\')}">Undo</span>':'')+
    '<span class="linkbtn" role="button" tabindex="0" onclick="clearSlot(event,\''+side+'\')" '+
    'onkeydown="if(event.key===\'Enter\'||event.key===\' \'){clearSlot(event,\''+side+'\')}">Replace</span></div>'+
    '';
  bar.innerHTML =
    '<button type="button" class="primary" onclick="openEditor(\''+side+'\')">'+
      (s.edited?'Adjust alignment':(s.autoFailed?'Place corners \u2192':'Crop &amp; align'))+'</button>'+
    '<button type="button" onclick="openInspector(\''+side+'\')">Inspect surface</button>';
}

function clearSlot(e, side){
  e.stopPropagation(); e.preventDefault();
  state[side]=null;
  document.getElementById(side+'Input').value='';
  document.getElementById(side+'Cam').value='';
  paintSlot(side); refreshButton(); updateStepper();
}

function setAligning(side, on){
  var t = document.getElementById('thumb-'+side);
  if(!t) return;
  var ex = t.querySelector('.aligning');
  if(on && !ex){
    var d = document.createElement('div');
    d.className = 'aligning';
    d.innerHTML = '<span class="spin"></span>Straightening\u2026';
    t.appendChild(d);
  } else if(!on && ex) ex.remove();
}

function unresolvedAutoFail(){
  return ['front','back'].filter(function(s){
    return state[s] && state[s].autoFailed && !state[s].edited;
  });
}

function refreshButton(){
  var ready = !!(state.front && state.back);
  var blocked = ready ? unresolvedAutoFail() : [];
  var btn = document.getElementById('analyzeBtn');
  var notice = document.getElementById('alignRequired');
  btn.disabled = !ready;
  if(ready && blocked.length){
    btn.classList.add('needs-align');
    btn.textContent = 'Place corners to continue';
    notice.hidden = false;
    var names = blocked.map(function(s){ return s==='front'?'Front':'Back'; }).join(' and ');
    notice.innerHTML =
      '<p><strong>'+names+' image'+(blocked.length>1?'s':'')+': edges not found.</strong> '+
      'Cardlab couldn’t reliably locate the card automatically — the photo’s background, '+
      'lighting or contrast is throwing it off. Place the four corners yourself and it’ll grade normally.</p>'+
      blocked.map(function(s){
        return '<button type="button" class="btn small" onclick="openEditor(\''+s+'\')">Place corners — '+
          (s==='front'?'Front':'Back')+'</button>';
      }).join('');
  } else {
    btn.classList.remove('needs-align');
    btn.textContent = 'Analyse card';
    notice.hidden = true;
    notice.innerHTML = '';
  }
}

/* paste support */
document.addEventListener('paste', function(e){
  var items = (e.clipboardData||{}).items || [];
  for(var i=0;i<items.length;i++){
    if(items[i].type.indexOf('image')===0){
      var f = items[i].getAsFile();
      loadFile(state.front ? 'back' : 'front', f);
      break;
    }
  }
});

/* ---------- image -> ImageData ---------- */
function toImageData(img, maxDim){
  maxDim = maxDim || 900;
  var scale = Math.min(1, maxDim/Math.max(img.naturalWidth, img.naturalHeight));
  var w = Math.max(20, Math.round(img.naturalWidth*scale));
  var h = Math.max(20, Math.round(img.naturalHeight*scale));
  var c = document.createElement('canvas');
  c.width=w; c.height=h;
  var ctx = c.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(img,0,0,w,h);
  return ctx.getImageData(0,0,w,h);
}

/* ---------- run ---------- */

function runAnalysis(){
  if(!(state.front && state.back)) return;
  var blocked = unresolvedAutoFail();
  if(blocked.length){
    refreshButton();
    var notice = document.getElementById('alignRequired');
    notice.classList.remove('shake');
    void notice.offsetWidth;
    notice.classList.add('shake');
    notice.scrollIntoView({behavior:'smooth', block:'center'});
    return;
  }
  var btn = document.getElementById('analyzeBtn');
  var prog = document.getElementById('progress');
  var bar = document.getElementById('progressBar');
  var txt = document.getElementById('progressText');
  btn.disabled = true; prog.hidden = false;
  document.getElementById('results').hidden = true;
  ['front','back'].forEach(function(s){
    var t = document.getElementById('thumb-'+s);
    if(t && !t.querySelector('.scan')){
      var d = document.createElement('div'); d.className='scan'; t.appendChild(d);
    }
  });

  function finish(){
    try{
      var f = state.front.imageData || toImageData(state.front.img, PERF.analyse);
      var b = state.back.imageData  || toImageData(state.back.img, PERF.analyse);
      var opts = {};
      if(state.front.bounds && state.front.imageData) opts.boundsFront = state.front.bounds;
      if(state.back.bounds  && state.back.imageData)  opts.boundsBack  = state.back.bounds;
      opts.userCropped = !!(state.front.edited && state.back.edited);
      opts.game = state.game;
      var t0 = performance.now();
      var res = analyzeCard(f, b, opts);
      res.ms = performance.now() - t0;
      res.game = state.game;
      res.when = new Date();
      state.result = res;
      state.history.unshift({
        when: res.when, game: state.game,
        thumb: makeThumb(state.front.img),
        name: state.front.name, grades: res.grades, confidence: res.confidence,
        scores: { centering: res.centering.score, corners: res.corners.score,
                  edges: res.edges.score, surface: res.surface.score,
                  dimensions: res.dimensions ? res.dimensions.score : null }
      });
      saveHistory();
      updateHistCount();
      renderResults(res);
    }catch(err){
      console.error(err);
      document.getElementById('results').hidden = false;
      document.getElementById('results').innerHTML =
        '<div class="card pad" style="border-color:#EFC0C8;background:var(--bad-bg)">'+
        '<h3 style="color:var(--bad)">Analysis failed</h3>'+
        '<p style="margin:0">Something went wrong reading those images. Try re-saving them as standard JPG or PNG files and upload again.</p></div>';
    }finally{
      document.querySelectorAll('.scan').forEach(function(n){ n.remove(); });
      prog.hidden = true; bar.style.width='0';
      btn.disabled = false;
    }
  }
  // The analysis itself takes well under a second; show that honestly
  // instead of a staged animation, but let the progress bar paint first.
  txt.textContent = 'Measuring centering, corners, edges and surface\u2026';
  bar.style.width = '40%';
  requestAnimationFrame(function(){ setTimeout(finish, 0); });
}
