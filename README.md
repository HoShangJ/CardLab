# CardLab

Pre-grading tool for **Pokémon** (English and Japanese) and **Riftbound** trading cards.
Upload the front and back of a card and CardLab finds and straightens it, measures centering,
corners, edges and surface, then estimates how PSA, BGS, CGC and TAG would likely grade it.

Everything runs in the browser. Photos are never uploaded anywhere. Results are estimates only,
and the project is not affiliated with PSA, Beckett, CGC or TAG.

**Live:** https://hoshangj.github.io/CardLab/index.html

## Run locally

There is no build step and no dependencies. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000   # then visit http://localhost:8000
```

## Project structure

```
CardLab/
├── index.html            Page markup (all four views: Grade, Guide, History, Calibrate)
├── .nojekyll             Tells GitHub Pages to serve the files as-is
├── css/
│   ├── tokens.css            Design tokens: colours, type, spacing, light + dark palettes
│   ├── base.css              Reset, body, page wrapper
│   ├── components.css        Header, upload, buttons, results, history, guide
│   ├── responsive.css        Touch targets, tablet and phone layouts
│   └── features.css          Stepper, condition map, TAG panel, calibration, modals, mobile overrides
└── js/
    ├── analysis/
    │   ├── engine.js                 Pixel analysis: boundary, centering, corners, edges, surface, dimensions, photo quality
    │   └── grading.js                Grade labels and PSA/BGS/CGC/TAG mapping, the analyzeCard() entry point
    ├── imaging/
    │   ├── perspective.js            Perspective maths: homography solve, bilinear sample, quad warp
    │   ├── filters.js                Surface inspection filters (detail, scratch, gloss, blotch)
    │   └── card-finder.js            Line-based card quad detection
    ├── game/
    │   └── profiles.js               Per-game profiles: Pokémon EN/JP, Riftbound
    ├── ui/
    │   ├── report-panels.js          TAG breakdown, game notes, worth-grading calculator, share image
    │   ├── app-state.js              UI state, file intake, analysis run
    │   ├── render.js                 Results rendering, centering overlay, history, export
    │   ├── crop-editor.js            Crop and align editor
    │   ├── inspector.js              Surface inspector ("transparency filter")
    │   ├── theme.js                  Light / dark theme toggle
    │   ├── flow-stepper.js           Add photos > align > grade stepper
    │   ├── auto-align.js             Auto-align on upload
    │   ├── sample-card.js            Generated sample card for the demo
    │   ├── condition-map.js          Condition map: where the problems are
    │   └── deep-zoom.js              Deep zoom: full-resolution detail on demand
    ├── storage/
    │   └── collection.js             localStorage-backed history / collection
    ├── calibration/
    │   ├── calibration.js            Calibration model learned from real graded results
    │   └── calibration-view.js       Calibration view
    └── main.js                   Entry point: starts the app
```

### Script load order matters

The JavaScript files are plain scripts (not ES modules) that share one global scope, and the
inline `onclick` handlers in `index.html` call functions defined in them. `index.html` loads them
in dependency order: analysis, then imaging, then game profiles, then UI, then `main.js` last.
If you add a file, add its `<script>` tag in the right place. The CSS files are likewise loaded in
cascade order (tokens, base, components, responsive, features).

`js/analysis/`, `js/imaging/` and `js/game/` contain no DOM access at all, which keeps the grading
logic easy to test on its own. Start with `analyzeCard()` in `js/analysis/grading.js`.

## Deploy (GitHub Pages)

1. Put the contents of this folder at the **root** of the repository (or in `/docs`).
2. Repo **Settings → Pages** → deploy from the branch and folder that contain `index.html`.
3. Keep `.nojekyll` in that folder.
