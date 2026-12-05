/* ============================================================
   D2. DEEP ZOOM - detail on demand
   Past ~3x, magnifying the downscaled analysis image just shows big pixels.
   Instead we re-run the filter on a crop of the ORIGINAL full-resolution
   image, so zooming actually reveals more detail.
   ============================================================ */
var DEEP = { key: null, layer: null, base: null, rect: null, busy: false };

function deepZoomRect() {
  var iw = INS.base.width, ih = INS.base.height;
  var z = INS.zoom, sw = iw / z, sh = ih / z;
  var sx = Math.max(0, Math.min(iw - sw, (iw - sw) / 2 + INS.panX));
  var sy = Math.max(0, Math.min(ih - sh, (ih - sh) / 2 + INS.panY));
  return { sx: sx, sy: sy, sw: sw, sh: sh, iw: iw, ih: ih };
}

function maybeDeepZoom() {
  if (!INS.base || INS.zoom < 3) { DEEP.key = null; DEEP.layer = null; return; }
  var s = state[INS.side];
  if (!s || !s.img) return;
  var r = deepZoomRect();
  // quantise so tiny pans don't trigger constant recomputation
  var key = INS.side + '|' + INS.filter + '|' + INS.zoom.toFixed(1) + '|' +
            Math.round(r.sx / 8) + '|' + Math.round(r.sy / 8);
  if (key === DEEP.key || DEEP.busy) return;
  DEEP.busy = true;
  var busy = document.getElementById('insBusy');
  if (busy) busy.hidden = false;

  setTimeout(function () {
    try {
      // map the visible region onto the original full-resolution image
      var full = s.img;
      var scale = full.naturalWidth / r.iw;
      var fx = r.sx * scale, fy = r.sy * scale;
      var fw = r.sw * scale, fh = r.sh * scale;
      var outW = Math.min(1400, Math.round(fw)), outH = Math.round(fh * (outW / fw));
      if (outW < 16 || outH < 16) { DEEP.busy = false; if (busy) busy.hidden = true; return; }

      var c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      var cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(full, fx, fy, fw, fh, 0, 0, outW, outH);
      var crop = cx.getImageData(0, 0, outW, outH);

      DEEP.base = crop;
      DEEP.layer = INSPECT_FILTERS[INS.filter].fn(crop);
      DEEP.key = key;
      DEEP.rect = r;
      drawInspector(true);
    } catch (e) {
      console.error('deep zoom failed', e);
      DEEP.key = null; DEEP.layer = null;
    } finally {
      DEEP.busy = false;
      if (busy) busy.hidden = true;
    }
  }, 30);
}
