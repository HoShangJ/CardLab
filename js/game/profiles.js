/* ============================================================
   GAME PROFILES
   Cardlab grades three kinds of card: English Pokémon, Japanese Pokémon
   and Riftbound. Knowing which one it is looking at lets it check its own
   measurements against what that card is physically supposed to look like.

   Facts used here (checked October 2026):
   - All three are 63 x 88 mm.
   - English Pokémon fronts: yellow border until Scarlet & Violet (31 Mar
     2023), silver/grey since. Japanese fronts have been silver/grey since
     Black & White (2010); vintage Japanese was yellow.
   - English back: blue frame, swirl, Poké Ball. Japanese back (since
     July 2001): a thick gold frame around a blue, rainbow-lit centre - not
     the same as the English back.
   - Riftbound backs: main deck blue, rune deck white, Legend and
     Battlefield black with a gold pattern. Battlefields are landscape.
   - Riot confirmed in Nov 2025 that some Origins cards were cut with worn
     tools and have rough edges; the process changed from Spiritforged on.
   - PSA, BGS, CGC and TAG all grade Riftbound (TAG announced it on
     19 Nov 2025). TAG takes Japanese only for some games, Pokémon included.
   ============================================================ */

/* HSV colour families used for border/back matching. Tolerant on purpose:
   phone white balance moves every colour. */
var CARD_COLORS = {
  yellow: { h: 47, hTol: 14, sMin: 0.42, vMin: 0.5 },
  gold:   { h: 42, hTol: 14, sMin: 0.38, vMin: 0.45 },
  silver: { sMax: 0.2, vMin: 0.55 },
  blue:   { h: 225, hTol: 22, sMin: 0.35, vMin: 0.22 },
  dark:   { sMax: 0.3, vMax: 0.42 },
  white:  { sMax: 0.14, vMin: 0.8 }
};

var GAME_PROFILES = {
  'pokemon-en': {
    id: 'pokemon-en', game: 'Pokémon', lang: 'English', label: 'Pokémon · English', short: 'Pokémon EN',
    front: ['yellow', 'silver'],
    back: ['blue'],
    backName: 'blue-framed English back',
    graders: { psa: true, bgs: true, cgc: true, tag: true },
    notes: [
      { key: 'en-centering', title: 'Centering is the usual 10-killer',
        text: 'English packs often come out around 60/40. If the front reads worse than 55/45 here, PSA, CGC and TAG cannot give it a 10 however clean the rest is.' },
      { key: 'en-printlines', title: 'Look for roller lines on holos',
        text: 'Fine straight lines across the holo foil come from the printing rollers and count as surface defects. Use Inspect surface with the Scratch filter and sweep across the art.' },
      { key: 'en-silvering', title: 'Silvering on holo edges',
        text: 'Foil showing through at the cut edge of holo cards barely moves a PSA grade but can cost a BGS edges subgrade.' }
    ]
  },
  'pokemon-jp': {
    id: 'pokemon-jp', game: 'Pokémon', lang: 'Japanese', label: 'Pokémon · Japanese', short: 'Pokémon JP',
    front: ['silver', 'yellow'],
    back: ['gold'],
    backName: 'gold-framed Japanese back',
    graders: { psa: true, bgs: true, cgc: true, tag: true },
    notes: [
      { key: 'jp-gloss', title: 'Gloss shows everything',
        text: 'Japanese cards have a high-gloss finish that shows hairline scratches, haze and fingerprints far more than English stock. Wipe the card with a microfibre cloth, then check it with the Gloss filter before deciding.' },
      { key: 'jp-centering', title: 'Japanese centering is usually tight',
        text: 'Japanese print runs are known for better centering than English, so an off-centre reading on a Japanese card is worth a second look: check the alignment before trusting it.' },
      { key: 'jp-vintage', title: 'Vintage corners',
        text: 'Pre-2001 Japanese cards (the "Pocket Monsters" back) often left the factory with soft corners. Expect corners, not centering, to be what limits them.' }
    ]
  },
  'riftbound': {
    id: 'riftbound', game: 'Riftbound', lang: 'English', label: 'Riftbound', short: 'Riftbound',
    front: ['dark', 'blue', 'gold'],
    back: ['dark', 'blue', 'white'],
    backName: 'Riftbound back',
    graders: { psa: true, bgs: true, cgc: true, tag: true },
    notes: [
      { key: 'rb-edges', title: 'Origins edges',
        text: 'Riot confirmed in November 2025 that some Origins cards were cut with worn tools and have rougher edges than they should. Showcase, alt-art and overnumbered cards were not affected, and the process changed from Spiritforged on. Look at the edge score and inspect edges closely on Origins cards.' },
      { key: 'rb-backs', title: 'Three back designs',
        text: 'Main-deck cards have blue backs, runes white, and Legends and Battlefields black with a gold pattern. The black backs show edge wear and scuffs very clearly.' },
      { key: 'rb-tag', title: 'Check with TAG first',
        text: 'TAG announced Riftbound grading in November 2025, but its eligibility list does not name the game explicitly. Confirm before you send.' }
    ]
  }
};

var GAME_ORDER = ['pokemon-en', 'pokemon-jp', 'riftbound'];

function gameProfile(id) { return GAME_PROFILES[id] || GAME_PROFILES['pokemon-en']; }

/* the colours the detector should give a small bonus to for this side */
function profileFor(gameId, side) {
  var p = gameProfile(gameId);
  var names = side === 'back' ? p.back : p.front;
  return { borderColors: names.map(function (n) { return CARD_COLORS[n]; }) };
}

/* ---------- reading a back ----------
   Classify the colour of the frame just inside the cut. This is enough to
   tell the three backs apart in the cases that matter:
     gold frame              -> Japanese Pokémon
     blue frame              -> English Pokémon (or a Riftbound main-deck back)
     dark frame, gold detail -> Riftbound Legend / Battlefield
     white                   -> Riftbound rune */
function classifyBack(img, b) {
  var cw = b.right - b.left, ch = b.bottom - b.top;
  if (cw < 20 || ch < 20) return { kind: 'unknown', confidence: 0 };
  var counts = { gold: 0, blue: 0, dark: 0, white: 0, silver: 0, other: 0 }, total = 0;
  var depth = [0.012, 0.022, 0.032];
  for (var di = 0; di < depth.length; di++) {
    var dx = Math.round(cw * depth[di]), dy = Math.round(ch * depth[di]);
    for (var t = 0.15; t <= 0.85; t += 0.035) {
      var pts = [[b.left + dx, b.top + ch * t], [b.right - dx, b.top + ch * t],
                 [b.left + cw * t, b.top + dy], [b.left + cw * t, b.bottom - dy]];
      for (var k = 0; k < 4; k++) {
        var x = Math.round(pts[k][0]), y = Math.round(pts[k][1]);
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        var c = px(img, x, y); total++;
        if (colorMatchesProfile(c, CARD_COLORS.gold)) counts.gold++;
        else if (colorMatchesProfile(c, CARD_COLORS.blue)) counts.blue++;
        else if (colorMatchesProfile(c, CARD_COLORS.dark)) counts.dark++;
        else if (colorMatchesProfile(c, CARD_COLORS.white)) counts.white++;
        else counts.other++;
      }
    }
  }
  if (!total) return { kind: 'unknown', confidence: 0 };
  var best = 'other', bv = 0;
  ['gold', 'blue', 'dark', 'white'].forEach(function (k2) { if (counts[k2] > bv) { bv = counts[k2]; best = k2; } });
  var share = bv / total;
  // a dark frame on its own could be any dark card; Riftbound's has gold
  // line-work further in
  var goldInside = 0, n2 = 0;
  if (best === 'dark') {
    for (var yy = 0.08; yy <= 0.92; yy += 0.02) for (var xx = 0.05; xx <= 0.95; xx += 0.02) {
      var p2 = px(img, Math.round(b.left + cw * xx), Math.round(b.top + ch * yy)); n2++;
      if (colorMatchesProfile(p2, CARD_COLORS.gold)) goldInside++;
    }
  }
  var kind = 'unknown';
  if (share >= 0.45) {
    if (best === 'gold') kind = 'pokemon-jp';
    else if (best === 'blue') kind = 'blue';
    else if (best === 'dark') kind = goldInside / Math.max(1, n2) > 0.01 ? 'riftbound' : 'dark';
    else if (best === 'white') kind = 'white';
  }
  return { kind: kind, frame: best, share: share, confidence: clamp((share - 0.45) / 0.4, 0, 1), counts: counts };
}

/* does the back contradict the game the user picked? returns null or a
   suggestion object { game, text } */
function backMismatch(gameId, back) {
  if (!back || back.kind === 'unknown' || back.confidence < 0.15) return null;
  var k = back.kind;
  if (gameId === 'pokemon-en' && k === 'pokemon-jp')
    return { game: 'pokemon-jp', text: 'This back has the gold frame of a Japanese Pokémon card.' };
  if (gameId === 'pokemon-jp' && k === 'blue')
    return { game: 'pokemon-en', text: 'This back has the blue frame of an English Pokémon card.' };
  if (gameId !== 'riftbound' && k === 'riftbound')
    return { game: 'riftbound', text: 'This black-and-gold back looks like a Riftbound Legend or Battlefield.' };
  if (gameId === 'riftbound' && k === 'pokemon-jp')
    return { game: 'pokemon-jp', text: 'This back has the gold frame of a Japanese Pokémon card.' };
  return null;
}

/* does the measured back border look like the back it should be? A frame
   of the wrong colour usually means glare, a sleeve, or a mis-found edge */
function backFrameAgrees(gameId, back) {
  if (!back || back.kind === 'unknown') return null;
  var p = gameProfile(gameId);
  if (gameId === 'pokemon-en') return back.frame === 'blue';
  if (gameId === 'pokemon-jp') return back.frame === 'gold';
  if (gameId === 'riftbound') return back.frame === 'dark' || back.frame === 'blue' || back.frame === 'white';
  return p ? true : null;
}
