# pulse Stage 4b: Record — design

Status: approved in conversation on 2026-12-20. Parent spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (sections 2 "Transports", 3 "Crash safety", 5 "The sit", 7 "Error handling", 9 "Shipping"). Builds on `docs/superpowers/specs/2026-12-20-pulse-stage-4a-keep-design.md` (the browser store, the first visit) and the CLI's sit (`src/sit.rs`, Stages 1 and 3a).

## 1. What this stage delivers

A whole sit in the browser, as `pulse sit` does it in the terminal, and then the launch of pulse.pilgrimapp.org.

- **Recording** over Web Bluetooth in Chrome and Edge, on desktop and Android, with the core's own sit engine, analysis and scenes.
- **A simulated strap** for anyone without an H10, in any browser; its sits aren't kept.
- **Both scenes on canvas,** Corona and Darkroom, with their reveals; the CLI's bowl bell through Web Audio; fullscreen and a wake lock during the sit.
- **Crash safety:** the sit is journaled into IndexedDB every two seconds, and an unfinished sit is offered for recovery on the next visit.
- **The way in:** "Begin a sit" on the home page and the first visit, a setup page that remembers your last sit, and a plain note in browsers that can't record.
- **The launch:** the Pages workflow runs on every push; the author's launch steps follow the merge.

**Success:** a sit recorded in desktop Chrome and in Android Chrome saves, survives a closed tab mid-sit by recovering on the next visit, and exports a file `pulse import` reads. A simulated sit plays through both scenes, its bell, reveal and note, in headless Chrome, and leaves nothing behind.

## 2. Decisions

- **One stage,** launch at the end (both scenes come from the core as drawings, so there is no clean seam between them).
- **A simulated strap for visitors:** offered next to "Connect the strap"; its sits are never kept.
- **Setup (option C, "your last sit, again"):** one line with the last choices and one button; "change" opens all the choices; a very first sit shows them open.
- **During the sit:** Esc only leaves fullscreen; any key or tap shows the time and "end the sit" for three seconds, and ending takes that second step; phones are told once to keep the page open.

## 3. A live sit in the core

The CLI's sit loop mixes pure decisions with input and output. The pure part moves into the core as `pulse_core::live::LiveSit`, so the browser drives exactly the CLI's sit and Rust tests can play whole sits with the simulator.

- **It takes** a setup (sit id, practice, planned minutes, scene, whether the strap has PMD, who recorded it, the device) and then, one at a time, the engine's inputs (`Input`: heart-rate, PMD control and PMD data bytes, disconnected, reconnected, enter, quit, tick), each with the monotonic time in seconds and the local wall-clock time as RFC 3339.
- **It answers** with what to do: PMD commands to send; journal lines to keep, in the CLI's JSON-lines journal format (a header, then entries); the opening and closing bells; that the sit has ended (with its end time, and whether it ended early); and log lines.
- **It keeps** the engine's phase and elapsed time, the analyzer and the scene state, feeding them as `src/sit.rs` does: heart-rate and accelerometer entries through the analyzer into the scene, a disconnection into the scene, bells into the scene, each raw beat into the scene.
- **It draws** the current frame (`SceneState::frame`) and, once the sit is assembled, its reveal (`SceneState::reveal`).
- The CLI keeps its own loop for now; it can move onto `LiveSit` later.

pulse-wasm gains:

- **`LiveSit`** as a class, with the same calls.
- **`Simulator`** as a class: seeded, `advance(until)` gives the packets due by then, `answer(command)` gives the control-point response, as `src/simulated.rs` uses it.
- **`assembleJournal(text, endedAt, note)`**: a finished or unfinished journal becomes a session file ending at `endedAt`, with the CLI's `parse_journal` and `assemble`. A sit cut short ends at its start plus its last entry's time, as the CLI's recovery does.
- **Frames as strokes:** a drawing becomes a list of strokes, each `{ d, width, alpha, fill, band }` with `d` the SVG path data `svg::shapes` already makes (wobble included), so the canvas and the SVG seals draw identical marks. Corona's band is the one shape drawn as the CLI's rasterizer draws it rather than as an SVG fill: it has no path, only its inner and outer radii, and glows between them, strongest midway and fading to both edges along the same smoothstep.

## 4. The page's parts

- **The strap.** One interface for the sit: its name, firmware and whether it has PMD; a stream of packets (heart rate, PMD control, PMD data); sending a command; disconnected and reconnected; closing.
  - **Real:** Web Bluetooth. `requestDevice` filters for the heart-rate service and asks for the PMD service and Device Information as optional; heart-rate notifications from `0x2A37`; PMD control indications and data notifications; commands written with a response; the firmware read from `0x2A26` when present. A strap without PMD records heartbeats only.
  - **Simulated:** the core's simulator, advanced every 100 ms against the clock, as `pulse sit --simulate` does.
- **The painter.** Frames are drawn on a canvas sized to the screen and its pixel ratio, in the dark paper and the practice's ink, as the CLI's sit screen is. Strokes become `Path2D`s; a band becomes a radial gradient. Frames are drawn at up to 30 a second: a mid-sit Corona frame (about 200 strokes) costs about 2 ms in the core, so the whole frame is redrawn each time; the seal so far keeps growing through its open in-breath, so nothing is cached. Darkroom's faint dot glows with each beat, as in the CLI (on by default). Under `prefers-reduced-motion`, the scene uses the core's reduced motion, as the CLI does.
- **The bell.** The CLI's bowl: the same five partials, decays and attack, made with Web Audio oscillators and gains. The audio is unlocked by the click on Begin. "none" rings nothing. The heart bell stays in Stage 5.
- **Journals.** The database's version 2 adds a `journals` store. A sit's lines are kept in chunks, flushed every two seconds (the CLI's `FLUSH_EVERY_SECS`), each chunk its own record, so nothing written is rewritten; lines the browser refuses are kept with the next flush. At the end the chunks become one text, `assembleJournal` makes the session file, the shelf keeps it, and only then is the journal deleted.
- **The clock.** The sit advances its clock on every packet (about once a second) as well as on a 50 ms timer (the CLI's `TICK`), so a timed sit's closing bell stays on time when the browser slows the timers of a hidden tab.

## 5. The pages and the flow

### Where a sit begins

- **Home page:** "Begin a sit", above the practice seals.
- **First visit:** "Begin a sit" beside "Import sits", and under them "Recording needs a Polar H10 and Chrome or Edge."
- Both appear only with the browser store. `pulse open` shows neither: its sits are recorded by `pulse sit`, and a sit recorded on its page would have nowhere to go.

### Begin a sit (`#/begin`)

- **The line:** "zazen · 20 min", then "corona · bowl · change", then **Connect the strap**, then "or try it with a simulated strap".
- **"change"** opens four rows: practice (breath, zazen, metta, body scan, open awareness, and "other…", which takes a name, kept among your practices from then on); length (open, 10, 20, 30, 45, 60, "other…" in minutes); scene (corona, darkroom); bell (bowl, none). A very first sit shows the rows open.
- **Remembered** in this browser: the last practice, length, scene and bell, and your own practices. A simulated sit never changes them.
- **The hint:** "Wet the strap's electrodes and put it on first; it wakes on skin contact. Close Polar Beat or a watch that may be holding it."
- **A browser without Web Bluetooth:** "Recording needs Chrome or Edge on a computer or Android, and a Polar H10. Everything else works here, and so does a simulated sit." Connect is gone; the simulated strap stays.
- **Bluetooth off or missing** (the browser reports it unavailable): "Bluetooth is off or missing on this device." instead of the picker.

### The sit (on `#/begin`, so a reload or a reopened tab comes back to Begin a sit)

1. **Connect.** The browser's picker opens on the click. Cancelling it returns to Begin a sit without a word. While the strap connects, Begin a sit says "Connecting to the strap…" and both ways in wait; only one sit runs at a time.
2. **Listening:** the faint boundary and "listening for your heart…"; after 15 seconds without contact, "no skin contact yet. wet the strap's electrodes and wait a moment." Then "waking the strap's sensors…". If they don't start: "the strap didn't start breath sensing." (or ECG, or both), with **Continue** and **Stop**.
3. **Arrival:** "zazen · 20 min" (with " · heartbeats only", " · no breath sensing" or " · no ECG" as in the CLI) and **Begin**, or Enter. On a touch screen, a line: "Keep this page open; the screen will stay on." A simulated sit adds " · simulated".
4. **Begin** rings the opening bell, enters fullscreen and takes one screen wake lock, taken again if the page becomes visible again; a lock that arrives once the screen is let go is let go too.
5. **Sitting:** the scene only. Any key or tap shows, in a corner, the elapsed time and "end the sit" for three seconds, fading in and out in place. Ending takes clicking "end the sit", or Enter or q while it shows (q, as in the terminal; the first q shows the corner). Before the sit begins, wherever **Stop** is offered, q stops. Esc leaves fullscreen (the browser's own) and the sit carries on. Enter on a focused button (Begin, Continue, Stop, "end the sit") is that button's alone.
6. **The end:** the timer's closing bell, or "end the sit" (recorded as ended early). The scene plays its reveal; a key or tap skips to its end. Fullscreen and the wake lock end.
7. **The note:** the seal, its caption, and "A word about this sit?" with a text field, **Save** and **Skip**; Enter saves, Esc skips (saves without a note). "Enter to save · Esc to skip" shows only where there are keys, not on a touch screen.
8. **Saved:** the new sit's own page.

**A simulated sit** runs the same flow, writes no journal, and ends after its reveal with "This was a simulated sit; it isn't kept.", **seal as PNG**, **Begin a sit**, and **← all sits**.

**What a sit records:** `recordedBy` is `"pulse 0.1.0 (web)"`; the device comes from the strap's advertised name and firmware, as the CLI makes it; the scene is the chosen one.

## 6. Keeping a sit safe

- **Disconnects:** the scene keeps moving gently and pulse reconnects in the background (one reconnect at a time, each packet heard once), trying after 1, 2, 4 and 8 seconds and then every 10 seconds until it connects (with PMD again, for a strap that had it) or the sit ends; the engine records the events and restarts the PMD streams, as in the CLI. Lost contact is recorded the same way. Nothing appears on screen.
- **A hidden page:** recording and journaling continue while the browser keeps the page running; drawing pauses on its own.
- **Two tabs:** the tab that is sitting holds a Web Lock named for the sit. A journal whose lock is held belongs to a sit in progress and is never offered for recovery.
- **Recovery:** on the home page and on Begin a sit (where a tab reopened after a crash comes back), each unfinished journal whose lock is free brings a note at the top: "An unfinished zazen sit from Thursday 17 December, 6:40 am. Recover it · Discard". Recover assembles it (ending at its last entry), keeps it, and says "Recovered the zazen sit from 6:40 am." Discard deletes the journal; leaving it keeps the note for next time. A journal that can't be read says so, with Discard.
- **A save that fails** (a full browser): the sit is offered at once as a session-file download, and its journal stays, to recover next time. If the journal couldn't keep every line either, the page says to import the downloaded file instead, and the short journal goes, so it can't come back as a shorter copy of the same sit.
- **Before the sit,** problems are said plainly: no Web Bluetooth, Bluetooth off, a strap that won't connect, or connects and won't start sending ("Couldn't connect to Polar H10 A1B2C3D4 (…). Is it on and damp? Close Polar Beat or a watch that may be holding it." with **Try again**, back on Begin a sit with the strap let go), a device without heart rate ("That device doesn't send heart rate.", only when the service is missing; a lookup that fails is a strap that won't connect). **During the sit,** nothing appears; problems are recorded and logged to the console. A refused wake lock, fullscreen or sound changes nothing else.

## 7. Errors

| Situation | What happens |
|---|---|
| No Web Bluetooth | The note on Begin a sit; the simulated strap stays. |
| Bluetooth off or missing | "Bluetooth is off or missing on this device." |
| The picker is cancelled | Back to Begin a sit, without a word. |
| The strap won't connect, or won't start sending | "Couldn't connect to <name> (<reason>). Is it on and damp? Close Polar Beat or a watch that may be holding it." · Try again |
| A device without heart rate (the service is missing) | "That device doesn't send heart rate." |
| PMD streams don't start | The engine's own step: Continue with what's available, or Stop. |
| The strap drops or loses contact mid-sit | Recorded; reconnects in the background; nothing on screen. |
| Wake lock, fullscreen or sound refused | The sit goes on. |
| The tab closes mid-sit | The journal is offered for recovery on the next visit. |
| Saving fails | The session file is offered as a download; the journal stays (or, when it is short, goes, and the page says to import the file). |

## 8. The launch

- `.github/workflows/pages.yml` runs on every push to `main` as well as by hand.
- After the merge, the author follows the launch steps under Stage 4b in `IMPLEMENTATION_PLAN.md`: create the repository and push, set Pages' source and custom domain, add the DNS record, turn on HTTPS.

## 9. Testing

- **Rust:**
  - `LiveSit` plays whole simulated sits: the journal lines assemble into a session whose heartbeats and accelerometer frames are those the simulator sent; the opening bell comes at Begin; a timed sit ends on time with the closing bell; "quit" ends early with an `ended-early` event; a disconnect and reconnect are recorded and the scene notes them; frames have strokes; a strap without PMD records heartbeats only.
  - The WASM classes and functions answer as specified; `assembleJournal` gives the CLI's own session for the same journal; `readJournal` says whose an unfinished journal is and how far it got.
- **Vitest** (the web tests load the real WASM as an inline asset, as they load the zip fixtures):
  - The Web Bluetooth strap over a fake `navigator.bluetooth`: services, notifications, commands, the firmware, no PMD, a connection failure, a failed heart-rate lookup, cancelling the picker, and reconnecting with its backoff until PMD is back.
  - The simulated strap against a stepped clock.
  - The whole sit: a simulated strap through the page's sit code with a stepped clock into `fake-indexeddb`, from listening to saved, matching the journal; ending early; a sit with a closing bell; the clock advanced by packets when timers stall.
  - Journals and recovery: chunks flushed every two seconds; recovery of an unfinished journal; a locked journal not offered; discard; a failed save keeping the journal and offering the file.
  - The setup line and its rows, what is remembered, the unsupported note; the corner's time and "end the sit"; Enter and Esc, and Enter on a focused button; the note's Save and Skip; one wake lock; the painter's strokes on a recording 2D context; the bell's oscillators on a fake audio context.
- **By eye in headless Chrome against the built site:** a one-minute simulated sit with each scene, from Begin a sit to the reveal and the end, keys and taps, ending early; the unsupported note (with Web Bluetooth removed). With a stand-in Web Bluetooth strap sending heartbeats (simulated sits write no journal): a sit recorded, kept with a note, exported and read by `pulse import`; a reload mid-sit and its recovery from Begin a sit; a strap that connects but won't start sending.
- **By the author with the real H10:** desktop Chrome and Android Chrome: connect, a timed sit, a disconnect (strap off and on), ending early, a closed tab and its recovery, exporting and `pulse import`.

**Review focus:** a strap that drops and comes back; a hidden or backgrounded tab; two tabs at once; a full browser at the end of a sit; Android Chrome's screen and wake lock.

## 10. Not in 4b

- Wet paper, Lantern and Night sky; the heart bell; replay (Stage 5).
- Remembering a strap between sits without the picker (the browser's picker opens each time).
- Moving the CLI onto `LiveSit`.
- Working offline or installing as an app.
