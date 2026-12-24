# pulse — Breath retune against marked breaths: Design

**Date:** 2026-12-23
**Status:** Approved in conversation, section by section. Revised 2026-12-24 with teaching (§5) and the bar it reaches, approved in conversation.
**Parent:** `docs/superpowers/specs/2026-12-16-pulse-stage-2-analysis-design.md` (the breath stage), and the real-strap checks recorded in `IMPLEMENTATION_PLAN.md`. Ships as pulse 0.1.1.

## 1. What this is

pulse's breath detection was tuned only on simulated sits, whose chest motion is a clean wave of about 15 mG. On the first real still sit (2026-12-23, ten minutes), the author counted fewer than 8 breaths in a minute and the motion's dominant rhythm was 5–6 a minute on every axis, but pulse reported 11.7 breaths a minute: its gaps between inhales split into two groups (4–5 s and 9–10 s), and its hover lines showed inhales as short as 1.4 s. It counts slow breathing about twice. Real chest motion is larger and uneven, and it carries heartbeat bumps that the 1-second smoothing barely removes.

This retune gets ground truth from the sitter, who marks each in-breath with a key during a few still sits, then tunes the detector until it agrees with the marks. Every sit keeps its raw data, so once the analysis version changes, old sits are re-read and their seals redraw.

**Success**, for each marked sit read with the in-breath direction another sit's marks taught (§5):
- pulse's breath rate is within 0.5 breaths a minute of the marked rate, both over the whole sit (the bar the simulator tests already hold);
- after the sit's first minute, at least 90% of the marks are matched by a detected inhale from 3 seconds before the mark to 1 second after;
- after the sit's first minute, no more than 10% of detected inhales match no mark;
- the simulator's truth tests (`crates/pulse-core/tests/analysis_truth.rs`) still pass.

`natural` meets this bar. `slow` and `shifting` are held to floors below it, so later tuning can't slide back: `slow` at least 85% matched and `shifting` at least 75%, each with at most 15% extra and the rate within 0.5 (§5 says why).

**Out of scope:** marking breaths in the browser; breathing derived from the ECG; marking out-breaths as well; choosing a real sit as the website's example seal (a small follow-up once 0.1.1 is out).

## 2. Marking breaths

`pulse sit --mark-breaths` is a hidden flag, like `--raw-log`: a tuning tool, not a feature. While sitting (after Begin, before the closing bell), Space marks the start of an in-breath. Nothing changes on screen, so marking doesn't draw the eyes open; the arrival line adds "· marking breaths" so the sitter knows the mode is on. Marks before Begin or after the sit ends are ignored.

Each mark is written as it happens to `marks/<sit id>.jsonl` in the data directory (`~/.local/share/pulse/marks/`, beside `sits/` and `raw/`), one line per mark: `{"at": <seconds>}`, on the same clock as the session's samples and events. A sit cut short and recovered keeps its marks, since it keeps its id.

The session format doesn't change: marks live beside the sit, not in it. pulse 0.1.0 and the website can't read an event type they don't know, so a mark inside the session would make a marked sit unreadable to them.

## 3. Fixtures and the score

**Fixture builder.** `cargo run --example breath_fixture -- <sit file> <marks file> <name>`, beside the existing `examples/zip_fixtures.rs`, reads a marked sit and its marks file and writes `crates/pulse-core/tests/fixtures/breath/<name>.json`, holding only the sit's length, the accelerometer's rate and range and its frames (time and samples), the heart-rate samples (time, bpm, beat-to-beat intervals, contact), the marks, and any stretches where breaths went unmarked, which aren't scored. No ECG, no date, note, practice or device id. The heart-rate stream is there because the breath stage uses heartbeats to decide which direction of chest motion is an in-breath: on the first real sit, 11 of 71 inhales moved without it, so a motion-only fixture wouldn't replay what pulse does on a real sit. A ten-minute sit makes about 500 KB (513 KB for the first real one). The author consented to committing these to the public repository (2026-12-23), heart-rate stream included.

**The sits.** Three, each about ten minutes, still, marking every in-breath: `natural` (breathing as it comes), `slow` (deliberately slow) and `shifting` (natural, with a few shifts of posture, so movement handling is checked against real movement). The author's natural breathing was about 4.5 breaths a minute and their slow breathing about 2 a minute (30-second breaths); in the slow sit a browser tab took the keypresses for a while, and the author chose to keep it with its three unmarked stretches left out of the scoring.

**The score.** A pure function in `pulse-core` takes the detected inhales and the marks and, after the first 60 seconds, pairs each mark with at most one detected inhale from 3 seconds before it to 1 second after (a mark trails its inhale by the sitter's reaction time, about 1.3 s on the author's sits; the window was centered there on the final review's evidence, with the author's agreement, so a late detector isn't favored). It reports matched, missed and extra counts, and the marked breath rate beside pulse's reported breath rate. The marked rate is the median of 60 ÷ the gap between consecutive marks, over gaps of 1.5–40 s (`MAX_CYCLE_SECS`) that don't overlap a movement pulse detected or a gap in the motion: the same rule and the same stretches pulse uses for its own rate, so the two rates measure the same breaths.

**Tests.** `crates/pulse-core/tests/breath_fixtures.rs` holds the bar and the floors in §1, one test per fixture, each read with the direction a different fixture's marks teach: `natural` taught by `shifting`, `shifting` by `slow`, `slow` by `natural`. No sit is scored with the direction its own marks taught.

**Report.** `cargo run -p pilgrim-pulse-core --example breath_score` prints each fixture's numbers twice, once as pulse guesses the direction and once taught by the next fixture, so each change is judged by how it moves them, not only by pass or fail.

## 4. Tuning and release

**Order:** the marking mode and the fixture builder on a branch; the author records the three sits with a build of it (run from this session as on 2026-12-23, or in their own terminal); the fixtures are committed and their tests fail; then the tuning.

**Tuning** keeps the breath stage's shape (detrend, the chest's principal axis, smoothing, rise-and-fall tracking) and changes one thing at a time, each judged by the score, with the simulator tests kept green. The likely changes: stronger smoothing, so heartbeat bumps can't split a breath; a rise-and-fall threshold set by the breath's own size rather than the signal's overall strength, which movement and bumps inflate; and a minimum gap between inhales drawn from the recent pace. If these can't reach the bar, the stage is rewritten as a band-pass filter with adaptive peak detection; if three approaches fail, the work stops for a decision.

**The live scene.** The same breath stage draws Corona's breathing and the live seal, so a real sit afterward checks that the live picture still breathes with the sitter.

**Longer breaths.** Breath cycles count from 1.5 to 40 seconds, not 20 (`MAX_CYCLE_SECS` in `crates/pulse-core/src/analysis/coupling.rs`), so breathing as slow as 1.5 a minute gets a rate and dashes; the author chose this after their slow sit came in at 2 a minute. The detrend window (20 s today) must grow past the longest breath, or it flattens the breath itself.

**Old sits.** `ANALYSIS_VERSION` (in `crates/pulse-core/src/analysis/summary.rs`) goes from 2 to 3, so every stored summary, in the CLI's index and the browser's storage, is recomputed, and old seals redraw.

**Release 0.1.1.** The versions of both crates and the web app go to 0.1.1 together (`tests/version.rs` and `scripts/check-versions.sh` hold them in step); the README's status line drops "breath counting runs high" and gives the retune's numbers, and the README documents `pulse sit --teach`; then `git tag -m "pulse 0.1.1" v0.1.1`. The release workflow publishes both crates through Trusted Publishing and pushes the formula; no hand steps.

## 5. Teaching pulse which way the sitter breathes in

**What the fixtures showed.** Most of pulse's misses came from reading the breath upside down. The chest's motion along its principal axis rises and falls once a breath, and the breath stage decides which way is in by a vote with the heart, which speeds up during an in-breath. On real sits that vote is weak: `natural` and `slow` lack beat-to-beat intervals in 23–39% of their heart packets, the correlation never passed 0.16, and the heart's response lags the breath, so the direction flipped in stretches (`natural`'s first 8 inhales sat on the troughs). The breath's own shape doesn't settle it either: the author pauses after breathing in, so the in-breath isn't reliably the shorter or the steeper half. With the direction known, the same detector found 92% of `natural`'s marks.

Four smaller causes, each fixed:
- the 20 s detrend flattened slow breaths, so it is now 60 s;
- smoothing grew from 1 s to 2.5 s (`SMOOTH_SAMPLES` 125 at 50 Hz, with its delay compensated) and the rise-and-fall threshold from 0.5 to 0.65 of the signal's RMS, measured over 60 s instead of 30;
- a gap in the heart data voided the breath cycles across it even when the motion was fine: heart gaps now end a heart swing and a run of breaths in step, and leave the breath and its rate alone (`Context.heart_gaps`, apart from the motion's gaps);
- breath cycles count up to 40 s (§4).

The principal axis still follows the sitter's posture through a shift, which is most of what `shifting` misses.

**The decision.** The author chose to teach pulse once, in a sit marked as in §2, rather than keep tuning the guess. Teaching is a visible option, `pulse sit --teach`. Sitters who never teach get the improved guess. Sits recorded in the browser always get the guess; teaching in the browser can come later.

**Learning.** For each mark, pulse takes the change in the chest's motion from 2 s before the mark to 2 s after, on motion detrended over a centered minute and smoothed over a centered 1.5 s. The direction is the mean of these changes, as a unit vector in the strap's axes. It needs at least 8 marks, and at least 70% of the changes must lie within 90° of the mean; otherwise teaching fails and says so. Because a mark trails the in-breath's start by the sitter's reaction time, the 4 s span straddles the chest's turn. A mark placed exactly at the bottom of an even breath would teach nothing, which is why the simulator's tests mark 1 s late. The directions the three fixtures teach point the same way (cosines 0.67–0.94), and any one of them taught the other two to the same scores.

**Reading.** With a direction, the breath stage still finds the principal axis every second, but points it the taught way, and the heart's vote is off. Without one, it guesses as before.

**Where it's kept.**
- `state.toml` keeps it as `inhale = [x, y, z]` beside the remembered strap. Remembering a different strap, through `pulse devices` or by connecting to another, forgets it: another strap may sit on another chest.
- Each sit records it in an optional `inhale` field of the session. The format version doesn't change, since pulse 0.1.0 and the website ignore fields they don't know, and the website's analysis reads the field when it's there.
- Teaching writes the new direction into the teaching sit. It also adds it to earlier sits from the same strap (the same `device.id`) that have none, through a temporary file and a rename. Nothing else in those files changes: teaching passes over a file pulse wouldn't write back byte for byte, such as one holding a field this build doesn't know. An earlier sit that can't be written is named in a warning and the teaching stands. A sit that already holds a direction keeps it.
- `ANALYSIS_VERSION` goes to 3, and a rewritten file's new size and time make the CLI's index read it again, so every seal redraws.

**The flow.**
- `pulse sit --teach` can't be combined with `--simulate`, and it refuses a strap that doesn't send motion.
- Before connecting, it prints "teaching pulse your breath: press Space as each in-breath begins, at least 8 times". The sit then marks breaths as `--mark-breaths` does.
- After the sit is saved, it prints either "pulse learned which way you breathe in from N marked breaths, and reads your sits with it from now on", plus a line counting the earlier sits it reached, or "pulse couldn't learn which way you breathe in: mark at least 8 in-breaths with Space, as each begins". A failed teaching leaves the state and every sit as they were.

**Where it lands** (`breath_score`, 2026-12-24):

    fixture    reading             marks  matched  extra   marked    pulse
    natural    guessed                40      65%    33%  4.5/min  4.4/min
    natural    taught by shifting     40      98%     0%  4.5/min  4.4/min
    shifting   guessed                53      66%    19%  5.8/min  5.7/min
    shifting   taught by slow         53      77%    11%  5.8/min  5.7/min
    slow       guessed                15      60%    31%  2.1/min  2.2/min
    slow       taught by natural      15      87%    13%  2.1/min  2.1/min

**Why floors, not the full bar, for two of them.** `shifting`'s misses come from posture shifts swinging the principal axis, which teaching doesn't touch. `slow` has only 15 scored marks, so one breath moves its share by 7 points. The author accepted these as floors for 0.1.1 on 2026-12-24. Tracking the axis steadily through changes in posture comes later, tuned against more marked sits.
