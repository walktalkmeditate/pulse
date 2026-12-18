# pulse Stage 3c: Export and import — design

Status: approved in conversation on 2026-12-17. Parent spec: `docs/superpowers/specs/2026-12-16-pilgrim-pulse-design.md` (section 3, "Export and import"). Builds on `docs/superpowers/specs/2026-12-17-pulse-stage-3b1-open-design.md` (`pulse open`, its API and its security checks).

## 1. What this stage delivers

Sits move between machines, and between the CLI and the web app, as one export and one import.

- **CLI:** `pulse export` writes a zip of every sit, or copies one session file; `pulse import` adds sits from zips and session files.
- **Dashboard:** "export all sits · import sits" on the home page, done by `pulse open` with the same code as the CLI.

Until Stage 4 the web app runs only through `pulse open`, so its export and import work on the CLI's own sits folder. Stage 4 points the same buttons at browser storage; only the store behind them changes.

**Success:** a zip exported by `pulse export` from one folder, imported through `pulse open` into a second, exported again through `pulse open`, and imported by `pulse import` into a third leaves all three folders with the same sits.

## 2. Decisions

- **Scope (option a):** CLI commands plus dashboard buttons, with the work done by the CLI. The zip and import rules live in the CLI, not the core; Stage 4 adds browser-side zip handling when there is browser storage to fill.
- **Zip library (option A):** the `zip` crate, with only its Deflate feature, as a CLI dependency. The core stays dependency-free beyond `serde` and `serde_json`.

## 3. Export

**`pulse export [SIT] [--to PATH] [--simulated]`**

- Without `SIT`, writes a zip of every sit:
  - Entries are `sits/<name>.pulse.json`, each the file's bytes exactly as on disk, compressed with Deflate. Unzipping gives a `sits/` folder like pulse's own.
  - Every `*.pulse.json` in the sits folder is included, unreadable ones too: they are the user's files, and an export is a backup. The index, hidden files and the trash are left out.
  - The file is `pulse-sits-YYYY-MM-DD.zip` (today's local date) in the current folder.
- With `SIT` (`last`, a file name, or a path, found as `pulse summary` finds one), copies that session file under its own name.
- `--to PATH` names the destination: an existing folder puts the file inside it; anything else is the file's name.
- An existing file is never overwritten: the name gets `-2`, `-3`, and so on before its extension.
- The zip is written to a hidden temporary file beside the destination and renamed into place, so a failed export never leaves a file that looks complete.
- It prints one line: `exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)`, or `exported 2026-12-17_0640_zazen.pulse.json to …` for one sit.
- With no sits: `no sits to export`, nothing written, exit 0.
- `--simulated` exports the simulated sits.

## 4. Import

**`pulse import FILES... [--simulated]`** takes any mix of zips and session files.

### What is read

- A file is a zip when it starts with `PK\x03\x04`; anything else is read as a session file. Names and extensions are never trusted for this.
- From a zip, only entries whose name ends in `.pulse.json` are read. Folders and every other entry are ignored.
- Entries that macOS adds when it zips a folder are skipped without a word: any entry under `__MACOSX/`, or whose last path part starts with `._`.
- An entry whose stated uncompressed size is over 512 MB is refused as "too large to be a sit" without being read. Every entry is read through a limit of 512 MB + 1 byte, so one that claims less but holds more is refused too. (A 24-hour sit is about 200 MB.)

### Checks, all before anything is written

- Every given path must exist and be readable; otherwise the import stops, names the path, and writes nothing.
- Each candidate must open with `Session::from_json` (valid JSON, a pulse session, a version this pulse reads) and give a name with `file_name(started_at, practice)`. One that fails is listed with that error's own wording, and the rest carry on.
- A zip that can't be opened is listed as `<file>: not a zip pulse can open (<reason>)`; nothing from it is added.
- A sit whose `id` is already in the sits folder, or that appeared earlier in this same import, is skipped and counted.

### Writing

- Paths inside a zip are never used. Each sit is written as `file_name(started_at, practice)` inside the sits folder, with `-2`, `-3`… if that name is taken, exactly as `pulse sit` names a new sit.
- A practice's part of a file name is at most 48 characters (for every sit, not only imported ones), so a long practice name never makes a name the file system refuses.
- The original bytes are written, not a re-serialized session, so nothing in the file is lost.
- Each sit goes to a hidden temporary file, is synced, and is renamed into place; the folder is synced after.
- If a write fails partway through an import, the sits already written stay, the failure and its reason are reported, the remaining sits are not added, and no temporary file is left behind.
- A sit in the trash does not count as present; importing it adds it back.

### The report

```
added 12 sits · 3 were already here
couldn't read 1:
  2026-11-03_0700_zazen.pulse.json: made by a newer pulse; update to open it
```

- Names in the "couldn't read" list are the file's or the entry's own name, shown as text.
- `pulse import` exits 0 whenever the import ran, including when some files couldn't be read; it exits non-zero only when it couldn't run (a missing path, an unreadable sits folder, a failed write).
- `--simulated` imports into the simulated sits.

### Ids in the index

Index entries gain the sit's `id`, so import learns which sits are present without opening their files. An index without ids fails to parse and rebuilds once, as when seals and curves were added.

## 5. `pulse open`

Both endpoints sit behind the same token, Host check, headers and policy as the rest of the API.

- **`GET /api/export`** builds the zip with the same code as `pulse export` into a hidden temporary file in the data folder (the sits folder's parent), streams it as `application/zip` with `Content-Disposition: attachment; filename="pulse-sits-YYYY-MM-DD.zip"`, and deletes the temporary file once sent, or once the browser gives up, even before the zip is ready. With no sits it answers 409 with `{ "error": "no sits to export" }`, which the page shows as it is (a 404 would read as "That sit isn't here anymore.").
- **`POST /api/import`** takes one file per request as the raw body, up to 4 GB; a larger body answers 413 with `{ "error": "too large to import" }` and leaves nothing behind. The `X-Pulse-File-Name` header carries the file's original name, percent-encoded, used only to label the report. The body is written to a hidden temporary file in the data folder, imported with the same code as `pulse import`, deleted, and answered with the report:

  ```json
  { "added": ["2026-11-03_0700_zazen.pulse.json"], "skipped": 3, "invalid": [{ "name": "…", "reason": "…" }] }
  ```

  A failure that stops the import answers 500 with `{ "error": … }` naming what was added before it. Imports run one at a time, so a second one, from another drop or another tab, sees what the first added.

## 6. The dashboard

- The home page gains "export all sits · import sits" at its foot, just above the footer and its hemisphere switch.
- **Export all sits:** a toast "Gathering your sits…" that stays until the zip has come (a large export outlasts a toast), then "Downloaded pulse-sits-YYYY-MM-DD.zip". The zip is saved through the existing download helper under the server's file name.
- **Import sits:** a file picker for `.zip` and `.pulse.json` files, several at once. Files dropped anywhere on the home page take the same path. A dropped folder (Safari unzips downloads by default) is not sent; it is listed under "Couldn't import" as "a folder; drop the zip, or the sits inside it", and the files dropped beside it still go.
  - Files are sent one at a time, in the order given, so a sit appearing in two of them is skipped the second time.
  - A file over 4 GB is never sent: it is listed under "Couldn't import" as "too large to import here (over 4 GB); use pulse import". The server also refuses a body by its stated length before writing any of it.
  - While sending: a toast "Importing 2 files…", which stays until the summary replaces it.
  - After: a toast "Added 12 sits · 3 were already here" (or "Nothing new to add"), and, if any file couldn't be read, a "Couldn't import:" list with each name and reason above the wall, like the wall's "Couldn't read" list. It stays until the home page is next drawn.
  - The wall is then drawn again from a fresh listing, so the new sits appear.
- Errors use the page's existing plain messages: a key that no longer works, `pulse open` having closed, or the server's own reason.
- Names and reasons are always text, never markup.
- `FolderStore` gains `exportAll(): Promise<{ blob, name }>` and `importFile(file): Promise<ImportReport>`; Stage 4's browser store implements the same two.

## 7. Errors

| Situation | What happens |
|---|---|
| A path given to `pulse import` is missing or unreadable | Stops before writing anything, naming the path. |
| A file is neither a zip nor a session | Listed under "couldn't read" with the session reader's reason. |
| A zip is broken or truncated | Listed as "not a zip pulse can open (…)"; nothing from it added. |
| An entry is over 512 MB, stated or actual | Listed as "too large to be a sit". |
| A write fails partway | Report names what was added and the reason; the rest stay out; no temporary files left. |
| The export destination can't be written | The error names it; a half-written zip is removed. |
| No sits | `pulse export` and the dashboard say "no sits to export"; nothing written. |

## 8. Testing

- **CLI (Rust):**
  - An export imported into an empty folder gives the same files, byte for byte, under the same names.
  - `pulse export last` copies the one session file; `--to` a folder or a file name; never overwriting.
  - A second import of the same zip adds nothing and counts every sit as already there.
  - A zip with `../../evil.pulse.json`, `/abs/x.pulse.json`, `__MACOSX/…`, `._x.pulse.json` and a `.txt` writes only derived names inside the sits folder.
  - An entry claiming 2 GB is refused without being read; one whose data runs past 512 MB is refused.
  - A newer-version file and a non-session file are listed with their reasons while the rest import.
  - Two copies of one `id` in one zip add it once.
  - A missing path writes nothing.
  - A write failure leaves no temporary file and reports what was added.
  - Index entries carry ids; an index without them rebuilds.
- **API:** `GET /api/export` returns a zip of the sits with its attachment name, and leaves no temporary file even when abandoned before the zip is ready; `POST /api/import` answers the report, accepts a body well over 2 MB, refuses one over its limit with 413, answers 500 naming what was added when a write fails, and refuses requests without the token or with a foreign Host.
- **Round trip:** `pulse export` from folder A → `POST /api/import` into folder B → `GET /api/export` from B → `pulse import` into folder C; A, B and C hold the same sits.
- **Web (Vitest):** the import flow sends files one at a time and shows the summary and the "Couldn't import" list; dropped files take the same path; export saves the blob under the server's name; names stay text.
- **By eye:** both buttons in headless Chrome against scratch folders.

**Review focus:** hostile entry names; zip bombs; an `id` appearing twice; a disk that fills mid-import; zips made by Finder; very large uploads to `pulse open`.

## 9. Not in 3c

- Browser storage and its export and import (Stage 4).
- Importing into the trash, or merging a sit that is already present.
- Exporting the trash.
- Sample sits (Stage 5).
