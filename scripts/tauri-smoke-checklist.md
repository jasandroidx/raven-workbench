# Tauri smoke checklist (human, by eye)

Nothing on this list has been executed by the QA lane. Each item is what a person must
look at; a green test suite does not substitute for any of them.

Prerequisites: the Tauri lane's worktree is merged, `npm ci` has run, and the mini-pack
exists (`node scripts/make-mini-pack.mjs /tmp/raven-pack`).

| # | Step | Pass looks like | Notes |
|---|---|---|---|
| 1 | Run the shell (`npm run tauri dev`, or the lane's documented command). | A window opens with the workbench UI, not a browser tab. WebKitGTK is what renders it. | Record the exact command and any console output. |
| 2 | Reference folder → pick the mini-pack root. | The folder validates; the header says the pack is a fixture pack, and no error is shown. | Try an empty folder too: it must say what is missing, not look stuck. |
| 3 | Browse the fixture creature. | The 2×2 amber icon renders from `icons/items/raventest.png` via `ravenpack://`, not a broken image or a blank plate. | Open devtools only if it does not. |
| 4 | Open the Bench for `RAVENTST`. | The atlas frame draws: an amber 2×2 block from `atlases/page-0001.png`, cropped by its rect. | A stretched or all-transparent frame means the rect or page failed. |
| 5 | Quit and relaunch. | The catalog is there before the import runs: a record query answers, and the import strip does not repeat the whole import. | This is the DB export/restore path. |
| 6 | Ask the shell for a traversal path (devtools: `fetch('ravenpack://localhost/icons/../../etc/passwd')`). | Refused, with a clear error. No file contents. | The Rust unit test must cover the same table as `tests/platform/packRef.test.ts`. |

Also worth a look, once, because WebKitGTK differs from Chromium:

- the sqlite-wasm worker actually starts (import completes);
- fonts load (no fallback serif flash);
- a second folder pick replaces the first pack cleanly.
