# Real-strap checks

Everything in pulse so far was built and checked against a simulated strap. These
are the checks only a real Polar H10 can answer, gathered from Stages 1 to 4b. Note
what happened at each one, especially anything that surprised you, and send the
notes with the logs described at the end.

## Before you start

- A fresh CR2025 in the strap, and the electrodes wet.
- Close Polar Beat, Polar Flow, or a watch that might be holding the strap: it
  talks to one app at a time.
- Install the CLI from source (see the README), or run it from the repo with
  `cargo run --` in place of `pulse`.

## In the terminal

1. With Bluetooth off, `pulse devices` says "Bluetooth is off. Turn it on and try
   again." and exits with status 1.
2. On macOS, if the terminal app doesn't have Bluetooth permission yet,
   `pulse devices` names the app and the System Settings path. Grant it and carry on.
3. With the strap on, `pulse devices` finds it and remembers it:
   `~/.local/share/pulse/state.toml` holds `device = "Polar H10 …"`.
4. `pulse sit --minutes 2 --practice breath --verbose`: "listening for your heart…",
   then `breath · 2 min`. Enter rings the bowl, Corona moves with your heart and
   breath, `t` shows the time, the closing bell rings at 2:00, the seal is revealed,
   the note prompt appears, and a `saved …/sits/YYYY-MM-DD_HHMM_breath.pulse.json`
   line prints.
5. The same with `--scene darkroom`: a dot beating with your heart, then the seal
   developing out of the paper.
6. Open the saved file. It should have `heartRate` samples about once a second,
   `ecg` and `accelerometer` frames, and `bell` and `closing-bell` events.
   **If `accelerometer` has no frames** and the log in `~/.local/share/pulse/logs/`
   says "compressed PMD frame for measurement 2", stop there and tell me: the strap
   sends compressed motion frames, and pulse needs to learn to read them before
   breath can work.
7. Start `pulse sit`, press Enter, then close the terminal window. In a new one,
   `pulse sit` offers to recover the sit; answer `y` and check the recovered file.
8. Take the strap off for 20 seconds mid-sit, then put it back. Nothing appears on
   screen; the saved file has `contact-lost` and `contact-restored` events.
9. Turn the Mac's Bluetooth off for 10 seconds mid-sit (or walk out of range), then
   back on. The saved file has `disconnected` then `reconnected`, and heartbeats,
   ECG and motion all carry on after `reconnected`.
10. In kitty, Ghostty, WezTerm or iTerm2 the scene and the seals are real images;
    elsewhere they're braille. `pulse wall` shows your recent seals.
11. `pulse summary last` against how the sit felt: count your breaths for one
    minute during a sit and compare it with the breath rate pulse reports, and
    see whether the settling time seems right.
12. `pulse open`: the sit's page, hovering a dash, choosing a ring, the ink scroll,
    the braid, the cloud, the details, and each download.

## In the browser

On a computer, in Chrome (and Edge, if you have it), at
[pulse.pilgrimapp.org](https://pulse.pilgrimapp.org):

1. Begin a sit, then Connect the strap. The browser's picker lists it, the page
   says "Connecting to the strap…", then arrival and Begin: the bell, fullscreen.
2. A timed sit of five minutes ends with the closing bell, the reveal, and the note.
   Save takes you to the sit's own page.
3. Take the strap off and put it back mid-sit: nothing on screen, and the sit's page
   shows breath dashes again afterward.
4. End a sit early: a key, then `q` (or Enter) while the corner shows.
5. Close the tab mid-sit, then open the site again: the sit cut short is offered
   with **Recover it**, and comes back.
6. Export all sits, `pulse import` the zip, and find the same sits in `pulse open`.
7. Note whether the browser asked to keep pulse's data, and what it said.

On Android, in Chrome:

8. A ten-minute sit: "Keep this page open; the screen will stay on." at arrival, the
   screen staying on throughout, and Save or Skip on the note.
9. Mid-sit, switch apps or lock the phone for a moment, then come back: note what
   happened to the sit. A phone can pause a tab in the background, and this tells
   us how far that goes.

In Safari or Firefox, which can't record:

10. Begin a sit says recording needs Chrome or Edge; reading and importing sits work.

## Two decisions only you can make

- **A test fixture.** May about 20 seconds of your real heart data be committed to
  the public repository, so the tests replay real packets? (Stage 1, Task 12.)
- **Sample sits.** May a few of your real sits replace the simulated example seal
  on the website's first visit?

## What to send

- For each check: fine, or what happened instead.
- From the terminal: the `--verbose` log in `~/.local/share/pulse/logs/`, and, if
  you're willing, the sit's session file. Neither goes into the repository without
  your say.
- From the browser: anything odd, with the console lines that start with `pulse:`
  (in DevTools, with the log level set to include Verbose).
