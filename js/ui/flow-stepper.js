/* ============================================================
   FLOW STEPPER
   ============================================================ */
function updateStepper(){
  var have = !!(state.front && state.back);
  var aligned = !!(state.front && state.back && state.front.edited && state.back.edited);
  var graded  = !!state.result;

  function set(id, cls){
    var el = document.getElementById(id);
    el.classList.remove('on','done');
    if(cls) el.classList.add(cls);
  }
  set('stp1', have ? 'done' : 'on');
  set('stp2', !have ? '' : aligned ? 'done' : 'on');
  set('stp3', graded ? 'done' : (aligned ? 'on' : ''));
  document.getElementById('line1').classList.toggle('done', have);
  document.getElementById('line2').classList.toggle('done', aligned);

  var starter = document.getElementById('starter');
  if(starter) starter.hidden = have;
}
