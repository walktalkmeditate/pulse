# pulse Stage 3b-1: Open — design

Status: approved in conversation on 2026-12-17. Parent spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (sections 2, 3 and 6). The seal's rules are in `docs/superpowers/specs/2026-12-17-pulse-stage-3a-seal-and-corona-design.md`.

## 1. What this stage delivers

`pulse open` shows every recorded sit in the browser, each with its seal and details. Stage 3 was split into 3a (scenes, done), 3b (dashboard) and 3c (export and import); 3b is split again:

- **3b-1 Open (this spec):** `pulse-wasm`, the web app's foundation, `pulse open` with its token and Host checks, the sit page's cover with the note as a legend, details, downloads (PNG, PNG with words, plotter SVG, hanko, session file) and delete, and the history page's seal wall.
- **3b-2 Read closely (later):** hover a dash and click a ring, the ink scroll, braid, Poincaré cloud, over-the-weeks lines, practice portraits and practice seals.

**Success:** `pulse open --simulated` lists every simulated sit on a season-tinted seal wall, opens each sit's page with its seal, legend, meta line, note and details, downloads all five files, and moves a sit to the trash and back.

## 2. The core

### SVG output (`svg.rs`)

One renderer turns a `Seal` into SVG for the page, the plotter, and the hanko. It draws the same `Drawing` the terminal rasterizes, including the wobble, so the seal is the same picture everywhere.

**Wobble.** `displacement(wobble, point)` moves from `raster.rs` to `Wobble::displacement` in `draw.rs`, unchanged. The rasterizer gives the pixel at `u` the ink found at `u + d(u)`, so a shape point `s` appears where `u + d(u) = s`. The SVG places each point at `u = s − d(s − d(s))`, two fixed-point steps, which is within 0.0001 units of the exact answer for the seal's 0.004 wobble.

**Shapes.**
- Arcs become polylines: `ceil(|end − start| · radius / 0.004)` segments, at least 2, each point moved as above. Full circles are one closed path.
- Lines are split every 0.004 units, so the wobble bends them as it does in the terminal.
- Dots become `<circle>` elements at their moved centers.
- Bands (not used by seals) become an even-odd annulus path with the band's alpha as fill opacity.
- Strokes use `stroke-linecap="round"` and `stroke-linejoin="round"`, matching the rasterizer's round ends. Stroke width is the shape's width; stroke opacity is its alpha.
- Coordinates are written with 4 decimal places.

**`svg::seal(seal, theme) -> String`** is the page's seal, for the cover and the wall tiles: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.06 -0.06 1.12 1.12">`, ink from `practice_ink(practice, theme)`, no background and no text. The margin leaves room for the legend. The page sizes the element and adds the legend.

**`svg::plotter(seal) -> String`** is plotter-ready line art.
- Size `width="150mm" height="150mm"`, the seal's unit square mapped to 150 mm, pen width 0.3 mm, all strokes black at full opacity, `fill="none"`.
- Two Inkscape layers (`inkscape:groupmode="layer"`): `marks` (rim, dashes, heart arcs, settling line, dots) and `guides` (guide rings), so the guides can be plotted with a finer or lighter pen.
- A mark of width `w` is drawn as `max(1, round(w / pen))` passes, offset radially (arcs) or sideways (lines) by one pen width and centered on the mark. Guides are one pass.
- A dot is filled with concentric circles one pen width apart, from its radius down to half a pen width.
- The wobble applies, as on the page.

**`svg::hanko(seal) -> String`** is a one-color stamp.
- Vermilion `#C8372D` (`palette::HANKO`), every stroke at full opacity, transparent background, `viewBox="-0.02 -0.02 1.04 1.04"`.
- Guide rings are dropped. The rim is drawn at 2.6× its width and the settling line at 1.4×.
- A light ink grain: an SVG filter (`feTurbulence` fractal noise, base frequency 90, 3 octaves, seeded from the seal's wobble seed, thresholded through `feColorMatrix` so about one tenth of the ink drops out in fine specks), applied to the whole stamp. Each sit's stamp has its own grain.

### The legend

`Seal::legend() -> Legend { radius, start, sweep }` says where the note runs on the cover: radius 0.494, just outside the settling line's reach of 0.485; `start = start_angle + START_GAP`, just after the hour-hand gap; `sweep = TAU − 2 · START_GAP`, one full turn less the gap. The text runs clockwise, so its glyphs stand outward from the circle. The page sets it (section 4); the rule lives here so any later front end uses the same one.

### Serializable seals

`Seal` and its parts (`Mark`, `Span`, `Caption`, `Stroke`, `Wobble`) derive `Serialize` and `Deserialize` with camelCase names, as the session file does. `Wobble.seed` serializes as a decimal string, because JSON numbers lose precision above 2^53.

### Details rows

`analysis::summary::rows(&Summary) -> Vec<Row { label, value, explanation }>` holds the words now built in the CLI's `report::details`: the same labels, values and plain explanations, in the same order. `pulse summary` formats these rows into its columns, and its output does not change. The sit page shows the same rows. The CLI keeps the header line, the quoted note and date formatting.

### The index carries seals

Each `index.json` entry gains `seal`: the sit's `Seal`, built once from the session when the entry is made. `ANALYSIS_VERSION` becomes 2, so existing indexes rebuild themselves once; 3a's ring change is a reason to rebuild anyway. A seal is about 5–30 KB of JSON, so an index of 500 sits is a few megabytes, which is acceptable for a local folder.

## 3. `pulse-wasm`

`crates/pulse-wasm`, a workspace member with `crate-type = ["cdylib", "rlib"]` so native tests can drive it, as in meditate-cli.

- `wasm-bindgen = "=0.2.130"`, the version the workspace lockfile already resolves through the CLI's dependencies; one lockfile can't hold an older one. The matching `wasm-bindgen-cli` is installed into `target/tools` (`cargo install wasm-bindgen-cli --version 0.2.130 --locked --root target/tools`), so other projects' global installs are untouched.
- `web/scripts/build-wasm.sh` checks that `target/tools/bin/wasm-bindgen` matches the pin (and prints that install command if not), builds with `strip` turned off (wasm-bindgen needs the wasm's feature section; the CLI's release profile strips), runs `wasm-bindgen --target web` into `web/src/wasm/` (git-ignored), then `wasm-opt -Oz` when available.
- Functions take and return strings, with errors as `JsError` messages:
  - `open_sit(session_json) -> String`: validate the session, analyze it, and return `{ summary, rows, seal, legend }` as JSON.
  - `seal_svg(seal_json, theme) -> String`, with `theme` `"light"` or `"dark"`.
  - `plotter_svg(seal_json) -> String` and `hanko_svg(seal_json) -> String`.

## 4. The web app

`web/`: Vite, TypeScript and Vitest with no framework, as in meditate-cli and pilgrim-viewer. `npm run build` builds the WASM, type-checks and writes `web/dist/`.

### Token and routes

- `pulse open` opens `http://127.0.0.1:<port>/#token=<token>`. On boot the app moves the token into `localStorage`, replaces the hash with `#/`, and sends it as `X-Pulse-Token` on every API call. `localStorage` rather than `sessionStorage`, because a tile opened in a new tab starts with empty session storage; each launch has its own random port and so its own origin, so a stored token never outlives its launch's origin.
- Routes are in the hash: `#/` is the seal wall, `#/sit/<file>` a sit page.
- One `SessionStore` interface: `list()`, `get(file)`, `trash(file)`, `restore(name)`. 3b-1 implements `FolderStore` over the API; Stage 4 adds `BrowserStore`.

### The seal wall (`#/`)

- Sits are grouped by month, newest first, using each sit's own local date from `startedAt` (the recorded wall-clock time, never converted to the viewer's zone). No calendar grid: it would show the days without a sit, like a streak chart.
- Tiles fill the width (`grid-template-columns: repeat(auto-fill, minmax(120px, 1fr))`). Each tile is the seal (`seal_svg`) on season-tinted paper, with "Thu 17 · 6:40 am" under it. Hover or focus shows "zazen · 20 min"; a click or Enter opens the sit.
- **Seasons.** The paper tint blends between four season tints by the sit's day of year, so the wall drifts slowly through the year. Season centers in the northern hemisphere: winter 15 January, spring 15 April, summer 15 July, autumn 15 October; the tint is the linear blend of the two nearest centers. In the southern hemisphere the centers move by half a year.

  | Season | Light | Dark |
  |---|---|---|
  | Winter | `#ECEEEE` | `#151B25` |
  | Spring | `#EEF1E6` | `#141D19` |
  | Summer | `#F5EFE0` | `#1E1C15` |
  | Autumn | `#F3E9DE` | `#201914` |

- **Hemisphere.** Guessed in the browser from `Intl.DateTimeFormat().resolvedOptions().timeZone`: southern when the zone starts with `Australia/`, `Antarctica/`, `America/Argentina/`, or is one of `America/Santiago`, `America/Sao_Paulo`, `America/Montevideo`, `America/Asuncion`, `America/La_Paz`, `America/Lima`, `Africa/Johannesburg`, `Africa/Maputo`, `Africa/Windhoek`, `Africa/Harare`, `Africa/Lusaka`, `Indian/Mauritius`, `Indian/Reunion`, `Pacific/Auckland`, `Pacific/Chatham`, `Pacific/Fiji`, `Pacific/Tongatapu`; northern otherwise. The guess is never stored or sent. A toggle in the page footer flips it and is remembered in `localStorage`.
- Files that couldn't be read are listed quietly at the foot of the wall with their reasons. With no sits, the wall says "No sits yet. Record one with `pulse sit`."

### The sit page (`#/sit/<file>`)

One column, at most 640 px wide.

1. **Cover.** The seal (`seal_svg`) with the note as its legend. TypeScript lays the legend out with the real font: Cormorant Garamond italic at 0.026 seal units, ink at 85% opacity, along an SVG `textPath` on the legend circle from `start` through `sweep`. Text is measured with a canvas in the loaded font; a note longer than the sweep at that size is cut at the last whole character that fits with "…". No note, no legend.
2. **Meta line,** in small capitals (Lato): "Thursday 17 December 2026 · 6:40 am · zazen · 20 min", in the sit's own local time; "<1 min" for sits under a minute.
3. **The note,** in full, in Cormorant Garamond italic.
4. **Details,** a collapsed `<details>` element: the core's rows, each value with its plain explanation.
5. **Keep:** five downloads and "delete this sit…".

### Downloads

File names are `pulse-<yyyy-mm-dd>-<hhmm>-<practice>-<kind>.<ext>` from the sit's local start time, for example `pulse-2026-12-17-0640-zazen-hanko.png`.

| Download | Kind | What it is |
|---|---|---|
| Seal as PNG | `seal` | 2048 × 2048, the seal on the current theme's paper. |
| With its words | `words` | 2048 × 2560 on the theme's paper: the cover with its legend, then the meta line and the note, drawn on a canvas with the loaded fonts. |
| Plotter SVG | `plotter` | `plotter_svg`, as is. |
| Hanko | `hanko` | 1024 × 1024 PNG, transparent, from `hanko_svg`. |
| Session file | — | The sit's `.pulse.json` file, under its own name. |

PNGs are drawn by loading the SVG as an image from a `blob:` URL into a canvas.

### Delete

"delete this sit…" calls `trash(file)`, returns to the wall without the sit, and shows "moved to trash · undo" for 8 seconds. Undo calls `restore(name)` and the tile returns. Nothing is ever erased: the trash is a folder the user empties.

### Look

- Cormorant Garamond and Lato from `@fontsource/cormorant-garamond` and `@fontsource/lato`, bundled, so nothing loads from a font CDN.
- Paper `#F3F1EB` (light) and `#12161D` (dark), ink by practice from the core palette. Light or dark follows `prefers-color-scheme`; a ◐ toggle overrides it and is remembered in `localStorage`.
- Under `prefers-reduced-motion` nothing animates (the toast and hover states change without transitions).
- Responsive: phones get the same single-column sit page and a narrower wall.

## 5. `pulse open`

**Command:** `pulse open [--simulated] [--no-browser]`.

1. Refresh the index, building seals for new or changed sits. When more than 5 sits need building, print one line: "reading 42 sits…".
2. Bind `127.0.0.1:0`.
3. Print `pulse is open at http://127.0.0.1:<port>/#token=<token> · ctrl-c to close`.
4. Open the browser with the `webbrowser` crate unless `--no-browser`. If opening fails, print "couldn't open a browser; open the address above".
5. Serve until Ctrl-C, then shut down gracefully.

**Security.**
- Bound to `127.0.0.1` only, on a random free port.
- The token is 32 bytes from the OS's random source (`getrandom`), hex-encoded, new for each launch. Every `/api/` request must carry it in `X-Pulse-Token`; a missing or wrong token gets 401. Tokens are compared in constant time. Because the header is custom, a cross-site page can't send it without a CORS preflight, which the server never grants. Static files need no token; they are the same public files as the website.
- Every request, static files included, must have a `Host` header of exactly `127.0.0.1:<port>` or `localhost:<port>`; anything else, or none, gets 403. This blocks DNS rebinding.
- No CORS headers on any response.
- Every response carries `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. API responses add `Cache-Control: no-store`.

**API** (JSON unless noted):

| Request | Response |
|---|---|
| `GET /api/sits` | `{ sits: [{ file, summary, seal }], problems: [string] }`, newest first. Refreshes the index on each call, so a sit recorded while the page is open appears on reload. |
| `GET /api/sits/<file>` | The session file's bytes (`application/json`). `<file>` must be a name in the current listing; anything else, including any name containing `/`, `\` or `..`, gets 404. |
| `POST /api/sits/<file>/trash` | Moves `sits/<file>` to `trash/<file>` (the `trash` folder sits beside `sits`, created when needed). If the trash already holds that name, the moved file gets a unique name. Returns `{ trashed: <name> }`. |
| `POST /api/trash/<name>/restore` | Moves `trash/<name>` back into `sits/`, under a unique name if one is taken. `<name>` must be a file currently in `trash/`, under the same name rules as above. Returns `{ restored: <file> }`. |

**Assets.** `rust-embed` with `#[folder = "web/dist/"]` and `#[allow_missing = true]`. `/` serves `index.html`; other paths serve the matching asset with its MIME type (`.wasm` as `application/wasm`); anything else is 404. Release builds embed `web/dist` at compile time, so a build script tells cargo to rerun them whenever `web/dist` changes; building the web app and then pulse picks up the new dashboard. If the binary holds no assets, `pulse open` exits with "this pulse was built without its dashboard. Build it with `npm run build` in web/, then rebuild pulse."

**New dependencies:** `axum`, `rust-embed`, `webbrowser`, `getrandom`; `tower` and `http-body-util` for tests.

## 6. Errors

| Situation | What the person sees |
|---|---|
| A sit file can't be read, or is from a newer pulse | Listed at the foot of the wall with its reason. Opened directly, its page gives the reason and a link back to the wall. |
| The page's token is refused (an old tab after `pulse open` restarted) | "This page's key no longer works. Run `pulse open` again." |
| `pulse open` has stopped | "pulse open has closed. Run it again to keep looking." |
| Moving to or from the trash fails | The sit stays where it was, and the page says why. |
| The browser won't open | The address is already printed; the terminal says to open it by hand. |
| The port can't be bound | `pulse open` exits with the reason. |

## 7. Testing

Test-first, as in every stage.

- **Core.**
  - The seal SVG's points match `Wobble` applied to the core's shapes, with the same widths, opacities and colors ("seal SVG matches the core drawing").
  - A rasterized seal and its SVG's points agree: every SVG polyline point lies on ink in the rasterized drawing.
  - Plotter passes follow mark width, both layers exist, and every stroke is black, unfilled and at full opacity.
  - The hanko is vermilion only, at full opacity, without guide rings, and its grain seed follows the sit.
  - The legend starts just after the gap, outside the settling line.
  - Seals round-trip through JSON, including a wobble seed above 2^53.
  - `rows` keeps `pulse summary`'s output unchanged.
- **Index.** A version-1 index is rebuilt; entries carry seals.
- **Server** (axum `oneshot`, no port).
  - Missing and wrong tokens get 401.
  - Foreign Host headers get 403: another name, another port, no header, and `localhost.evil.com:<port>`.
  - Unknown file names and traversal attempts (`..`, `%2e%2e`, `a/b`, `a\b`) get 404.
  - Trash and restore move files and keep both on name collisions.
  - No response has `Access-Control-*` headers; the CSP and `nosniff` are present.
  - A binary without assets says so.
- **`pulse-wasm`** (native). `open_sit` on a simulated session returns a summary, rows, a seal and a legend; broken JSON gives a clear error.
- **Web** (Vitest).
  - Month grouping by the sit's local date.
  - Season tints and the hemisphere guess.
  - Legend fitting with a stand-in measurer.
  - Token capture, hash cleanup, and the header on every `FolderStore` call.
  - Download names.
  - Trash with undo.
- **By eye.** `pulse open --simulated` screenshotted in headless Chrome at desktop and phone widths, light and dark.

## 8. Not in 3b-1

- Everything in 3b-2.
- `BrowserStore` and deploying pulse.pilgrimapp.org (Stage 4).
- Export and import (3c).
- Sample sits (Stage 5).
- Emptying the trash from the page; the user empties the folder.
- Shipping the built dashboard inside the crates.io package (Stage 5's release pipeline builds `web/dist` before publishing).

## 9. Decisions made in conversation

- 3b split into 3b-1 Open and 3b-2 Read closely.
- The note is a legend from the hour-hand gap, outside the settling line, at one size, up to one turn (option A, refined).
- The hanko is red marks (shubun) with a light grain.
- The plotter SVG keeps weight as extra pen passes and puts the guide rings on their own layer.
- The wall's paper is tinted by season, with the hemisphere guessed from the browser's time zone and a toggle.
- The sit page and wall layouts as mocked up, with details collapsed.
- Delete moves the sit to a trash folder, with undo.
- Approach A: the core draws, the page arranges.
