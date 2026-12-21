# pulse Stage 4a: Keep — design

Status: approved in conversation on 2026-12-20. Parent spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (sections 2 "Dashboard", 3 "Where sits live" and "Export and import", 6 "First visit", 9 "Shipping"). Builds on `docs/superpowers/specs/2026-12-17-pulse-stage-3c-export-import-design.md`, whose rules this stage carries into the browser.

## 1. What this stage delivers

Stage 4 is split in two. 4a, "Keep", lets the web app hold sits in the browser. 4b, "Record", adds recording over Web Bluetooth. pulse.pilgrimapp.org goes live after 4b.

- **Browser storage:** `BrowserStore`, the second `SessionStore`, keeps sits in IndexedDB. It does everything `FolderStore` does: listing, opening, trash with undo, export and import.
- **Zips in the browser:** export and import with the 3c rules, written in TypeScript on the browser's own Deflate.
- **First visit:** what a visitor with no sits sees on the website: an example seal, one sentence, and the way in.
- **The seal key:** how to read a seal, written once and shown on the first visit and on every sit page.
- **The hosted site, ready but not live:** a content policy that works without server headers, a Pages workflow started by hand, a CI job for the web, and the launch steps written down.

**Success:** sits exported by `pulse export` from folder A, imported into the built site served by a plain static server, exported from the site, and imported by `pulse import` into folder B leave A and B holding the same sits, byte for byte. The first visit and the seal key read correctly in light and dark.

## 2. Decisions

- **Split (option "keep, then record"):** storage and the hosted site first, recording second, so recording has somewhere to save and each half leaves something usable.
- **Launch after 4b:** 4a builds and checks everything the site needs, but going live waits until the site can record, so a first visitor sees the whole idea.
- **Zips (option "browser Deflate + small TypeScript zip"):** no new runtime dependency. `CompressionStream` and `DecompressionStream` with `deflate-raw` do the compression; about 250 lines of TypeScript read and write the zip container. Entries are read one at a time with `File.slice`, and exports are built from Blob parts, so a large library never sits in memory at once.
- **First visit (option A, "one seal"),** plus a "How to read a seal" key that also appears on every sit page.

## 3. Which store

The page uses `FolderStore` wherever `pulse open` serves it, and `BrowserStore` anywhere else. It tells by one call at boot, `GET /api/sits` without the key, which only `pulse open` answers with 401. Under `pulse open` a page without its key says "This page's key no longer works. Run `pulse open` again.", as in 3b; elsewhere a `#token=` in the address is ignored. A browser that blocks site data still reads the key from the address. The page knows which store it has, because the first visit, the persistence request and the empty-wall message differ.

## 4. Browser storage

### The database

One IndexedDB database, `pulse`, version 1, with three object stores:

| Store | Key | Holds |
|---|---|---|
| `sits` | file name | the sit's id and its file's exact bytes as a Blob; a unique index on `id` |
| `summaries` | file name | what the wall and practice pages need: summary, seal and 20-minute curve |
| `trash` | name in the trash | the same record as `sits`, under a name unique in the trash |

- **File names** are the ones the CLI would give the sit (`file_name(started_at, practice)`, with `-2`, `-3`… if taken). Routes, downloads and exports therefore look the same on both sides.
- **Bytes are kept exactly,** never re-serialized, as the CLI keeps them.
- **A sit and its summary are written in one transaction,** so a sit never appears without one, and a half-written sit never appears.
- **The unique index on `id`** means a sit can't be stored twice, even when two tabs import the same zip at the same moment.
- **Upgrades:** each connection closes itself when another tab opens a newer version of the database, so an open tab never holds an update back; stores are made only on the first open.

### Listing

- `list()` reads every summary and answers the same `Listing` as `pulse open`: sits newest first by start time, and `problems` for any sit that can't be read, as `<file>: <reason>`.
- A summary is rebuilt from its sit when it is missing or was made by a different analysis version, and written back. This mirrors `index.json`.

### WASM

pulse-wasm gains three calls:

- **`readSit(json)`** checks a session file and returns its `id`, its file name (`file_name(started_at, practice)`), and its summary, seal and curve; or fails with the core's own reason ("made by a newer pulse; update to open it", and so on).
- **`analysisVersion()`** returns the version summaries are checked against.
- **`exampleSeal()`** returns the seal of one fixed simulated sit, for the first visit. The page draws it with the existing `sealSvg` in its theme.

The summary, seal and curve come from one core function that the CLI's index also uses (today the CLI builds them itself in `index.rs`), so the browser and the CLI can't drift.

### Trash

- Deleting moves a sit from `sits` to `trash` under a name unique in the trash, and drops its summary. The undo toast works as now.
- Restoring moves it back under a name unique in `sits`; its summary is rebuilt the next time the sits are listed.
- Nothing is erased automatically, and there is no way to empty the trash in 4a, as in the CLI.
- A sit in the trash doesn't count as present when importing; importing it again adds it.
- Restoring a sit whose id has since been imported again says "That sit is already here." and leaves the trash copy where it is.

### Persistent storage

- Whenever sits are added and the browser's storage isn't yet persistent (`navigator.storage.persisted()`), the page asks for it (`navigator.storage.persist()`).
- If the browser says no, or can't be asked, a note stays above the wall until it is dismissed: "This browser may clear your sits when it runs short of space. Export them now and then to keep a copy. Got it". "Export them" starts the export; "Got it" dismisses it, and it never shows again in this browser.
- The note never appears with `pulse open`.

## 5. Export and import in the browser

The controls stay as 3c made them: "export all sits · import sits" at the foot of the home page, a picker for `.zip` and `.pulse.json` files, drops anywhere on the home page, dropped folders listed, files sent one at a time in the order given, the toasts, and the "Couldn't import" list. Only the store behind them changes.

### Import

Each file is its own import.

- **What a file is:** a zip when it starts with `PK\x03\x04`, otherwise a session file. Names and extensions are never trusted for this.
- **Reading a zip:**
  - The page finds the zip's directory at the end of the file, including the zip64 form, and reads entries from there; local headers give only where each entry's data starts. Zips written with data descriptors, as Finder writes them, read the same way.
  - Only entries whose name ends in `.pulse.json` are read. Folders and every other entry are ignored.
  - Entries under `__MACOSX/`, or whose last path part starts with `._`, are skipped without a word.
  - Paths inside the zip are never used.
- **Size:**
  - An entry whose stated uncompressed size is over 512 MB is refused unread as "too large to be a sit".
  - Every entry is decompressed through a limit of 512 MB + 1 byte, so one that claims less but holds more is refused the same way.
  - A session file over 512 MB is refused unread the same way.
- **Entries that can't be read** are listed with a reason, and the rest carry on:

  | Entry | Reason |
  |---|---|
  | encrypted | encrypted; pulse can’t open it |
  | compressed other than stored or Deflate | compressed in a way pulse can’t read |
  | checksum wrong, or Deflate data broken | damaged inside the zip |
  | too large | too large to be a sit |
  | not a session pulse reads | the core's own reason from `readSit` |

- **A zip that can't be opened** is listed as `<file>: not a zip pulse can open (<reason>)`, and nothing from it is added. The reasons: "its directory is missing; it may be cut short", "its directory points past its end; it may be cut short", "it is split across several files", "its directory is damaged".
- **Two passes, as in the CLI:**
  - The first pass checks every candidate and plans its name, keeping no sit in memory.
  - The second reads each planned sit again and writes it with its summary in one transaction, under its derived name with `-2`, `-3`… if taken.
  - Memory holds about one sit at a time, whatever the zip's size.
- **Duplicates:** a sit whose id is already in `sits`, or that appeared earlier in this import, is skipped and counted. One that another tab adds at the same moment trips the unique index and is counted as skipped too.
- **A full browser:** if storage runs out partway (a quota error), the sits already added stay, the import stops, and the page says so and names what was added: "This browser has no more room for sits. The import stopped after adding 2 sits (…)." Any other failure to keep a sit reads "The import stopped after adding 2 sits (…): <reason>". No half-written sit appears.
- **No 4 GB limit:** that limit exists only because `pulse open` receives uploads; the browser reads files where they are.
- **After an import,** the report, the toast, the "Couldn't import" list and the redrawn wall work exactly as in 3c. Sits added also trigger the persistence request (section 4).

### Export

- "Export all sits" builds `pulse-sits-YYYY-MM-DD.zip` (today's local date) in the page and saves it with the existing download helper.
- Entries are `sits/<name>.pulse.json` in file-name order, each the sit's exact bytes compressed with Deflate, dated 1980-01-01 00:00 as the CLI's zips are.
- The zip is assembled from Blob parts: each entry's local header, its compressed data, then the directory. Sizes and checksums are known before each header is written, so no data descriptors are needed.
- Zip64 records are written only when the archive passes 4 GB or holds more than 65,535 entries.
- The trash is never exported.
- With no sits it says "no sits to export", as `pulse open` does.

## 6. The first visit and the seal key

### First visit

When the store is the browser's and it holds no sits, the home page shows, in the dashboard's paper and type:

1. **The example seal,** large and centered, drawn from `exampleSeal()` in the page's theme, with the alt text "An example seal". Stage 6 can swap it for one of the author's sits.
2. **"Every sit leaves a seal."** in the display face.
3. **"pulse listens to a Polar H10 strap while you meditate, then draws what your heart and breath did. Nothing is scored and nothing is better than anything else."**
4. **"How to read a seal ▾"**, which unfolds the full key (below).
5. **"Import sits"**, the same picker as the home page's import; drops work as on the home page.
6. **"Recording in your terminal? Bring your sits here with `pulse export`."**
7. **"Your sits stay in this browser; nothing is uploaded."**

4b adds "Begin a sit" beside "Import sits", and the line saying recording needs a Polar H10 and Chrome or Edge.

`pulse open` with no sits keeps its message: "No sits yet. Record one with `pulse sit`."

### The seal key

One key, built in one place, shown in two:

- **First visit:** "How to read a seal ▾" unfolds every line, each beside a small drawn mark.
- **Sit page:** "How to read this seal ▾", folded, between the note and "Each ring is five minutes of the sit; choose one to look closer." It lists only the marks that sit's seal draws, read from the seal itself (its strokes, settling line and dots), so it never claims a mark the seal doesn't draw.

| Line | On the first visit | On a sit page |
|---|---|---|
| A ring for every five minutes, from the outside in. | always | always, with its own ring length and count: "A ring for every five minutes, from the outside in: nine here." |
| A dash for every in-breath; the gap after it is the out-breath. | always | when the seal draws breath dashes |
| Heavier rings where your heart beat faster. | always | when it draws dashes and heartbeats were recorded |
| No breath was recorded, so each ring is a solid line, heavier where your heart beat faster. | never | when it draws arcs of the heart |
| No full breath was recorded, so only the rings’ outlines are drawn. | never | when it draws no marks, though heartbeats were recorded |
| No heartbeat or full breath was recorded, so only the rings’ outlines are drawn. | never | when it draws no marks, and no heartbeats were recorded |
| Bold where your heart and breath moved together. | always | when some dashes are bold |
| A line where your heart settled. | always | when it has a settling line |
| A dot where you moved. | always | when it has movement dots |
| The gap is where the hour hand was when you began. The ink is your practice's color. | always | always, naming the practice: "The ink is metta's color." |

Ring length reads as words where it can ("five", "ten", "twenty", "forty"), as the ring sentence already does. The key describes; it never grades.

### Footer

Every page, in both the browser and `pulse open`, gains "pulse is not a medical device · source" beside the hemisphere switch. "source" links to `https://github.com/walktalkmeditate/pilgrim-pulse`, which works once the repository exists.

## 7. The hosted site

- **Content policy:** GitHub Pages can't send headers, so `index.html` carries a `<meta http-equiv="Content-Security-Policy">` with the policy `pulse open` sends, less `frame-ancestors` (which a `<meta>` policy can't carry): `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'`. `pulse open` keeps sending its header; the two agree.
- **Pages workflow:** `.github/workflows/pages.yml`, modeled on meditate-cli's:
  1. build the WASM with `wasm-bindgen` 0.2.130 (the version pinned in `crates/pulse-wasm/Cargo.toml`);
  2. `npm ci` and `npm run build` in `web/`;
  3. deploy `web/dist`.

  In 4a it runs only when started by hand (`workflow_dispatch`). Before launch, a deploy on every push would fail while Pages is off, and without the custom domain the site would sit under `/pilgrim-pulse/`, where its root paths break. 4b makes it run on every push to main.
- **CI:** `.github/workflows/ci.yml` gains a web job: build the WASM, then `npm ci`, the typecheck and the Vitest suite.
- **Launch steps,** written into `IMPLEMENTATION_PLAN.md` in 4a and done by the author after 4b:
  1. Create `walktalkmeditate/pilgrim-pulse` on GitHub and push.
  2. In the repository's Pages settings, set the source to GitHub Actions and the custom domain to `pulse.pilgrimapp.org`.
  3. Add a DNS CNAME from `pulse` to `walktalkmeditate.github.io`.
  4. Turn on "Enforce HTTPS".
- **No analytics,** as in the parent spec.

## 8. Errors

| Situation | What happens |
|---|---|
| IndexedDB won't open (blocked site data, a browser that refuses it), or storage can't be reached at all | "pulse can’t keep sits in this browser (<reason>). It may be blocking sites from storing data: allow it for this site, or try another browser." |
| Another tab still holds an older version of the database during an update | "pulse was updated, but another tab still has the old version open. Close it, then reload this page." |
| The website can't start (its WASM won't load, say) | "pulse couldn't start in this browser (<reason>). Reload the page, or try another browser." `pulse open` keeps its own message, which names the address it printed. |
| Storage runs out during an import | The sits already added stay; the page names them and says "This browser has no more room for sits."; no half-written sit. |
| A sit opened by address is gone | "That sit isn't here anymore.", as now. |
| Restoring a sit that was imported again meanwhile | "That sit is already here."; the trash copy stays. |
| A stored sit can't be read | Listed under "Couldn't read" on the wall as `<file>: <reason>`; the file stays. |
| A zip or entry can't be read | As in section 5: listed with its reason; the rest carry on. |
| No sits to export | "no sits to export". |
| The browser refuses persistent storage | The one-time note (section 4). |

The token and "pulse open has closed" errors never come from `BrowserStore`. Names and reasons are always text, never markup.

## 9. Testing

- **Rust:**
  - The shared summary function gives the same summary, seal and curve the CLI's index stored before.
  - `readSit`, `analysisVersion` and `exampleSeal` answer as specified; `readSit` fails with the core's reasons.
  - `pulse import` of a zip written by the browser code (a committed fixture) adds its sits byte for byte.
- **Vitest:**
  - `BrowserStore` over `fake-indexeddb` (a dev-only dependency that implements IndexedDB's transactions, unique indexes and aborts): list, get, trash, restore under unique names, restore of a sit imported again, summaries rebuilt on a new analysis version, two imports of the same zip at once adding each sit once, a quota error partway through an import.
  - The zip reader and writer: stored and Deflate entries, data descriptors, zip64, the stated and actual 512 MB limits, a wrong checksum, broken Deflate data, encryption, an unknown method, a truncated zip, a split zip, hostile names (`../../evil.pulse.json`, `/abs/x.pulse.json`, `__MACOSX/…`, `._x.pulse.json`), and a written zip reading back the same.
  - Committed fixtures, all made from simulated sits, so no real heart data: a zip made by `pulse export`; a Finder-style zip made with macOS `ditto -c -k --sequesterRsrc --keepParent`; a zip64 zip made by an outside tool.
  - The persistence request and its one-time note.
  - The first visit, and the seal key's lines for a breath sit, a heart-only sit, a sit with no heart data, one that never settled, and one with no movements.
  - The store choice: a token means `FolderStore`, no token means `BrowserStore`.
- **Round trip:** `pulse export` of simulated sits from folder A, imported into the built site served by `vite preview`, exported from the site, imported by `pulse import` into folder B: A and B hold the same sits, byte for byte.
- **By eye, in headless Chrome against the built site:** the first visit in light and dark with the key unfolded; an import that includes a broken file; the wall; a sit page with its key; delete and undo; export; the persistence note (headless Chrome refuses persistence).

**Review focus:** zips from tools other than pulse; very large zips and lying sizes; two tabs at once; a browser that runs out of room or refuses storage; a sit page key that claims a mark the seal doesn't have.

## 10. Not in 4a

- Recording, journals and crash recovery, the unsupported-browser note, fullscreen and wake lock, scenes on canvas, the bell (4b).
- Going live (after 4b), and switching the Pages workflow to run on push.
- Sample sits (Stage 6).
- Working offline or installing as an app: not in the parent spec; it may come up in 4b, where recording on Android would benefit.
- Emptying the trash.
