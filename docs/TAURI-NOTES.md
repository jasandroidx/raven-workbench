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

## Still missing from the vertical slice

The DB export/restore step needs `db.exportBytes()` and `openDatabaseFromBytes(bytes)` in
`src/catalog/worker/sqlite.ts`, which belong to the catalog lane. `TauriPackSource` carries
a narrow TODO with the exact signatures and the intended cache path
(`<packId>/<extractorVersion>.sqlite`, temp file + rename). Until then the slice is:
folder → validated → `File[]` → (worker import, unchanged) whereas the art half
(`ravenpack://` icon + atlas frame + traversal refusal) is done.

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
