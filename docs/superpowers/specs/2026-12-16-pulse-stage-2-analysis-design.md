# pulse Stage 2 (Analysis) — Design

**Date:** 2026-12-16
**Status:** Awaiting review
**Parent spec:** `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (section 4 is the source of these rules; this document pins down what it left open)

## 1. Goal and scope

Turn a recorded sit into understanding: corrected beats, heart rate, HRV, breath, movement, how heart and breath move together, settling time, and a per-sit summary. The analysis runs in the pure core, so the CLI, the web app, and later the live scenes all get identical results.

**In scope**
- A streaming analysis pipeline in `pulse-core`.
- A per-sit `Summary` with an analysis version.
- `pulse summary` in the CLI, backed by a rebuildable `index.json`.

**Out of scope**
- ECG analysis (recorded, still unused).
- Any change to what the screen shows during a sit. The Darkroom dot keeps using raw beats.
- Scenes, the dashboard, and the web app.

**Success**
- The simulator's ground truth (`pulse_core::sim::body`) comes out within the tolerances in section 8.
- Feeding data in any chunk size gives identical output.
- Summaries of the author's real sits look plausible once a strap is available again.

## 2. Structure

```
crates/pulse-core/src/analysis/
├── mod.rs        Analyzer (the pipeline), Output, Analysis, analyze(&Session)
├── beats.rs      beat times from RR intervals, correction, gaps
├── hrv.rs        smoothed heart rate, rolling RMSSD, low-signal stretches, whole-sit RMSSD and SDNN
├── breath.rs     accelerometer → live breath signal and inhale/exhale events
├── movement.rs   movement spans
├── coupling.rs   heart-rate swing per breath, in-step stretches
└── summary.rs    settling time, medians, Summary, ANALYSIS_VERSION
```

### Pipeline API

- `Analyzer::new() -> Analyzer`
- `push_heart_rate(&mut self, sample: &HeartRateSample) -> Vec<Output>`
- `push_acc(&mut self, frame: &AccFrame) -> Vec<Output>`
- `push_event(&mut self, event: &Event) -> Vec<Output>`
- `finish(self, duration_secs: f64) -> Analysis`: flushes what is still buffered, then computes the whole-sit results. `Analysis` is `{ outputs, measures, skipped }`.
- `Summary::new(session, measures, duration_secs)` adds the sit's practice and start time; `summarize(session)` does `analyze` plus `Summary::new` in one call for `index.json`.
- `analyze(session: &Session) -> Analysis`: replays a saved session through the same pipeline in time order. The duration is the `at` of the `closing-bell` or `ended-early` event, or else the largest `at` in the session.

`Output` variants:

| Variant | Meaning |
|---|---|
| `Beat { at, rr_ms, corrected }` | one corrected beat, emitted about 5 beats late |
| `HeartRate { at, bpm }` | smoothed heart rate, once a second |
| `Rmssd { at, ms }` | rolling RMSSD every 10 s; `ms` is `None` when the window is low signal |
| `LowSignal { start, end }` | a merged low-signal stretch |
| `Breath { at, value }` | the live breath signal, 10 per second, scaled to about −1…1 |
| `BreathEvent { at, kind }` | `Inhale` (a low point) or `Exhale` (a high point) |
| `Movement { start, end }` | a movement span |
| `Swing { start, end, bpm }` | heart-rate swing for one breath cycle |
| `InStep { start, end }` | a run of in-step breaths |

`Analysis.outputs` holds every output in emission order. `Analysis.measures` holds the section 5 fields except `practice` and `durationSecs`, which `Summary` adds.

### Time

- All times are seconds since the opening bell, matching the session file.
- **Beat times** are the running sum of RR intervals. The sum is anchored so the last beat in the first packet ends at that packet's arrival time. If the running sum drifts more than 2 s from a packet's arrival time, it re-anchors there, so gaps stay gaps.
- **Accelerometer sample times** use the H10's device clock. Sample `i` of a frame with `n` samples is at `device_seconds(frame) − (n − 1 − i) / 50`. The offset between device time and session time is fixed once, from the first frame: `first.at − device_seconds(first)`.

### Gaps

- A gap is any of:
  - a `contact-lost` → `contact-restored` span;
  - a `disconnected` → `reconnected` span;
  - a heart-rate sample with `contact: false`;
  - a re-anchor (above).
- Correction, HRV windows, swing, and in-step never span a gap.

### Determinism

The analysis never reads a clock and uses no randomness. Output depends only on the order of inputs, never on how they are chunked.

## 3. Beats, correction, and HRV

### Correction

- Each beat is compared with the median of the 11-beat window centered on it (5 on each side, within one gap-free run).
- A beat is corrected when either holds:
  - it is further from that median than the larger of 20% of the median and 3× the quartile deviation (half the spread between the 25th and 75th percentiles) of up to the previous 90 beats plus the window;
  - its RR is outside 300–2000 ms.
- The spread is measured over the long lookback so that a short cluster of faulty beats can't widen its own allowance. Each run waits until it has 30 beats before deciding any, so the spread is never estimated from a handful of beats.
- The quartile allowance keeps genuine breathing swing from being "corrected". With strong swing during slow breathing, the longest beats of each breath can sit more than 20% above the window median. The simulator showed the plain 20% rule correcting about 3% of perfectly clean beats, exactly at the swing's peaks. A missed beat (double interval) or an extra beat (half interval) still stands far outside the allowance.
- A corrected beat's RR becomes the mean of the nearest accepted beat on each side within the window. If there isn't one on both sides, it becomes the window median. The beat count is unchanged and the beat is flagged `corrected`.
- Near run edges, the window uses whatever neighbors the run has, as long as there are at least 5 beats.
- A run with fewer than 5 beats is emitted uncorrected and marked low signal.

### Smoothed heart rate

- Once a second, `60000 × beats / Σ rr_ms` over corrected beats in the trailing 5 s: beats per minute weighted by time.
- Averaging each beat's own rate instead would lean high whenever heart rate swings, because more beats fall in the fast part of each breath. On the simulator that raised the plateau by about 0.65 bpm and moved settling time 30 s early.
- There is no point when that window holds no beats.

### Rolling RMSSD

- Every 10 s, over the trailing 60 s of one gap-free run.
- `ms` is `None` when either holds:
  - the run covers less than the full 60 s;
  - more than 20% of the window's beats were corrected. Such a window is also marked low signal.
- Overlapping or touching low-signal windows merge into `LowSignal` stretches.

### Whole-sit HRV

- RMSSD and SDNN are computed over every beat outside low-signal stretches.
- Successive differences are taken only within a run.
- With less than 60 s of such beats, the result is `TooShort`.

## 4. Breath and movement

### Breath axis

- Each axis has its trailing 20 s mean subtracted.
- Each axis is then smoothed with a 1 s moving average, which averages out the heartbeat's own chest vibration.
- Once a second, the dominant direction of the last 30 s of smoothed samples is found: the principal eigenvector of their 3×3 covariance, by power iteration.
- Each new direction keeps the sign that agrees with the previous one, so the signal never flips.
- The breath signal is the smoothed sample projected onto that direction.

### Which way is in

- Chest motion alone can't say which direction is an inhale, and the strap may be worn either way up.
- The heart can: it speeds up on the inhale. Every 10 s, pulse correlates the smoothed breath signal with heart-rate deviation over the last 60 s. Heart-rate deviation is each corrected beat's own heart rate (`60000 / rr_ms`, placed at the middle of its interval) minus the mean over the trailing 30 s. The breath signal is read at the same moment, allowing for its 0.5 s smoothing delay. Per-beat values are used because the 5 s smoothing of the 1 Hz series would wash out the swing at faster breathing and shift it in time.
- If the correlation is below −0.2, the breath signal's sign is flipped from then on. Between −0.2 and 0.2 the sign is kept.
- A beat takes part only once the accelerometer stream is 15 s past it, so the moment of any flip depends on the data alone, never on how frames and heartbeat packets happened to interleave.
- Before the first decision, the sign makes the direction's largest component positive.
- The Analyzer feeds its corrected beats into the breath stage for this.

### Live breath signal

- The projected smoothed signal, about 0.5 s behind real time.
- Emitted every fifth sample (10 per second).
- Divided by 1.5× the RMS of the last 30 s and clamped to −1…1.

### Breath events

- A hysteresis turning-point detector runs on the smoothed signal.
- A high (exhale start) is confirmed when the signal falls from its running maximum by `h`. A low (inhale start) is confirmed when it rises from its running minimum by `h`.
- `h = max(8 mG, 0.5 × RMS of the last 30 s)`. The 8 mG floor keeps slow drift and noise on a still chest from being read as breathing.
- The event time is the time of the extreme minus the 0.5 s smoothing delay.

### Breath cycles

- A cycle runs from one inhale to the next.
- A cycle is rejected when either holds:
  - it is shorter than 1.5 s or longer than 20 s;
  - it overlaps a movement span or a gap.
- Breath rate per cycle is `60 / period`.

### Movement

- Deviation is the length of the vector from the trailing 1 s mean to each sample. A breath barely changes in a second, so deep breathing isn't movement; a fidget or a shift stands out at once.
- A movement starts when the deviation exceeds 60 mG. It ends once the deviation has stayed below 30 mG for 1 s.
- Spans shorter than 0.2 s are dropped. Spans less than 2 s apart merge.

### Without an accelerometer

A session without an accelerometer produces no breath or movement outputs. Its breath fields are `NoBreathData`.

## 5. Heart and breath together; settling; summary

### Swing

- For each accepted breath cycle: `max − min` of `60000 / rr_ms` over corrected beats inside it.
- At least 3 beats are needed.
- A cycle that overlaps a low-signal stretch has no swing.

### In step

- A run of at least 4 consecutive swing-bearing cycles where both hold for every cycle:
  - its period is within 15% of the previous cycle's;
  - its swing is at least 3 bpm.
- The run is emitted when it ends or at `finish`.

### Settling time (at `finish`)

- **Plateau:** the median of the 1 Hz heart-rate series over the second half of the sit.
- **A(t):** the trailing 60 s mean of that series. It is defined only where a full 60 s exists.
- **Settling time:** the first `t` such that `|A(s) − plateau| ≤ 3` for every `s` in `[t, t + 120]`, where `t + 120` must not pass the end of the sit.
- If no such `t` exists, the result is `NoSettlingPoint`. A sit shorter than 5 minutes is `TooShort`.

### Summary

`ANALYSIS_VERSION = 1`. Serialized as camelCase JSON.

| Field | Needs | Otherwise |
|---|---|---|
| `durationSecs`, `practice`, `movementCount`, `correctedPercent`, `lowSignalSecs`, `inStepCount`, `inStepSecs` | nothing | — |
| `meanHeartRate`, `plateauHeartRate` | 60 s of beats | `TooShort` |
| `rmssdMs`, `sdnnMs` | 60 s of clean beats | `TooShort` |
| `breathRate` (median breaths/min) | 3 accepted cycles | `TooShort` or `NoBreathData` |
| `swingBpm` (median) | 3 swings | `TooShort` or `NoBreathData` |
| `settlingSecs` | a 5-minute sit | `TooShort` or `NoSettlingPoint` |

- Missing measures are explicit variants, never zero.
- A measured value is `Measured(f64)`.
- In JSON they look like `{"measured": 48.2}`, `"tooShort"`, `"noBreathData"`, `"noSettlingPoint"`.

## 6. `pulse summary`

```
pulse summary                    list sits, newest first
pulse summary last               details for the newest sit
pulse summary <file or path>     details for one sit
       --simulated               use the simulated sits folder instead
```

**List line.** Date and time, practice, minutes, then the settling, breathing, and swing measures. A missing measure prints its plain words: "no settling point", "too short to say", "no breath data".

```
2026-12-16 07:30  metta        20 min  settled 5:30  6.8 breaths/min  swing 9 bpm
```

**Details.** A header line (practice · local date and time · minutes), the note in quotes if present, then one row per measure. Each row has a plain explanation and no judgment:

```
heart rate        64 bpm on average, settling to 60
settling time     5:30   when your heart rate came within 3 bpm of where it settled
breathing         6.8 breaths a minute   the middle value across the sit
heart and breath  9 bpm   how far your heart rate rose and fell within each breath
in step           3 stretches, 4:10 in total   breaths where heart and breath moved together
HRV (RMSSD)       48 ms   how much the gap between beats changes from one beat to the next
HRV (SDNN)        62 ms   the overall spread of the gaps between beats
movement          2 moments
signal            1.2% of beats corrected; no low-signal stretches
```

Durations print as `m:ss` under an hour and `h:mm:ss` from an hour up.

### `index.json`

- Location: the sits folder. Shape: `{"analysisVersion": 1, "sits": [{"file", "size", "modifiedSecs", "summary"}]}`.
- `pulse summary` re-analyzes a file when it is missing from the index, its size or modified time changed, or the index's `analysisVersion` differs. Entries for files that no longer exist are dropped. The index is written atomically.
- `pulse sit` adds the new sit's entry after saving. If that fails, it warns and the sit stays saved; the next `pulse summary` repairs the index.
- A session file that can't be read or analyzed prints one line naming the file and the reason. The rest still list.

## 7. Errors

- The analysis itself can't fail on a valid `Session`. These are skipped and counted in `Analysis.skipped`:
  - malformed input (frames with a sample count that isn't a multiple of 3, non-finite times);
  - heartbeat samples or accelerometer samples that aren't later than the one before (duplicates, reordering);
  - times outside −60 s to 24 h (corrupt files).
- The sit's length is clamped to 24 h. The CLI reports a non-zero count as a line under the summary.
- File, index, and JSON errors in the CLI carry the path and use `anyhow` context, as in Stage 1.

## 8. Testing

### Simulator ground truth

A 20-minute simulated sit, seed fixed, every stream started at t = 0, with `sim::body` as truth:

| Measure | Tolerance |
|---|---|
| Settling time | within ±30 s of the section 5 rule applied to `body::heart_rate` sampled at 1 Hz without noise |
| Median breath rate | within ±0.5 breaths/min of the median of `body::breath_rate` at the midpoints of the true breath cycles |
| Inhale events | each within ±1 s of a true low point of the chest signal (`breath_phase ≡ 3π/2`); at least 90% of true cycles after the first minute detected |
| Median swing | within ±30% of the median of `2 × body::rsa_amplitude` at the midpoints of the true breath cycles |
| In step | total in-step time at least 50% of the second half |
| Movement | exactly one span, containing `MOVEMENT_AT` and ending within 2 s of `MOVEMENT_AT + MOVEMENT_SECS` |

### Hand-built cases per module

- **Correction:** a missed beat (double RR), an extra beat (half RR), and out-of-range RRs are corrected; the count is unchanged.
- **Low signal:** marked above 20% corrected.
- **Gaps:** never crossed.
- **RMSSD and SDNN:** exact on known sequences.
- **Settling:** never settles gives `NoSettlingPoint`; under 5 minutes gives `TooShort`.
- **Movement:** short twitches are dropped and nearby spans merge.
- **Orientation:** breath on another axis, or inverted, gives the same events (times and kinds) after the first 90 s.
- **No accelerometer:** gives `NoBreathData`.

### Pipeline properties

- **Chunk invariance:** identical measures, and identical outputs once ordered by kind and time, when every accelerometer frame is split into single-sample frames. Emission order itself can differ, because split frames finish sooner relative to heartbeat packets.
- **Determinism:** two runs give identical results.

### CLI

- List and detail formatting, including every missing-measure wording and duration formats.
- Index rebuild: new, changed, outdated, and deleted files.
- An unreadable file gets its own line.

### Other checks

- The core still builds for `wasm32-unknown-unknown`.
- A 60-minute sit analyzes in well under a second in a release build, checked by hand.
