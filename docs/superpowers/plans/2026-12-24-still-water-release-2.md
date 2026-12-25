# Still Water, Release 2: Small Surprises — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people hear a sit, look into a floating seal, be followed in by the pilgrim from the sibling sites, and once in a while meet a heron.

**Architecture:** Each surprise is a pure part that is unit tested (a score, a curve, a flight) and a `Layer` or a player that draws or sounds it. The lake gains one way to move, `over`, which brings the camera down to a point of water. A sit's page becomes a view over the lake with today's page below it on paper.

**Tech Stack:** TypeScript 7, Vite 8, Vitest 5 with jsdom, Canvas 2D, Web Audio, pulse-core through wasm-bindgen. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-still-water-design.md`, "Release 2: small surprises"

**Reference:** `docs/superpowers/specs/2026-12-24-still-water/` (`song.js`, `lake.js`, `figures.js`, `ink.js`) is working code for every drawing and sound here. "Port" means: move that function to TypeScript, keep its numbers, and split it as the task says.

**Status:** Built on branch `still-water-surprises`, 2026-12-24. Every task is done; merged to `main` on 2026-12-25. Left: the author's checks in Safari, Firefox and on a phone, and their OK to tag

## Global Constraints

- The branch is `still-water-surprises`. A push to `main` deploys the website, so nothing merges until Task 7 is done and the author says so.
- No new dependencies. The page's CSP doesn't change. Everything works under `pulse open` with no network.
- Text from sit files is set as text, never markup.
- Light changes take at least 0.3 s. Nothing flashes.
- With `prefers-reduced-motion`, nothing moves by itself and the camera steps.
- Nothing is scored: the words say what happened, never how well.
- Every picture is true: a gap in the heart is a gap in the curve and in the song.
- Everything reachable by pointer is reachable by keyboard, with visible focus. Text contrast is at least 4.5:1.
- American English. No comments that restate code. Tests use `// #given // #when // #then`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Stage files by name.

## Review Focus

1. **A sit with little in it:** a few seconds long, without breath, without a heart, with a gap in the middle, or three hours long. The line, the words and the song each say only what is there, and nothing divides by zero. Tasks 1 and 2.
2. **Leaving while something plays or opens:** Back during the descent, a new theme during the song, a deleted sit, another tab. The song stops only when its page is left, and nothing opens twice. Tasks 1 and 3.
3. **A sit page reached without the lake:** a reload, a link from the wall or a practice, a sit older than the newest fourteen, an unknown example. Tasks 3 and 4.
4. **Audio that won't start or is taken away:** the button still works, and Stop always stops. Task 1.
5. **A visit from a sibling site that is not a first visit, is a reload, or is already scrolled:** nobody walks. Task 5.

---

### Task 1: Hear a sit

**Files:** Create `web/src/score.ts`, `web/src/song.ts`; Modify `web/src/bell.ts`, `web/src/telling.ts`, `web/src/first-visit.ts`, `web/src/story.ts`, `web/src/main.ts`, `web/src/lake.css`; Test `score.test.ts`, `song.test.ts`, `bell.test.ts`, `telling.test.ts`, `first-visit.test.ts`

**Produces:**

```ts
// score.ts
export interface Note { at: number; hz: number; bright: boolean }
export interface Hum { hz: Float32Array; level: Float32Array }   // HUM_STEPS a second of the song
export interface Score { secs: number; rate: number; notes: Note[]; knocks: number[]; hum: Hum | null }
export function scoreOf(sit: Opened): Score;
// song.ts
export class Song {
  constructor(makeAudio: () => AudioLike | null, every?: (run: () => void, ms: number) => () => void);
  play(sit: Opened): void;
  stop(): void;
  moment(of: Opened): number | null;    // seconds into the sit; null while it isn't playing
}
// bell.ts
export function strike(audio: AudioLike, out: AudioNode, at: number, level: number): void;
```

- [x] **Step 1: Failing tests.** `scoreOf`: twenty minutes last forty seconds and five last twenty; one note a breath, in time; a longer in-breath is never higher than a shorter one; one very long breath doesn't push the rest to the top of the scale; the hum is 120 Hz at 60 beats a minute, and silent through a gap; no beats, no hum; no breaths, no notes. `Song`: sounds are made a few seconds ahead, never all at once; `moment` follows the audio clock; it is null for another sit; stopping fades and then lets go of every node; it ends by itself after the bowl; playing a second sit stops the first; without audio nothing throws and nothing plays. `Bell` sounds as it did.
- [x] **Step 2: Build** the score and the player, porting `song.js`. Run the tests.
- [x] **Step 3: Failing tests for the story:** under "The bell again." the button plays the example, reads *Stop*, and reads *Hear this sit* again at the end; the seal is written to the song's moment while it plays and rings neither page bell; scrolling away from the part stops it; leaving the page stops it.
- [x] **Step 4: Build, look, listen** (render the song offline and check that it neither clips nor clicks). **Commit** "Let people hear a sit"

### Task 2: A seal uncoils

**Files:** Create `web/src/heart-curve.ts`, `web/src/lake/uncoiled.ts`; Modify `web/src/lake/camera.ts`, `web/src/lake/lake.ts`, `web/src/lake/floating.ts`, `web/src/lake/seal-geometry.ts`; Test their test files

**Produces:**

```ts
// heart-curve.ts
export interface HeartPoint { mean: number; low: number; high: number }
export function heartCurve(reading: Reading): (HeartPoint | null)[];       // CURVE_STEPS + 1 points across the sit
// camera.ts — View gains `looked`, 0 to 1
export interface Spot { x: number; z: number; size: number }
export function viewOver(spot: Spot, frame: Frame): View;
export function swoop(from: View, to: View, k: number): View;             // turns before it sinks, rises before it turns
// lake.ts
over(spot: (frame: Frame) => Spot, secs?: number): Promise<void>;
// floating.ts
visit(sit: Afloat): void;                                                  // floats a sit that isn't among the newest
spotOf(id: string): (frame: Frame) => Spot;
at(id: string, scene: Scene): Spot | null;                                 // where it is in this frame
yielded: string | null;                                                    // drawn by someone else
// uncoiled.ts
export interface Strip { left: number; right: number; heart: { top: number; bottom: number }; breath: number }
export function stripOf(frame: Frame): Strip;
export class Uncoiled implements Layer { moment: number | null; sung: number | null; readonly done: boolean; fold(): void }
```

- [x] **Step 1: Failing tests.** The curve: its average lies between its lowest and highest everywhere; it is null in a gap and on both sides of it is not; a sway at the breath's own pace leaves the average flat; two beats or fewer give nothing. The camera: from above, the spot is in the middle of the strip's width and its seal fits every screen; `swoop` starts and ends where it should. The lake: `over` arrives, survives a resize, and `go` leaves it. Floating: a visitor is drawn while looked at and gone after; the others fade as the camera comes down; a yielded seal isn't drawn. Uncoiled: closed, it lies on the seal's own rings; open, time runs left to right at the breath's height; the first minute leaves first; with reduced motion it is open at once; folding closes it.
- [x] **Step 2: Build**, porting `goal`, `heartOf`, `strip` and `drawLook`. **Commit** "Uncoil a seal into a line of time"

### Task 3: The top of a sit's page

**Files:** Create `web/src/look.ts`, `web/src/lake/resting.ts`; Modify `web/src/main.ts`, `web/src/sit.ts`, `web/src/home.ts`, `web/src/lake/moon.ts`, `web/src/lake.css`, `web/src/style.css`; Test `look.test.ts`, `sit.test.ts`, `pages.test.ts`, `home.test.ts`

**Produces:** `class LookView { element; themed: true; enter(); leave() }`; `lookWords(opened: Opened, today: Date): { title: string; story: string; reading: string }`; `momentWords(at: number, point: HeartPoint | null): string`; `restUnderPaper(lake): () => void`, shared with `HomeView`.

- [x] **Step 1: Failing tests.** The words for a whole sit, one that never settled, one that settled in its first minute, one with no movement, one with no breath, one of a few seconds, one from another year. The range moves the moment by pointer and by key, and says it; the song's moment wins while it plays; the button is absent when there is nothing to hear; Escape goes home; the page's focus is on the view; a new theme neither closes the seal nor stops the song; the note and everything of today's page follow below.
- [x] **Step 2: Build.** A sit's route mounts `LookView` with `sitPage` below it. **Look** at five sizes in both themes, from home, from the wall, on reload, and under `pulse open`. **Commit** "Open a sit by sinking to its seal"

### Task 4: The examples open too

**Files:** Create `web/src/lake/seal-links.ts`; Modify `crates/pulse-wasm/src/lib.rs`, `web/src/wasm.ts`, `web/src/routes.ts`, `web/src/home.ts`, `web/src/first-visit.ts`, `web/src/story.ts`, `web/src/lake/examples.ts`, `web/src/main.ts`; Test their tests

**Produces:** Rust `simulated_sit(seed: u32, secs: f64, started_at: &str, practice: &str)` in the facade, in place of `example_sit`; JS `openExample(n: number): Opened`; `Route` gains `{ page: 'example'; n: number }`; `class SealLinks { element; tag; follow(placed: Placed[], shown: boolean) }`, used by the home and the story.

- [x] **Step 1: Failing tests.** Rust: a simulated sit is the one asked for and never changes. JS: `examples.json` holds the seals `openExample` returns; `#/example/3` parses and `#/example/0`, `13` and `x` go home; the story's links name each example as one; home's links pass their tests through `SealLinks`; Back lands on "They gather.".
- [x] **Step 2: Build, look. Commit** "Let a first visitor look into the examples"

### Task 5: The pilgrim walks in

**Files:** Create `web/src/came-from.ts`, `web/src/lake/walk.ts`; Modify `web/src/lake/figures.ts`, `web/src/lake/lake.ts`, `web/src/telling.ts`, `web/src/first-visit.ts`, `web/src/main.ts`; Test their tests

**Produces:** `cameFromSibling(referrer: string, origin: string): boolean`; `class Walk implements Layer { hurry(): void; readonly over: … }`; `Lake.lantern(lit: boolean): void`; `Telling.waiting: boolean`.

- [x] **Step 1: Failing tests.** `https://pilgrimapp.org/`, `https://podcast.pilgrimapp.org/x` are siblings; `https://pilgrimapp.org.evil.com/`, `https://notpilgrimapp.org/`, `http:`, itself and nothing are not. The walk: rings follow the steps; it arrives once; hurrying arrives now. The story waits for it, then writes its seal from the start; scrolling away hurries; reduced motion, a reload and a second visit to the page have no walk.
- [x] **Step 2: Build**, porting `drawWalk`, `slab`, `walkerPicture` and `walker`. **Look. Commit** "Let the pilgrim walk in from the sibling sites"

### Task 6: The heron

**Files:** Create `web/src/lake/heron.ts`; Modify `web/src/lake/lake.ts` (`Scene.idle`), `web/src/first-visit.ts`, `web/src/home.ts`, `web/src/main.ts`; Test `heron.test.ts`, `lake.test.ts`

- [x] **Step 1: Failing tests.** `idle` grows while nobody touches the page and starts again on a key, a scroll, a press or a real move of the pointer, but not on the one a browser makes up when the page moves under it. The heron comes after sixty seconds, rings the water once as it lands, leaves when touched, takes another minute to return, never comes while the camera looks down, and leaves when the camera goes to where a sit begins. With reduced motion it fades and never flies.
- [x] **Step 2: Build**, porting `drawHeron`, `standing` and `flying`. **Look** at the landing, the stand and the leaving. **Commit** "Let a heron visit a quiet lake"

### Task 7: Ready to ship

- [x] Set 0.3.0 in the six files 0.2.0 touched; `sh scripts/check-versions.sh v0.3.0` prints `rehearsal=false`.
- [x] README words (hearing and looking; the heron stays a surprise); `IMPLEMENTATION_PLAN.md`; both plans' status.
- [x] Contrast from screenshots of the new states, both themes: at least 4.5:1.
- [x] The new states by eye at 1440×900, 1280×720, 820×1180, 390×844 and 360×740, both themes, reduced motion, without WebGL, and under `pulse open`; the tour in headless Firefox and WebKit.
- [x] `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace --locked`, `npm run build`, `npm test`, `sh scripts/check-package.sh`.
- [x] A fresh `/code-review` of the branch; fix what it finds; bring the author only product decisions.
- [ ] Ask the author before merging (which deploys the site), and separately before tagging.
