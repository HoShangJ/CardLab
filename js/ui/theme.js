/* ============================================================
   THEME
   ============================================================ */
function applyTheme(t){
  if(t) document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
  try{ if(t) localStorage.setItem('cardlab-theme', t); else localStorage.removeItem('cardlab-theme'); }catch(e){}
  var m = document.querySelector('meta[name="theme-color"]');
  if(m) m.setAttribute('content', currentDark() ? '#0E1014' : '#F2F3F5');
  if(state.result) redrawResultCanvases();
}
function currentDark(){
  var a = document.documentElement.getAttribute('data-theme');
  if(a) return a === 'dark';
  return window.matchMedia && matchMedia('(prefers-color-scheme:dark)').matches;
}
function toggleTheme(){ applyTheme(currentDark() ? 'light' : 'dark'); }
(function initTheme(){
  var saved = null;
  try{ saved = localStorage.getItem('cardlab-theme'); }catch(e){}
  if(saved) applyTheme(saved);
  if(window.matchMedia){
    matchMedia('(prefers-color-scheme:dark)').addEventListener('change', function(){
      if(!document.documentElement.getAttribute('data-theme')) applyTheme(null);
    });
  }
})();
function cssVar(n){
  return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#888';
}
