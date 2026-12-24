# pulse — Breath retune against marked breaths: Design

**Date:** 2026-12-23
**Status:** Approved in conversation, section by section
**Parent:** `docs/superpowers/specs/2026-12-16-pulse-stage-2-analysis-design.md` (the breath stage), and the real-strap checks recorded in `IMPLEMENTATION_PLAN.md`. Ships as pulse 0.1.1.

## 1. What this is

pulse's breath detection was tuned only on simulated sits, whose chest motion is a clean wave of about 15 mG. On the first real still sit (2026-12-23, ten minutes), the author counted fewer than 8 breaths in a minute and the motion's dominant rhythm was 5–6 a minute on every axis, but pulse reported 11.7 breaths a minute: its gaps between inhales split into two groups (4–5 s and 9–10 s), and its hover lines showed inhales as short as 1.4 s. It counts slow breathing about twice. Real chest motion is larger and uneven, and it carries heartbeat bumps that the 1-second smoothing barely removes.

This retune gets ground truth from the sitter, who marks each in-breath with a key during a few still sits, then tunes the detector until it agrees with the marks. Every sit keeps its raw data, so once the analysis version changes, old sits are re-read and their seals redraw.

**Success**, for each marked sit:
- pulse's breath rate is within 0.5 breaths a minute of the marked rate, both over the whole sit (the bar the simulator tests already hold);
- after the sit's first minute, at least 90% of the marks are matched by a detected inhale from 3 seconds before the mark to 1 second after;
- after the sit's first minute, no more than 10% of detected inhales match no mark;
- the simulator's truth tests (`crates/pulse-core/tests/analysis_truth.rs`) still pass.

**Out of scope:** marking breaths in the browser; breathing derived from the ECG; marking out-breaths as well; choosing a real sit as the website's example seal (a small follow-up once 0.1.1 is out).

## 2. Marking breaths

`pulse sit --mark-breaths` is a hidden flag, like `--raw-log`: a tuning tool, not a feature. While sitting (after Begin, before the closing bell), Space marks the start of an in-breath. Nothing changes on screen, so marking doesn't draw the eyes open; the arrival line adds "· marking breaths" so the sitter knows the mode is on. Marks before Begin or after the sit ends are ignored.

Each mark is written as it happens to `marks/<sit id>.jsonl` in the data directory (`~/.local/share/pulse/marks/`, beside `sits/` and `raw/`), one line per mark: `{"at": <seconds>}`, on the same clock as the session's samples and events. A sit cut short and recovered keeps its marks, since it keeps its id.

The session format doesn't change: marks live beside the sit, not in it. pulse 0.1.0 and the website can't read an event type they don't know, so a mark inside the session would make a marked sit unreadable to them.

## 3. Fixtures and the score

**Fixture builder.** `cargo run --example breath_fixture -- <sit file> <marks file> <name>`, beside the existing `examples/zip_fixtures.rs`, reads a marked sit and its marks file and writes `crates/pulse-core/tests/fixtures/breath/<name>.json`, holding only the sit's length, the accelerometer's rate and range and its frames (time and samples), the heart-rate samples (time, bpm, beat-to-beat intervals, contact), the marks, and any stretches where breaths went unmarked, which aren't scored. No ECG, no date, note, practice or device id. The heart-rate stream is there because the breath stage uses heartbeats to decide which direction of chest motion is an in-breath: on the first real sit, 11 of 71 inhales moved without it, so a motion-only fixture wouldn't replay what pulse does on a real sit. A ten-minute sit makes about 500 KB (513 KB for the first real one). The author consented to committing these to the public repository (2026-12-23), heart-rate stream included.

**The sits.** Three, each about ten minutes, still, marking every in-breath: `natural` (breathing as it comes), `slow` (deliberately slow) and `shifting` (natural, with a few shifts of posture, so movement handling is checked against real movement). The author's natural breathing was about 4.5 breaths a minute and their slow breathing about 2 a minute (30-second breaths); in the slow sit a browser tab took the keypresses for a while, and the author chose to keep it with its three unmarked stretches left out of the scoring.

**The score.** A pure function in `pulse-core` takes the detected inhales and the marks and, after the first 60 seconds, pairs each mark with at most one detected inhale from 3 seconds before it to 1 second after (a mark trails its inhale by the sitter's reaction time, about 1.3 s on the author's sits; the window was centered there on the final review's evidence, with the author's agreement, so a late detector isn't favored). It reports matched, missed and extra counts, and the marked breath rate beside pulse's reported breath rate. The marked rate is the median of 60 ÷ the gap between consecutive marks, over gaps of 1.5–20 s that don't overlap a movement pulse detected: the same rule and the same stretches pulse uses for its own rate, so the two rates measure the same breaths.

**Tests.** `crates/pulse-core/tests/breath_fixtures.rs` holds the bar in §1, one test per fixture, building a session from the fixture's motion and heart rate. Against today's detector they are expected to fail, at least on `slow`; that failure is the tuning's starting point.

**Report.** `cargo run -p pilgrim-pulse-core --example breath_score` prints each fixture's numbers, so each change is judged by how it moves them, not only by pass or fail.

## 4. Tuning and release

**Order:** the marking mode and the fixture builder on a branch; the author records the three sits with a build of it (run from this session as on 2026-12-23, or in their own terminal); the fixtures are committed and their tests fail; then the tuning.

**Tuning** keeps the breath stage's shape (detrend, the chest's principal axis, smoothing, rise-and-fall tracking) and changes one thing at a time, each judged by the score, with the simulator tests kept green. The likely changes: stronger smoothing, so heartbeat bumps can't split a breath; a rise-and-fall threshold set by the breath's own size rather than the signal's overall strength, which movement and bumps inflate; and a minimum gap between inhales drawn from the recent pace. If these can't reach the bar, the stage is rewritten as a band-pass filter with adaptive peak detection; if three approaches fail, the work stops for a decision.

**The live scene.** The same breath stage draws Corona's breathing and the live seal, so a real sit afterward checks that the live picture still breathes with the sitter.

**Longer breaths.** Breath cycles count from 1.5 to 40 seconds, not 20 (`MAX_CYCLE_SECS` in `crates/pulse-core/src/analysis/coupling.rs`), so breathing as slow as 1.5 a minute gets a rate and dashes; the author chose this after their slow sit came in at 2 a minute. The detrend window (20 s today) must grow past the longest breath, or it flattens the breath itself.

**Old sits.** `ANALYSIS_VERSION` (in `crates/pulse-core/src/analysis/summary.rs`) goes from 2 to 3, so every stored summary, in the CLI's index and the browser's storage, is recomputed, and old seals redraw.

**Release 0.1.1.** The versions of both crates and the web app go to 0.1.1 together (`tests/version.rs` and `scripts/check-versions.sh` hold them in step); the README's status line drops "breath counting runs high"; then `git tag -m "pulse 0.1.1" v0.1.1`. The release workflow publishes both crates through Trusted Publishing and pushes the formula; no hand steps.
