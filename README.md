# Raven Workbench

A local-first workbench for Infinity Engine art, sound and spell data — and for making
something of your own out of it.

Four screens, one shared data model:

- **Browse** — search every creature, item, weapon and spell in an extracted data pack.
  Inspect a record, see its icon, and follow it to the visual archive.
- **Play** — the animation bench. Pick a creature sequence and play it at a real zoom, turn
  it through the card's own facing frames, and pick one of the card's BAM strips; pick a
  spell to see its `.spl` facts beside a cast stage; open any card WAV/WAVC clip with a
  waveform.
- **Bench** — the folder player. Point it at a folder of pre-rendered `<BAM>_fN.png` frames
  (and an optional spell→animation map) and step through them.
- **Forge** — open the game's files themselves: decode a `.bam`, play it, paint on its
  frames, and export the result. Play `.wav`/`.wavc` clips with a waveform. Attach an
  animation and a voice to a spell, preview the cast, and export the spell.

Nothing is uploaded. Files are decoded in the tab, edits live in this browser, and every
export is a normal download.

Play reads the served card directly. Its creature reel rotates through the card's nine
facing stems — real frames, not a transformed image — and its BAM tab decodes all 84 card
strips in the page. The pack names no actions and maps no creature or spell to a BAM, so
those lists stay numbered and the spell stage labels its cast strip and clip as preview
attachments rather than the spell's own game data.

## What the Forge handles

| Input | What happens |
|---|---|
| `BAM ` + `V1  ` | Decoded in the browser: header, 256-colour palette, RLE frames, cycles, anchors. |
| `BAMC` | Inflated with the platform's zlib and decoded the same way. |
| `BAM ` + `V2  ` | Decoded: each frame entry names a run of rectangles cut from external `MOSxxxx.PVRZ` pages, which are zlib-inflated, DXT-decoded (BC1/BC3) and composited. Pick the BAM with its pages. |
| `PVRZ` | A texture page: read only as part of the BAM v2 that references it, and reported on its own rather than opened. |
| `<stem>_f<N>.png` sets | Grouped per folder, ordered by frame number, one sequence. |
| single `.png` | A one-frame document — item and weapon icons can be painted too. |
| `RIFF`/`WAVE` | PCM 8/16/24/32, IEEE float32, IMA ADPCM (0x11) and MS ADPCM (0x02). |
| `WAVC` (RIFF inside) | Unwrapped and decoded. |
| `WAVC` (Interplay ACM) | Decoded in the browser by this repo's clean-room ACM decoder: real duration, channels, waveform, Web Audio playback and a 16-bit RIFF WAV export of the exact decoded samples. |
| Ogg / MP3 / FLAC | Handed to the browser's own codec and played. |
| `SPL ` + `V1  ` | Decoded as data: type, school, secondary type, level, casting graphics, spellbook-icon and completion-sound resrefs. An edit patches a copy of the header, so extended headers and every unknown byte survive the export. |

Editing is pixel work on the frame you are looking at: pencil, eraser, flood fill,
eyedropper, colour swap, three brush sizes, the source palette as swatches, onion skin and
50-step undo/redo. A stroke is one undo step, and the document only changes on pointer-up.

Exports:

- **Frame PNG** — the frame as shown, named `<sprite>-<sequence>-f<N>.png` so a sequence's
  frame 3 is never confused with the document's frame 3.
- **Sheet + JSON** — the whole sequence on one transparent sheet plus a sidecar with the
  exact cell rectangles, anchors and delays, delivered as a single zip. Chrome allows one
  download per gesture, so the pair travels together instead of dropping the JSON.
- **Animated GIF** — looping, transparency preserved, encoded in-app.
- **BAM V1** — palette-indexed RLE frames, the source anchors and every sequence as a
  cycle, written by this repo's own encoder (the file a game can load back).

A v2 document exports the same way. Its frames already carry RGBA and it has no palette of
its own, so the exported V1 gets a table quantised from the document's colours.

Interplay ACM is decoded from the format's own algorithm (libacm/FFmpeg behaviour,
clean-room TypeScript in `src/formats/acm.ts`) — no GPL code is vendored. Decoding is
validated sample-for-sample against libacm's reference decoder on five real card files
(two stereo WAVC voices, one mono WAVC voice, two stereo plain ACM streams): every sample
matches on all five. Exported WAVs are byte-identical to that reference; `Am0072.wav`
(25.09 s, stereo, 22,050 Hz, 1,106,546 samples) also matches ffmpeg's `interplayacm`
decode exactly. The decoder has a committed synthetic ACM fixture, so `npm test` covers the
codec without the SD card.

Browse's **Card voices** button opens a shelf of the card's WAVC/ACM clips: pick one and
the page fetches, decodes, draws its waveform and plays it through Web Audio, with the
same decoded-WAV export. The Forge's Voices tab does the same for clips opened from the
**Card** panel.

The **Spells** tab starts from the pack's spell rows when a pack is loaded and from five
original demo spells otherwise. A draft can attach one animation sequence and one clip; the
cast preview plays them together. Drafts are stored under `raven-forge-spells-v1` in this
browser and export as JSON or CSV, with attachments named by source file and sequence — no
guessed resrefs.

A real `.spl` opens as data: **Samples** (or **Files**) loads it into the list, and the panel
edits the header's own fields — type, school, secondary type, level, casting graphics,
spellbook icon, completion sound and exclusion flags — beside its icon, its cast animation and
its voice. **Export SPL** writes a patched copy of the original bytes and only rewrites fields
that actually changed, so a level edit changes one byte; extended headers, feature blocks,
unused resref padding and every byte the editor does not understand survive the export.
A patched copy is a **workbench artifact, not a shippable asset** — the shipping rule is
in the game's `docs/asset-sources.md`.

### Sample library

`public/demo/` holds a generated set so no screen is a dead end without a game install:

| File | What it is |
|---|---|
| `ember-wisp.bam` | BAM v1 creature, 29 frames, idle/walk/attack/cast/hit cycles |
| `emberlance.bam` | BAM v1 spell effect, 15 frames, charge/bolt/impact |
| `cinder-gate.bam` + `MOS9000.PVRZ` | BAM **v2** portal, 3 frames composited from a DXT1 page |
| `RVICON01.bam` | BAM v1 item/weapon icon, 32×32 |
| `sample-voice.wavc` | WAVC cast utterance, 2.0 s of 22 kHz mono PCM |
| `cue-arcane.wav` | 1.4 s RIFF cue |
| `rven01.spl` | SPL v1 spell: wizard, level 3, Evocation, icon `RVICON01`, sound `RVCASTA1` |

`tools/ravenpack/make_demo_assets.py` writes all of them — procedural shapes and tones, no
game bytes — with this repo's Python BAM encoder and a DXT1/PVRZ writer. That also makes them
a cross-implementation check: the TypeScript decoders are tested against bytes the Python
encoder wrote (`src/lib/__tests__/samples.test.ts`). Regenerate with `npm run demo:assets`.

Browse counts the samples in its animation and voice lanes and its **Open samples** button
loads them all into the Forge; the Forge's **Samples** button does the same.

## Stack

- React + TypeScript + Vite, Tailwind v4 tokens in `src/styles/tokens.css`
- SQLite (`@sqlite.org/sqlite-wasm`, FTS5) in a Web Worker for Browse's search and facets
- Dependency-free codecs in `src/formats/` (BAM, WAV/ADPCM, Interplay ACM) and `src/lib/`
  (GIF, sheets, zip)
- Optional Tauri shell for a native window and `ravenpack://` folder reads

## Getting started

```sh
npm install
npm run dev
```

Browse: press **Choose folder** and pick the directory holding `creatures.csv`,
`items.csv`, `spells.csv` and `manifest-cd2.csv` (an `icons/manifest.csv` beside them is
recorded, not ingested). You can pick a folder above the pack — `Downloads`, the extraction
root, or the pack itself: the workbench reads the CSV headers inside the pick, finds the
folder holding all four record files, highlights it and imports only those files.

Forge: press **Samples** for the generated set (BAM v1, BAM v2 with its PVRZ page, an icon, a
voice and a spell file), or **Files**/**Folder** and pick `.bam`, `.pvrz`, `.spl`,
`.wav`/`.wavc`, Ogg/MP3/FLAC or `.png` files. Dropping files on the screen works too.

### Powered by the game on the SD card

The published build reads the real games from the card, not just a folder you pick:

- `GET /api/library` lists the `baldur-pack` record files, real BAMs only (magic-checked,
  V1/V2, frame and cycle counts read from their headers), WAVs tagged `riff` or `acm`, and
  the frame and icon counts. `frames` means the frames of the indexed animation sets — the
  same number `/api/frames` reports — not every PNG under `icons/`. Play’s creature reel
  reads those sets through `/api/frames?set=…&filled=1`, so the 1×1 placeholder slots the
  card allocates are never drawn.
- `GET /api/file?path=…` streams one file, gzip where it helps, and refuses anything whose
  real path is outside the configured roots.
- Browse imports the card pack automatically on first load and serves item/spell icons
  straight from the card; its **Voices** shelf decodes and plays the real WAVC/ACM clips.
  The Forge's **Card** panel lists and opens the real BAMs and voices with one click.

With the RAVENBENCH card mounted, the server finds it at
`/run/media/<user>/RAVENBENCH/bg2` with no configuration and serves that folder's own
`baldur-pack`: 107 real BAMs, 19 WAVC voices and its icons — 4,266 rows in the card's
`icons/manifest.csv` (3,792 in the fallback copy on this machine). `counts.icons` is the row
count of the manifest `/api/library` advertises, the same file Browse imports, and the pack's
own copy wins when it ships one, so the number and the icons cannot describe different
manifests. It also indexes the card's **593
creature-animation frame sets** (65,606 frames under `icons/creatures*`); the Forge's **Card**
panel lists them and opens a set as a playable, paintable sprite, and Browse's rail has a
**Card frames** shortcut to that panel. `/health`, `/api/library` and `/api/frames` all answer
from one index, rebuilt whenever the directories or manifests behind it change, so swapping
or ejecting the card needs no restart, a card that mounts after the service starts is found
within a second, and every endpoint answers from the same snapshot. (The signal is
modification times, and FAT records them in two-second steps: a change made inside the same
step as the last one can stay invisible until the folder moves again.) A card being rewritten
faster than it can be scanned gets a `503` with `unstable: true` from `/api/library` and
`/api/frames`, and `pack.checked: "unstable"` with a `null` library and a `null` `missing`
list from `/health` — unknown, rather than an invented empty card. The card's `extracted/` folder holds 371 files named `.bam` that are really WED/TIS area data; the server
checks signatures instead of trusting the name, so the animation list is the 107 that are
BAMs. No `.pvrz` exists on this card. Without a card the generated sample library is still
served out of `dist/demo`, so Browse reports nonzero animations and voices and the Forge opens
a v1 animation, a v2/PVRZ one, an icon, a voice and a spell. A mounted card or a picked folder
always takes precedence.

Roots come from `RAVEN_CARD_DIR` (default: `/run/media/*/RAVENBENCH/bg2` when present),
with `RAVEN_PACK_DIR`, `RAVEN_ICON_DIR`, `RAVEN_BAM_DIRS`, `RAVEN_WAV_DIRS`,
`RAVEN_FRAME_DIRS` and `RAVEN_SPL_DIRS` as overrides. `RAVEN_LIST_LIMIT` caps how many rows
one listing carries — the counts still report the total and `truncated` says a list was cut
(default 5000) — and `RAVEN_INDEX_DEADLINE_MS` is how long a scan may take before the APIs
answer `503` unknown instead of waiting (default 5000). With no card and no API the app falls
back to the folder pickers exactly as before.

### On the tailnet

The built app is published to the tailnet at `https://boydscomp.tail20a090.ts.net:8443`
(tailnet only). A `systemd --user` service (`raven-workbench`) serves `dist/` on
`127.0.0.1:4173` with `Restart=always`, and `tailscale serve --https=8443` maps the MagicDNS
URL to it. `npm run dev` stays on 5173 and is not published. `GET /health` reports the build
hash and whether the default pack folder is present; it does not serve pack bytes. Deploy
with `npm run build && systemctl --user restart raven-workbench`. See `docs/TAILNET.md`.

### Checks

```sh
npm test          # unit tests, including the codecs against committed demo assets
npm run typecheck
npm run build
npm run test:bam  # the read-only BAM signature checker's fixtures
```

## Reference data stays local

This repo holds the tool only. BG2/IWD2 reference data (extracted CSVs, icons, animation
frames, parsed logic) lives on the local machine and is loaded at runtime; it is never
committed here. See `data/` in `.gitignore`. The only committed art is the procedural demo
under `public/demo/`.

## Docs

- `docs/ARCHITECTURE.md` — the research report behind the design.
- `docs/RESEARCH.md` — sourced dossier: format specs, SQLite/FTS probes, tools.
- `docs/PHASE-1.md` — the Browse build: schema, worker, CSV import, acceptance checks.
- `docs/PACK-CONTRACT.md` — the pack contract the pipeline and the app share.
- `docs/CRE-ANIMATION-CHAIN.md` — how a creature row reaches a BAM, and what is missing.
- `docs/ASSET-INVENTORY.md` — what art and data actually exist on this machine.
- `docs/TAILNET.md` — the supervised tailnet deployment and its 502 checklist.
- `docs/ATTACK-PLAN.md` — what the card makes possible and the order to build it.
- `docs/research/CARD-ATLAS.md` — 32 tables computed from the real BG2 data on the card.
- `docs/research/IE-FORMATS.md` — BAM v1/v2, TIS, SPL/ITM/CRE offsets, ACM, licences.
- `docs/research/MODS-AND-BUILDS.md` — the mods and UI overhauls worth learning from.
- `docs/research/REA-INTEL.md` — what the card's extracted data confirms in our docs.
- `docs/research/CRAFT-APPS.md` — the ArtCraft apps that work here, proven on card data.
