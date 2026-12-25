# Still Water, Release 1: The Lake — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the website's first visit, begin page, sit screens and home with one lake the camera moves across, without losing anything a sitter relies on today.

**Architecture:** `web/src/lake/` holds pure geometry (unit tested) and drawing. `main.ts` keeps one `Lake` for the page's life and lays each route's HTML over it. `sit-flow.ts` keeps its shape and is handed lake versions of its drawer, reveal painter and `show`.

**Tech Stack:** TypeScript 7, Vite 8, Vitest 5 with jsdom, WebGL 1, Canvas 2D, pulse-core through wasm-bindgen. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-still-water-design.md`

**Reference:** `docs/superpowers/specs/2026-12-24-still-water/` is working code for every drawing in this plan. "Port" means: move that function to TypeScript with the signature given here, keep its numbers, and split it as the task says. The mockup's globals, mock controls and release 2 features (song, look, walker, heron) are not ported.

**Status:** Done. Approved and built 2026-12-24, merged to `main` and live at pulse.pilgrimapp.org the same day. Left: the author's checks in Safari, Firefox and on a phone, a real sit with the strap, and their OK to tag v0.2.0

## Global Constraints

- The branch is `still-water`. A push to `main` deploys the website, so nothing merges until Task 12 is done and the author says so.
- No new dependencies. The page's CSP doesn't change (`connect-src 'self'`, `font-src 'self'`, `img-src 'self' data: blob:`).
- Everything works under `pulse open` with no network.
- Text from sit files is set as text, never markup (`el`, never `innerHTML`; `picture` only for the core's own SVG).
- Light changes take at least 0.3 s; a heartbeat ring peaks at 30% of the ink's strength.
- With `prefers-reduced-motion`, nothing moves by itself and the camera steps.
- During a sit: at most 30 frames a second, water at half resolution, still water after two seconds of frames over 25 ms.
- Text contrast is at least 4.5:1. American English. No comments that restate code.
- Tests use the repo's `// #given // #when // #then` shape. Run web tests with `npm test` in `web/`, Rust with `cargo test --workspace --locked`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Stage files by name.

## Review Focus

1. **A strap that drops, or a stalled GPU, mid-sit:** the recording never waits for a frame. Task 9.
2. **Fullscreen and rotation during the tilt:** the canvases resize without a blank frame or a jump. Task 4.
3. **A practice named with markup, or 60 characters long:** it is text, and the sentence and labels wrap. Tasks 8 and 10.
4. **Back, reload and Escape in every state** (minute, sentence, arrival, note): each lands where the spec says, and a sit in progress is never lost silently. Tasks 5, 7 and 9.
5. **Hundreds of sits, one sit, and only unreadable sits:** the lake shows fourteen, one, or none, and the wall still lists everything. Task 10.

---

### Task 1: The example sit, whole

**Files:** Modify `crates/pulse-wasm/src/lib.rs`, `web/src/wasm.ts`, `web/src/types.ts` (`Seal` gains `weights: number[]`, which the core already sends), `web/src/main.ts`; Test `crates/pulse-wasm/src/lib.rs` tests, `web/src/example-sit.test.ts`

**Produces:** Rust `pub fn example_sit() -> Result<String, String>` returning the same JSON shape as `open`; JS `exampleSit(): Opened`. `exampleSeal` is removed.

- [ ] **Step 1: Failing Rust test**

```rust
#[test]
fn the_example_sit_opens_like_any_other_and_never_changes() {
    let first = example_sit().unwrap();
    assert_eq!(first, example_sit().unwrap());
    let opened: serde_json::Value = serde_json::from_str(&first).unwrap();
    assert_eq!(opened["summary"]["startedAt"], "2026-12-17T06:40:00+09:00");
    assert!(opened["reading"]["beats"].as_array().unwrap().len() > 1000);
}
```

- [ ] **Step 2:** `cargo test -p pulse-wasm --locked` → fails: `cannot find function example_sit`.
- [ ] **Step 3:** Build the session as `example_seal` does, then share `open`'s body: extract `fn opened(session: &Session) -> Result<String, String>` and call it from both. Expose it as `exampleSit`; delete `example_seal` and its export.
- [ ] **Step 4:** Tests pass; `npm run build:wasm`; `firstVisit` temporarily receives `sealPicture(exampleSit().seal, theme)`; `npm test` passes.
- [ ] **Step 5: Commit** "Open the example sit whole, not just its seal"

### Task 2: The camera and the rings

**Files:** Create `web/src/lake/camera.ts`, `web/src/lake/rings.ts` and their tests

**Produces:**

```ts
export interface View { pitch: number; dist: number; cx: number; cy: number; tx: number; tz: number;
  seal: number; corona: number; seals: number; dawn: number; sitter: number; minute: number }
export interface Frame { width: number; height: number; wide: boolean; focal: number }
export type Place = 'arrival' | 'bell' | 'breath' | 'settling' | 'moving' | 'inStep' | 'close' | 'gather' | 'end' | 'home' | 'choose' | 'sit' | 'note' | 'minute';
export interface ScrollMix { from: Place; to: Place; at: number }
export function frameOf(width: number, height: number): Frame;
export function viewAt(place: Place, frame: Frame): View;
export function mixViews(from: View, to: View, k: number): View;
export function between(mix: ScrollMix, frame: Frame, still: boolean): View;
export function project(view: View, frame: Frame, x: number, y: number, z: number): { x: number; y: number; depth: number };
export function onWater(view: View, frame: Frame, px: number, py: number): { x: number; z: number } | null;
export class Rings { add(x: number, z: number, kind: 'beat' | 'bell' | 'touch' | 'landing', now: number): void;
  at(now: number): Ring[]; shift(r: number, x: number, z: number): number }
```

Port `STOPS`, `project`, `onWater`, `scrolled` and the ring functions from `lake.js`. Pitch is in degrees in `View`; `cx` and `cy` are shares of the frame.

- [ ] **Step 1: Failing tests**

```ts
it('finds the point of water under a point on the screen, at every place', () => {
  // #given
  const frame = frameOf(1440, 900);
  for (const place of ['arrival', 'bell', 'breath', 'gather', 'home'] as const) {
    const view = viewAt(place, frame);
    // #when
    const seen = project(view, frame, 0.8, 0, -0.6);
    const found = onWater(view, frame, seen.x, seen.y)!;
    // #then
    expect(found.x).toBeCloseTo(0.8, 6);
    expect(found.z).toBeCloseTo(-0.6, 6);
  }
});

it('finds no water above the horizon', () => {
  const frame = frameOf(1440, 900);
  expect(onWater(viewAt('arrival', frame), frame, 700, 100)).toBeNull();
});

it('keeps the seal and its corona inside every screen, seen from above', () => {
  for (const [width, height] of [[1440, 900], [1280, 720], [820, 1180], [390, 844], [360, 740]] as const) {
    const frame = frameOf(width, height);
    const right = project(viewAt('sit', frame), frame, 1.3, 0, 0).x;
    expect(right).toBeLessThanOrEqual(width);
  }
});

it('steps between places instead of gliding when motion is reduced', () => {
  const frame = frameOf(1440, 900);
  expect(between({ from: 'arrival', to: 'bell', at: 0.4 }, frame, true)).toEqual(viewAt('arrival', frame));
  expect(between({ from: 'arrival', to: 'bell', at: 0.6 }, frame, true)).toEqual(viewAt('bell', frame));
});
```

Rings: a beat's ring is at 0.5 units after one second and gone after 5.5; the seventeenth ring drops the oldest; `shift` is zero more than half a unit from every ring; no ring's strength exceeds its kind's peak.

- [ ] **Step 2:** Run → fails: cannot resolve `./camera`. **Step 3:** Port. **Step 4:** `npm test` passes, `npm run typecheck` clean.
- [ ] **Step 5: Commit** "Add the lake's camera and the rings on its water"

### Task 3: The shore, the moon and the season

**Files:** Create `web/src/lake/ridges.ts`, `web/src/lake/moon.ts`, `web/src/lake/falling.ts` and tests; Modify `web/src/season.ts` (export `seasonOf(date, hemisphere): Season`)

**Produces:** `farShoreSvg(width: number, height: number, look: LakeLook): string`; `moonPhase(date: Date): number`; `phaseName(phase: number): string`; `moonPath(phase: number, cx: number, cy: number, r: number): string`; `LOOKS: Record<Theme, LakeLook>`; `Falling` with `step(dt, now)` and `draw(pen, view, frame)`.

- [ ] **Step 1: Failing tests:** new moon on 2026-12-09, full on 2026-12-24, first quarter on 2026-12-17; the shore's SVG is identical for the same size and theme, parses as XML, and holds no `var(` without its own `:root`; December is winter in the north and summer in the south; petals never fall in winter.
- [ ] **Steps 2–4:** Fail, port from `ink.js` and `water.js`, pass.
- [ ] **Step 5: Commit** "Draw the far shore, tonight's moon and the season"

### Task 4: The scene

**Files:** Create `web/src/lake/water.ts`, `web/src/lake/figures.ts`, `web/src/lake/seal-on-water.ts`, `web/src/lake/budget.ts`, `web/src/lake/lake.ts`; Test `budget.test.ts`, `seal-on-water.test.ts`, `lake.test.ts`

**Produces:** the spec's `Lake` interface; `createLake(deps: { clock: Clock; reduced: boolean; frames: (draw: () => void) => () => void }): Lake`; `Budget` with `frame(ms: number): 'full' | 'still'`; `sealShapes(opened: Opened, until: number): Dash[]`.

- [ ] **Step 1: Failing tests**
  - `Budget`: frames of 26 ms for two seconds give `'still'`; one slow frame among fast ones doesn't; it never returns to `'full'` during the same sit.
  - `sealShapes`: at 290 s only the first ring has dashes; the dash under way is cut at `until`; the settling line appears only after it.
  - `lake.test.ts`, with a recording 2D context and `getContext('webgl')` returning null: `go` resolves when the camera arrives; a second `go` before that resolves the first and starts from where the camera is; with `reduced` it arrives at once; `destroy` stops the frames; `beat` adds a ring only while someone is on the stone.
- [ ] **Step 2:** Fail. **Step 3:** Port `water.js`'s shader unchanged, `figures.js` (`place`, `sitter`, `slab`), and the frame loop. Handle `webglcontextlost` and `webglcontextrestored`. On resize, keep the last shore picture until the new one is painted. Without WebGL, paint the shore and its mirror image on the lower canvas once per resize or theme.
- [ ] **Step 4:** Tests pass. Add `scripts/shoot.ts`, a headless Chrome capture of a route at given sizes and themes, from the session's capture script, for Tasks 5–12. It drives Chrome over its DevTools port and needs no dependency.
- [ ] **Step 5: Commit** "Draw the lake: water, stone, sitter and the seal around them"

### Task 5: One lake behind every page

**Files:** Modify `web/src/main.ts`, `web/src/routes.ts`, `web/src/style.css`, `web/src/colophon.ts`; Create `web/src/shell.ts`; Test `routes.test.ts`, `shell.test.ts`

**Produces:** `Route` gains `{ page: 'minute' }` with `MINUTE_HREF = '#/minute'`; `shell(page): { header: HTMLElement; footer: HTMLElement }` with the 息 mark, the theme button and the bell button (kept in `localStorage` as `pulse-page-bell`, off at first).

- [ ] **Step 1: Failing tests:** `#/minute` parses; the header links home and names pulse; the footer keeps the hemisphere switch, the medical line and the source link; the theme button still writes the cookie.
- [ ] **Step 2–4:** The lake is created once in `boot`, sits behind `#app`, and is paused on sit and practice pages, which keep their paper. Add Cormorant 300. Existing page tests pass unchanged except the header's.
- [ ] **Step 5: Commit** "Keep one lake behind the pages"

### Task 6: The first visit, told by scrolling

**Files:** Create `web/src/story.ts`, `web/src/lake/examples.json`, `crates/pulse-core/examples/lake_examples.rs`; Modify `web/src/first-visit.ts`; Test `story.test.ts`, `first-visit.test.ts`

**Produces:** `STORY: { place: Place; title: string; words: string; until: number }[]`; `scrollMix(stops: { place: Place; at: number }[], y: number): ScrollMix`; `firstVisit(actions): HTMLElement`.

- [ ] **Step 1: Failing test that the story is true**

```ts
it('says only what the example sit did', () => {
  // #given
  const { summary, reading, seal } = exampleSit();
  const until = (place: string) => STORY.find((part) => part.place === place)!.until;
  const inStep = reading.breaths.filter((breath) => breath.inStep).length / reading.breaths.length;
  // #then
  expect(summary.startedAt.slice(11, 16)).toBe('06:40');
  expect([Math.round(reading.duration / 60), seal.ringSecs / 60]).toEqual([20, 5]);
  expect(seal.settling).toBeGreaterThan(until('breath'));
  expect(seal.settling).toBeLessThan(until('settling'));
  expect(seal.movements).toHaveLength(1);
  expect(seal.movements[0]).toBeGreaterThan(until('settling'));
  expect(seal.movements[0]).toBeLessThan(until('moving'));
  expect(inStep).toBeGreaterThan(0.95);
  expect(seal.weights[0]).toBeGreaterThan(seal.weights[3]!);
});
```

Also: the page has one `h1`, an `h2` for each part, in the spec's words and order; `scrollMix` holds the ends; import, dropped files, recovery notes and import problems still appear.

- [ ] **Step 2–4:** Fail, build, pass. The example prints the twelve floating examples; commit its output. Look at every part at five sizes in both themes.
- [ ] **Step 5: Commit** "Tell the first visit by scrolling through a sit"

### Task 7: A minute without a strap

**Files:** Create `web/src/minute.ts`; Test `minute.test.ts`

**Produces:** `class Minute { press(now); release(now); at(now): { secs: number; holds: [number, number | null][]; done: boolean } }`; `minutePage(deps): { element; destroy }`.

- [ ] **Step 1: Failing tests:** the first press starts it; holds become pairs; a hold still down at sixty seconds ends there; a key that repeats is one hold; losing the window's focus lets go; "One minute, one breath." and "One minute, seven breaths."; Escape goes home; a press on a button isn't a breath; nothing is written to storage.
- [ ] **Steps 2–5:** Fail, build, pass, look; **Commit** "Let anyone sit for a minute without a strap"

### Task 8: The sentence that begins a sit

**Files:** Modify `web/src/begin.ts`, `web/src/choices.ts`; Test `begin.test.ts` (rewritten for the sentence), `choices.test.ts`

**Produces:** `beginPage` keeps its signature without `first`. `practiceWords(practice: string): string`, `lengthWords(minutes: number | null): string`, `capital(text: string): string`.

- [ ] **Step 1: Failing tests:** the sentence starts from the last choices, including one's own practice and 25 minutes; each select changes its choice; *something else…* opens a named field and joins your practices after a real sit only; *another length…* takes 1 to 600 and ignores the rest; `darkroom` and `none` are stored from *the dark* and *silence*; every existing test about Bluetooth, the problem line, waiting, and one sit at a time passes with the new markup; a practice of `<b>x</b>` is text.
- [ ] **Steps 2–5:** Fail, build, pass, look; **Commit** "Begin a sit with a sentence"

### Task 9: The unbroken shot

**Files:** Modify `web/src/sit-flow.ts`, `web/src/sit-screen.ts`, `web/src/sit-end.ts`, `web/src/painter.ts`, `web/src/main.ts`; Test their test files

**Produces:** `paintStrokes` takes a `placed: Square` and a `tilt: number` and paints paper only when asked; `FlowDeps` gains `lake: Pick<Lake, 'go' | 'sitting' | 'beat' | 'join'>`; `sitScreen` calls `beat()` when `glow()` rises.

- [ ] **Step 1: Failing tests**

```ts
it('joins a kept sit to the lake, and never a simulated one', async () => {
  // #given
  const kept = await sitThrough({ simulated: false });
  const simulated = await sitThrough({ simulated: true });
  // #then
  expect(kept.lake.joined).toEqual(['2026-12-20_0700_zazen.pulse.json']);
  expect(simulated.lake.joined).toEqual([]);
});

it('rings the water once for each heartbeat', () => {
  // #given
  const { screen, sit, lake } = sitting();
  // #when
  for (const glow of [0.1, 0.9, 0.7, 0.4, 0.95, 0.5]) {
    sit.glowing = glow;
    screen.frame();
  }
  // #then
  expect(lake.beats).toBe(2);
});
```

Also: Begin starts the sit before the camera arrives; a lake whose `go` never resolves doesn't delay the bell, the journal or the end; a strap that won't start returns to the sentence with its problem; the reveal is centered on the stone; the note saves, then the lake is home with "Kept." linking to the sit; a failed keep still downloads and says so. Every 4b test for keys, taps, the corner and reconnecting stays as it is.

- [ ] **Step 2–4:** Fail, build, pass. Run a whole simulated sit in both scenes and themes and look at each step.
- [ ] **Step 5: Commit** "Sit on the lake from the first word to the kept seal"

### Task 10: Coming back

**Files:** Create `web/src/lake/floating.ts`, `web/src/home.ts`; Modify `web/src/main.ts`, `web/src/wall.ts`; Test `floating.test.ts`, `home.test.ts`, `wall.test.ts`

**Produces:** `SPOTS: [number, number][]` (14); `class Floating { set(sits: Listed[]); join(sit: Listed); step(dt); links(view, frame): Placed[] }`; `homeWords(listing: Listing, justKept: string | null): string`.

- [ ] **Step 1: Failing tests:** the newest sit is nearest; a fifteenth pushes the oldest off the lake but not the wall; joining moves the rest out one place; each link goes to its sit and says practice, length and date; no two of the fourteen overlap by more than a third at `home` on 1440×900; words for zero, one and thirteen sits; `pulse open` has no Begin; unreadable files are still listed; a tile shows its day's moon.
- [ ] **Steps 2–5:** Fail, build, pass, look with 1, 13 and 300 sits; **Commit** "Bring sitters back to their stone, with their seals around it"

### Task 11: The seal and the link card

**Files:** Create `web/src/mark.ts`; Modify `web/public/favicon.svg`, `web/public/apple-touch-icon.png`, `web/public/og.jpg`, `web/index.html`; Test `head.test.ts`

- [ ] **Steps:** Update the alt-text and icon tests first and watch them fail; draw 息 from the mockup's outline; capture the card with `scripts/shoot.ts` at 1200×630; update the preview's alt text; **Commit** "Give pulse its own seal and a card with the lake on it"

### Task 12: Ready to ship

- [ ] Set 0.2.0 in the six files 0.1.1 touched; `sh scripts/check-versions.sh v0.2.0` prints `rehearsal=false`.
- [ ] README screenshots and words; `IMPLEMENTATION_PLAN.md` entry; this plan's status.
- [ ] Measure text contrast from screenshots, both themes and four seasons: at least 4.5:1 everywhere.
- [ ] The spec's by-eye list on the built site, and `pulse open` with the network off.
- [ ] `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --locked`, `npm run build`, `npm test`, `sh scripts/check-package.sh`.
- [ ] A fresh `/code-review` of the branch; fix what it finds; bring the author only product decisions.
- [ ] **By the author:** Safari, Firefox, a phone, and one real sit of twenty minutes or more with the strap.
- [ ] Ask the author before merging (which deploys the site), and separately before tagging v0.2.0.
