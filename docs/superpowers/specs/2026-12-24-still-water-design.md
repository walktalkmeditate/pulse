# Still Water: the website becomes the place you sit

**Date:** 2026-12-24
**Status:** Approved 2026-12-24
**Mockup:** [`2026-12-24-still-water/still-water.html`](2026-12-24-still-water/still-water.html), opened in a browser. "Mockup controls" at the bottom right reaches every state. Where this document and the mockup disagree, this document wins.
**Parent specs:** stage 4a (the first visit, the wall, the seal key) and 4b (recording in the browser). Their storage, recovery, transfer and strap behavior stands; this replaces how the pages look and how a sit begins and ends on screen.

## Goal

pulse.pilgrimapp.org should belong to the same world as the landing page and the podcast, and be the place where the walk stops: a lake at night, a pilgrim on a stone, and rings on the water from each heartbeat. The page stops being about sitting and becomes where you sit.

**Success**
- A first visitor sees a sit happen, and learns to read a seal, by scrolling. Nobody has to open "How to read a seal".
- Someone without a strap can feel it for a minute.
- From pressing Begin to the new seal joining the others, the page never cuts to another screen.
- Nothing a sitter relies on today is lost: every choice, every message about the strap, crash recovery, import and export, the wall, keyboard use, and `pulse open` without a network.

## Two releases

| | What ships |
|---|---|
| **1. The lake** (0.2.0) | The scene; the first visit told by scrolling; the minute without a strap; the sentence that begins a sit; the unbroken shot; the empty stone and your seals around it; the new icon and link card |
| **2. Small surprises** (0.3.0) | Hear a sit; looking into a seal; the pilgrim walking in from the sibling sites; the heron |

A push to `main` deploys the website, so release 1 stays on its branch until all of it is done. Release 2's four parts are independent. Release 2 is described at the end, and has its own plan.

## What stays true

1. **Nothing is scored.** Still water and the heron belong to the page around a sit, never to a sit. During a sit the lake shows heartbeats and nothing that could read as praise. No streaks, totals or goals.
2. **Nothing leaves the browser.** No analytics, no web fonts from elsewhere, no count of who else is sitting. The page's security policy stays `connect-src 'self'`.
3. **It works offline inside the CLI.** `pulse open` serves this same build, so everything is in the bundle.
4. **Nothing flashes.** Light changes over at least 0.3 s, and a heartbeat's ring peaks at 30% of the ink's strength.
5. **Every picture is true.** What the first visit says about its sit is checked by a test against that sit's data. Curves show measured ranges, never samples that could alias.
6. **The core draws the sit.** The seal and corona during a sit come from pulse-core's frames, as now, so the browser and the terminal show the same thing.

## The scene

One camera looks at one stretch of water. A stone with a lantern is at the center. Scrolling, sitting, and the minute are places the camera goes; it glides between them.

- **Sky and shore.** The podcast's ridge generator and palettes (its spec's Night and Day tables), three ridges, tonight's real moon with its phase in words, stars at night. Themes stay `light` and `dark` in the existing cookie; there is no star theme.
- **Water.** A WebGL shader reflects the sky and shore, bent by rings and by the pointer. Moving the pointer stirs it for about three seconds. A heartbeat sends a ring from the stone at 0.5 world units a second.
- **On the water,** in 2D above the shader: seals, the sitter, the stone, and the season's snow, petals, fireflies or leaves by the page's hemisphere setting.
- **The sitter** wears the podcast's hat. Seen from above, the hat is the center of the seal.
- **An empty stone** has a cushion and the lit lantern. No rings come from it, because nobody's heart is there.

**When it can't.** Without WebGL, or after the browser takes the context away, the water is a still mirror image of the shore, and everything in 2D goes on. With `prefers-reduced-motion`, nothing moves by itself, the camera steps between places instead of gliding, and sits use the core's reduced motion as now.

**Cost.** The page draws up to 60 frames a second and stops in a hidden tab. A sit can last an hour on a phone, so while sitting it draws up to 30, with the water at half resolution. If frames still take longer than 25 ms for two seconds, the water goes still; the seal and the recording never wait for it.

## First visit

Shown, as today, when the browser's store has no sits. A tall page over the fixed scene; text is ordinary HTML in reading order.

| Part | Camera | Words |
|---|---|---|
| Arrival | Eye level. The example sit is under way and its seal writes itself. | **Every sit leaves a seal.** pulse listens to your heart and breath while you meditate, and draws what they did. *Begin a sit · Try a minute without a strap.* Recording needs a Polar H10 strap, and Chrome or Edge. |
| The bell | Tilting down; the seal rewinds to empty. | **A bell, and you sit.** The seal opens where the hour hand stood when you began. This sit began at twenty to seven in the morning. |
| Breath | Straight down. | **Each in-breath leaves a dash.** The space after it is the out-breath. One ring holds five minutes, and the rings are written from the outside in. |
| Settling | | **Your heart slows.** A ring is heavier while your heart beats faster, and thinner as it rests. The long line marks the moment it settled. |
| Moving | | **You shift a knee.** That's part of the sit too. It stays as a small dot, and the breathing goes on around it. |
| In step | | **Heart and breath keep time.** A resting heart quickens on the in-breath and slows on the out-breath. Where the two move together the dashes are bold, and in this sit that's nearly everywhere. |
| The end | | **The bell again.** Twenty minutes, on one small seal. Nothing is scored, and no seal is better than another. |
| Gathering | Rising; example seals float on the lake. | **They gather.** One seal for each sit, in the ink of its practice. Recent ones float close by, and older ones drift toward the far shore. |
| Come and sit | Eye level, toward dawn. | *Begin a sit · Import sits.* In your browser / In your terminal / Yours alone, then the footer. |

- The data is the core's fixed example sit, now with its beats and breaths. The floating examples are twelve more simulated sits, built once from the core and committed as small JSON; they are labeled as examples to screen readers.
- The seal key stays on every sit page. On the first visit the story replaces it.
- Recovery notes, import problems and dropped files keep working here. Notes appear under the arrival's buttons.

## A minute without a strap (`#/minute`)

Hold anywhere, or the space bar, while you breathe in; let go as you breathe out. The first hold starts the minute and rings the bowl if the bell is on. Each hold leaves a dash on one ring, which opens where the hour hand is now, and light on the water grows and fades with the breath. After sixty seconds: "One minute, seven breaths." and "With a strap, pulse writes a ring like this every five minutes, and your heart is in it too." Then *Another minute* and *Back to the lake*. It keeps nothing. Escape or Back leaves.

## Beginning a sit (`#/begin`)

The words fade and the camera moves close to the stone. One sentence holds every choice:

> Sit with **the breath** for **twenty minutes**, in **moonlight**, with **a bowl** at each end.

- **Practice:** the breath, zazen, metta, a body scan, open awareness, your own practices, and *something else…*, which opens a text field in the sentence.
- **Length:** as long as it takes, ten, twenty, thirty, forty-five, sixty minutes, and *another length…*, which opens a number field (1 to 600).
- **Scene:** *moonlight* is Corona and *the dark* is Darkroom. The stored values don't change.
- **Bell:** *a bowl*, or *silence*.
- Each blank is a native `<select>`, so phones, keyboards and screen readers get their own pickers. The sentence starts from your last sit's choices.
- Below it: **Connect the strap** (or **Try again** after a problem, with the problem above it), *Use a simulated strap*, *Not now*. The notes for no Web Bluetooth, Bluetooth off, the wet-electrodes hint, "Connecting to the strap…" and any sit cut short all keep today's words and rules.

## A sit

The steps, words, keys and rules of 4b stand (listening, sensors, arrival, Begin, the corner clock, reconnecting, ending in two steps). What changes is where they happen:

1. **Listening to arrival:** over the lake, from close by the stone. If it was empty, the sitter appears when the strap's first heartbeat does.
2. **Begin** rings the bell, starts the sit, and enters fullscreen as now. Over the next three seconds the view tilts to straight down.
3. **Sitting:** the core's frames, drawn flat on the water and centered on the stone, with a ring for each heartbeat. Nothing else on the lake moves with the breath, because only the corona is measured. After the opening there are no words.
4. **The dark** covers the lake completely; only the core's dot shows, as now.
5. **The end:** the bell, then the core's own reveal, with the note's field beneath the finished seal: "A word about this sit?"
6. **Kept:** the view rises over three seconds while the new seal leaves the stone and takes the nearest place on the water; the others each move out by one. A line says "Kept." with a link to the sit's page.
7. **A simulated sit** isn't kept, and says so as now. On the way back its seal fades into the water instead of joining the others.

**Two changes from 4b.** A sit now keeps the page's theme instead of always turning dark: cutting from day to night would break the shot, and *the dark* is there for a dark room. And saving returns you to the lake, one touch from the sit's page, instead of opening that page.

## Coming back

Shown when there are sits, in the browser's store or under `pulse open`.

- **The lake:** the empty stone, and the fourteen newest sits floating, newest nearest. **The stone is yours.** "Thirteen sits on the lake. The latest is twenty minutes of the breath, just now." Each floating seal is a link to its sit page, with the practice, length and date on hover, focus and for screen readers.
- **Begin a sit** appears with the browser's store only, as now. Under `pulse open` with no sits: the empty stone and "No sits yet. Record one with `pulse sit`."
- **Below the lake,** on plain paper: practice seals, the wall by month, problems, export and import, the hemisphere setting, as they are today. Each tile gains the moon of its day beside the date.
- Sit and practice pages keep today's layout, in the new header and footer.

## Icon and link card

- **Seal:** 息, breath, written as "nose" over "heart". The outline comes from Noto Serif JP Bold (OFL) and is drawn as a path. It becomes the header mark, `favicon.svg` and `apple-touch-icon.png`.
- **`og.jpg`:** the lake at night, the stone and a finished seal, with "Every sit leaves a seal". Its alt text changes to match.

## Accessibility

- Text meets 4.5:1 against what is behind it, measured from screenshots over the ridges in both themes and all four seasons.
- Everything reachable by pointer is reachable by keyboard, with visible focus. Leaving a state returns focus to what opened it.
- Canvases are hidden from assistive technology; everything they say is also in the text.
- Works from 360 px wide. Portrait screens stack the seal above the words.

## Architecture

`web/src/lake/`, plain TypeScript with no new dependencies. Pure parts have no DOM and are unit tested; drawing parts take a context.

| File | Job |
|---|---|
| `camera.ts` | Places, project and unproject, mixing and gliding |
| `rings.ts` | Rings on the water and how they bend a line |
| `ridges.ts`, `water.ts` | The far shore; the shader, its fallback and its budget |
| `figures.ts` | Stone, lantern, cushion, sitter |
| `floating.ts` | Where seals float and how they shift; `home.ts` lays their links over them |
| `seal-on-water.ts`, `sit-on-water.ts` | A seal written around the stone; a sit's frames from the core, and the dark |
| `falling.ts`, `moon.ts` | The season; the moon |
| `lake.ts` | The scene: one frame loop, one mode at a time, the interface below |

```ts
/** One frame's drawing, under whoever sits or over everything. */
export interface Layer {
  covers?(): boolean;
  under?(scene: Scene): void;
  over?(scene: Scene): void;
}

export interface Lake {
  readonly element: HTMLElement;
  go(place: Place, secs?: number): Promise<void>;
  scrolled(mix: ScrollMix): void;
  look(theme: Theme, hemisphere: Hemisphere): void;
  show(...layers: Layer[]): void;
  seat(taken: boolean): void;
  beat(): void;
  ring(x: number, z: number, kind: RingKind): void;
  stir(amount: number): void;
  breathe(fullness: number): void;
  rest(resting: boolean): void;
  destroy(): void;
}
```

`main.ts` keeps one `Lake` for the life of the page and places each route's words over it. What is on the water comes in layers (the story, the minute, a sit, the floating seals), each drawing its own; what was shown stays until the camera has left it. `sit-flow.ts` keeps its shape and tells the lake what to show without ever waiting for it, so the engine, journal and strap code don't change. The core gains one WASM function, `exampleSit()`, which returns the example sit's seal and reading; `exampleSeal()` goes.

## Testing

- **Unit:** project and unproject agree; places mix without overshoot; a ring reaches where it should; seals take and shift places; the sentence reads and writes every stored choice, including your own practices and lengths; moon phases on known dates; the minute's dashes from holds, blur and a held key.
- **The story is true:** from `exampleSit()`: it starts at 6:40, lasts twenty minutes, has five-minute rings and one movement, settles between the parts that say so, and is in step for more than 95% of breaths.
- **The sit flow:** today's tests stay green with lake versions of the drawer and reveal, plus: kept sits join, simulated ones don't, a problem returns to the sentence.
- **By eye, headless Chrome on the built site:** every state at 1440×900, 1280×720, 820×1180, 390×844 and 360×740, both themes; reduced motion; WebGL turned off; `pulse open` offline.
- **By the author:** Safari and Firefox, a phone, and one real sit with the strap for at least twenty minutes, watching for lost packets and heat.

## Release 2: small surprises

**Hear a sit.** A button, *Hear this sit*, which turns to *Stop*. It always sounds, whatever the page's bell is set to, because someone pressed it.
- Thirty times faster than it was sat, and at least twenty seconds long.
- A note for each in-breath on a yo scale (D E G A B), lower the longer it lasted among this sit's own breaths, and brighter where heart and breath were in step.
- The heart's rate as a tone, raised two octaves: 60 beats a minute, thirty times faster, is 120 Hz. It falls silent where the strap heard no heart.
- A wooden knock for each movement, and the bowl at each end.
- **At the end of the story,** under "The bell again.", with "Twenty minutes in forty seconds. Each breath is a note, and the low tone under them is your heart. The wooden knock is your knee." The seal is written again as it plays. Scrolling away stops it.
- **On a sit's page,** where the line of time is lit as far as the song has come. Leaving the page stops it.

**Look into a seal.** Touching a floating seal brings the camera down to it. Its rings uncoil into one line of time, the first minute first.
- **The line:** the breath's dashes, with movements as dots. **Above it, the heart:** its average, in a band from the lowest to the highest within about a breath, broken where nothing was heard. The settling mark is vermilion.
- **Beneath, in words:** "Twenty minutes of zazen." "December 16, and the moon was at first quarter. Your heart settled after six minutes, and you moved once." Then *Hear this sit* and *Back to the lake*.
- **A moment:** pointing at the line, or moving along it with the arrow keys, says "Eight minutes in, about 62 beats a minute".
- **For your own sits,** this is the top of the sit's page. The cover, its note, the key and everything else follow below on paper, as they are today. A sit too old to float comes up near the far shore.
- **For the examples** in "They gather.", which gains "Touch one to look into it.", it is the whole page (`#/example/3`). The core simulates that sit when it is opened, so nothing more is downloaded.
- Escape, Back and *Back to the lake* return to where you were.

**The pilgrim arrives.** When the browser says the visit came from another `pilgrimapp.org` site and it is a first visit, the pilgrim walks in from the left on stones that rise ahead of each step and sink behind it, sits down, and the lantern is lit. Then the story begins as it always does. Scrolling away seats them at once. The page's own referrer policy stays; it only reads what the browser gives it, and keeps nothing.

**The heron.** After a minute without anyone touching the page, a heron lands in the shallows, and flies when someone does. On the first visit and on coming back, never during a sit, and never explained.

With `prefers-reduced-motion`, a seal is opened already uncoiled, the pilgrim is already seated, and the heron fades in and out where it stands.

## Not doing

Lanterns for others sitting now (it would need a server), a star theme, an install prompt, changing the terminal's scenes, or a real sit as the example (a separate follow-up once the author picks one).
