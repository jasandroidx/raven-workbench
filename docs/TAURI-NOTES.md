# Tauri shell notes (Linux)

The desktop shell is Tauri 2 around the existing React/Vite app. It adds three things and
nothing else: a real window, one `ravenpack://` protocol for pack bytes, and a native
folder dialog whose choice is remembered. The catalog stays in the webview's sqlite-wasm
worker; `src/catalog/**` is untouched by this lane.

## Versions (pinned)

| Piece | Version | Why |
|---|---|---|
| `@tauri-apps/cli` (npm) | `2.13.0` | the developer CLI |
| `@tauri-apps/api` (npm) | `2.13.0` | `invoke` for the platform layer |
| `tauri` (crate) | `2.13.0` | runtime |
| `tauri-build` (crate) | `2.8.0` | **not 2.13**: the build crate versions separately, and `2.13` does not exist on crates.io |
| `tauri-plugin-dialog` (crate) | `2.9.0` | native folder picker |

Pinning `tauri-build = "2.13.0"` fails with `failed to select a version`. The crates and
the npm packages share a major, not a version.

## Running it

```bash
npm install                 # worktrees do not share node_modules
npm run tauri:dev           # starts Vite on 5173, then the window
```

The Vite dev server must be on **5173** because `tauri.conf.json` pins `devUrl` to it and
`vite.config.ts` uses `strictPort`. If something else already holds 5173, start Vite on
another port and build the shell against it:

```bash
npx vite --host 127.0.0.1 --port 5174 --strictPort     # in one shell
TAURI_CONFIG='{"build":{"devUrl":"http://127.0.0.1:5174"}}' cargo build --manifest-path src-tauri/Cargo.toml
```

That override is for local spikes only; the committed config stays on 5173.

The web build is unaffected: `npm run build` still runs `tsc && vite build` and produces
`dist/` for `frontendDist`.

## `ravenpack://` rules

One handler (`src-tauri/src/protocol.rs`) serves every icon, atlas page, CSV and manifest
under the chosen pack root. It is the only way the webview reads pack bytes.

- Refs are pack-relative (`icons/items/CBOW01.png`). The URL's single leading `/` is
  stripped by the handler; anything else absolute, any `..` segment, any backslash and any
  NUL is refused with **403** before `fs::read`.
- Percent-decoding happens in the handler, so `%2e%2e%2f` is decoded and then rejected.
  WebKit resolves *literal* `../` in a URL before the request, which lands on a different
  in-root path: that answers 404 and never serves a file from outside the root.
- Symlinks are canonicalized. A link that leaves the root is refused (403); a missing file
  behind such a link is refused too, not turned into a 404 after an outside path was built.
- Directories are refused (404). Missing files are 404. No root configured is 503.
- Responses carry `cache-control: no-store`, `x-content-type-options: nosniff`,
  `access-control-allow-origin: *` (the dev smoke page fetches manifests from the Vite
  origin), and a mime type from the extension.
- CSP: `img-src 'self' blob: data: ravenpack:` and `connect-src … ravenpack:` in both
  `csp` and `devCsp`. No `asset:` protocol is used or granted.
- `$HOME/**` is never granted. The only readable tree is the folder the user picked.

The TypeScript side is `src/platform/tauri/ravenpack.ts` (builds and pre-validates URLs)
and `src/platform/tauri/source.ts` (`TauriPackSource implements AssetSource`, plus
`choosePackFolder()`, `packStatus()` and `validatePackFolder()`).

## Reference folder

`choose_pack_folder` opens the native dialog, validates, and only then remembers the path
(in `settings.json` under the app-config dir, written temp-file + rename). A folder that
does not validate is returned with its problems and is **not** remembered, so the protocol
can never serve an unchecked folder.

Validation identifies CSVs by header columns, never filenames
(`src-tauri/src/validate.rs`), mirrors `docs/PACK-CONTRACT.md`, and reports a readable
reason per missing or ambiguous role. `load_pack_files` then returns `{name, bytes}` with
pack-relative names, which `TauriPackSource.loadPack()` turns into the `File[]` the
unchanged worker import expects.

## What was verified, and how

`cargo test --lib` — **15 passed**: 10 resolver tests (valid path, `./`, `..`, absolute,
backslash, empty, symlink escape incl. missing-behind-symlink, inner symlink, directory,
missing root) and 5 validation tests (columns over names, BOM + uppercase headers, each
missing role, ambiguous role, non-folder).

The window itself was launched headless on this machine:

```bash
npx vite --host 127.0.0.1 --port 5174 --strictPort    # separate background process
timeout 55 dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" \
  env WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1 \
      LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11 \
      RAVENPACK_PACK_ROOT="$PWD/src-tauri/fixtures/pack" \
      RAVENPACK_SMOKE_URL="http://127.0.0.1:5174/src-tauri/smoke.html" \
  ./src-tauri/target/debug/raven-workbench
```

`RAVENPACK_SMOKE_URL` navigates the main window to `src-tauri/smoke.html`, which decodes
bytes through `ravenpack://` and reports through IPC (`[ravenpack-smoke] …` in the log).
That report is the evidence; a launched process is not. Result — **9 of 9 checks passed**:

| Check | Result |
|---|---|
| `protocol-png` | icon fetched, decoded 64×64, 1,024 opaque pixels |
| `img-src` | `<img src="ravenpack://…">` loaded 64×64 under the CSP |
| `atlas-frame` | WebP page decoded 128×64; rect `0,0,64,64` drawn, 10,212 opaque pixels |
| `traversal-refused` | three slash-encoded refs → **403, 403, 403** |
| `traversal-normalised` | literal `../` → 404, body never contained `/etc/passwd` |
| `missing-file` | 404 |
| `csv-role` | `text/csv`, header starts `file,name,xp,gold,hp,ac,ac_nat,thac0,att` |
| `pack-import-files` | 5 files with pack-relative names, non-empty, `icons/manifest.csv` kept its prefix |
| `pack-validation` | fixture: 4 roles found; `/tmp` rejected with "no .csv files in the folder or its icons/ subfolder" |

Not verified, and not claimed: the app window was never seen by a human on the X display —
the run is headless under Xvfb, and there is no screenshot. No click-through of Browse or
Bench happened, because this lane does not own `src/features/**`.

## Catalog cache

The slice now persists the catalog. On launch the webview asks `pack_status`, reads the
remembered pack's `manifest.json`, and requests
`<app-data>/catalog/<packId>/<extractorVersion>.sqlite` through `load_catalog_cache` (a raw
`tauri::ipc::Response`). A hit is reopened by the worker's `restore` message, which returns
the `import_summary` stored in the same database; queries wait on that restore. A miss
imports the pack, exports the database (`export`), and sends the bytes to
`save_catalog_cache` as a raw IPC body with the keys in headers; the shell writes a temp
file, fsyncs, and renames it into place. Both keys are validated as plain path segments,
so a manifest cannot point the cache outside the app-data dir, and an empty image is
refused so a failed export cannot erase a good cache.

The cache is advisory. An image records the manifest `packId` it was imported from, and
the worker refuses one that names a different pack before it becomes the loaded catalog; a
missing manifest, unreadable cache, stale schema or mismatched image all fall through to a
normal import instead of failing the launch. A pick is only cached when its manifest sits beside the role files that were
actually imported, so a parent folder holding two packs cannot cache one under the
other's key.

The remembered root still comes from `settings.json` or `RAVENPACK_PACK_ROOT`; the browser
folder input does not write it, so a desktop launch with no remembered root stays empty
until the native picker is wired into the UI. Art is not restored either: the UI looks up
icons by `File` handle, so a restored catalog shows records while plates stay empty until
the Tauri asset source is joined to that path.

Evidence: `catalog_cache` unit tests (round trip, replace, key escape, empty image),
`src/catalog/worker/__tests__/cache.test.ts` (export → restore keeps rows, FTS and the
summary; stale and non-SQLite images are refused), and a logged real launch. First run:
`catalog cache miss` then `cached catalog … (253952 bytes)`, window showing the fixture's
`1 creatures` / Ankheg row. Restart: `catalog cache hit … (253952 bytes)`, no write, the
same cached file's mtime, and the same row restored without a re-import. The binding was
observed too: after a hot reload of the new code, the old image (no manifest id) was a hit
that boot refused, re-imported once and rewrote the cache; the next restart hit and wrote
nothing again.

The art half (`ravenpack://` icon + atlas frame + traversal refusal) was already done; the
UI's icon lookup still speaks `File` handles, so a restored catalog shows records while
icons stay on the browser pick path until the two are joined.

## Building the installers (build host)

This laptop has ~700 MiB free RAM; bundling belongs on a machine with more.

```bash
npm ci
npm run build                       # tsc && vite build → dist/
npm run tauri:build                 # tauri build --bundles deb,appimage
# artefacts:
#   src-tauri/target/release/bundle/deb/*.deb
#   src-tauri/target/release/bundle/appimage/*.AppImage
```

Release prerequisites on that host are the same apt set as development
(`libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libxdo-dev`, `librsvg2-dev`,
`libayatana-appindicator3-dev`, `pkg-config`, `patchelf`). An AppImage built on Ubuntu
26.04 is not guaranteed on older glibc; ship the `.deb` if that matters.

## Icons and fixtures

`src-tauri/icons/*.png` and `src-tauri/fixtures/pack/**` are generated by
`python3 src-tauri/fixtures/make_fixture.py` (Pillow). The fixture is synthetic: one item
icon, one two-frame WebP atlas page, the four record CSVs with their real header columns,
an icon manifest, `art/animations.json` and a checksummed `manifest.json`. No game art is
committed anywhere in this lane.
