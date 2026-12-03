# ArtCraft apps → Raven Workbench

Verified against the binaries installed on **this** machine on 2026-12-02 (`command -v`, `--version`),
not against the skill card's versions. The skill's `~/workspace/artcraft/<app>-<ver>-linux-x86_64/bin/`
layout does **not** exist here: this box has CLIs in `/usr/bin` and `~/.local/bin`. Where a binary is
absent, that is stated; do not plan around it.

Work folder used for this evaluation: `~/workspace/artcraft/work/{grid,photocraft,sound}/`.
Nothing here touches the repo; no Craft app was pointed at the SD card's game files for writing.

## 1. Installed apps and what they are good for here

| App | CLI (verified here) | Version | One-line purpose | Use for this project | Verdict |
|---|---|---|---|---|---|
| GridCraft | `~/.local/bin/gridcraft-cli` | 0.19.1 | Spreadsheet, formulas, real `.xlsx` | Spell/item/creature tables from `baldur-pack/*.csv`; CSV→XLSX→HTML/PDF for the data atlas; formula checks on distributions | **Use — primary** |
| PhotoCraft | `/usr/bin/photocraft-cli` | 0.23.1 | Layered raster editor; PNG/JPG/PSD | Nearest-neighbour scaling/contact sheets of sprite frames; pixel-exact batch preparation | **Use — sprite pipeline** |
| PdfCraft | `~/.local/bin/pdfcraft-cli` | 0.22.0 | PDF read/edit/create, split/combine, render | Assemble the Infinity Engine field guide PDF from GridCraft/DesignCraft output; verify page count/text | **Use — handbook output** |
| DesignCraft | `/usr/bin/designcraft-cli` | 0.21.1 | Page layout / multi-page print | Field-guide page layout, printable tables, PDF export | **Use — layout** |
| FigCraft | `/usr/bin/figcraft-cli` | 0.18.1 | UI design / mockups | Mock the workbench's next screens (spell graph, animation timeline) before coding | Optional |
| SoundCraft | `~/.local/bin/soundcraft-cli` | 0.20.1 | DAW / audio convert | RIFF WAV inspection and conversion; **cannot read ACM** (proven below) | Optional (RIFF only) |
| VectorCraft | `/usr/bin/vectorcraft-cli` | 0.24.1 | Vector illustration, SVG/PDF | Diagrams of IE file formats / pipeline charts for the guide | Optional |
| AniCraft | `/usr/bin/anicraft-cli` | 0.3.0 | Vector tween → sprite sheet/GIF | Not for pixel art: it tweens vectors; the workbench already exports BAM/GIF/sheets | Do not use for sprites |
| EffectCraft | `/usr/bin/effectcraft-cli` | 0.25.1 | Motion graphics / comps | Animated promo of the workbench, not game data | Optional (marketing only) |
| MaterialCraft | `/usr/bin/materialcraft-cli` | 0.4.1 | Node-based PBR materials | 3D only; irrelevant to 2D sprites | No |
| TextureCraft | `~/.local/bin/texturecraft-cli` | 0.6.1 | 3D texture painting | 3D only; irrelevant | No |
| CADCraft | `/usr/bin/cadcraft-cli` | 0.20.1 | 2D CAD | No use | No |
| Craft Anything | `/usr/bin/craft-anything-cli` | 0.6.1 | RE/rebuild workbench; Ghidra 12.2 wired | Deep-read the owned BG2 binaries (animation/spell code paths), compare against the workbench's decoders | Use with care |
| DeckCraft | — | — | Slides / `.pptx` | Would be ideal for a pitch deck | **Not installed here** |
| WordCraft | — | — | `.docx` word processor | Would suit the guide's prose | **Not installed here** |
| FilmCraft | — | — | Video timeline | No use | **Not installed here** |
| LightCraft | — | — | Photo library / RAW | No use | **Not installed here** |

## 2. Proof: GridCraft on a real 20-row extract

Source: `/run/media/sirboydimus/RAVENBENCH/bg2/baldur-pack/spells.csv` (the SD card's BG2 pack).

```
cd ~/workspace/artcraft/work/grid
# python csv writer: header + first 20 data rows  -> spells-sample.csv (2,832 B, 21 lines)
gridcraft-cli info spells-sample.csv --json
gridcraft-cli convert spells-sample.csv spells-sample.xlsx
gridcraft-cli info spells-sample.xlsx --json
gridcraft-cli cat spells-sample.xlsx --range A1:H6 --csv
gridcraft-cli eval '=SUM(E2:E21)' --in spells-sample.xlsx
gridcraft-cli convert spells-sample.xlsx spells-sample.html
```

Observed evidence:

| Check | Result |
|---|---|
| CSV read | `cells: 159`, `usedRange: A1:H21`, sheet `spells-sample` |
| XLSX written | `wrote spells-sample.xlsx (5368 bytes)`; `file` → **Microsoft Excel 2007+** |
| XLSX re-opened | same `usedRange A1:H21`, `cells: 159`, `trust: fromFile` |
| Cell values round-trip | `cat A1:H6` returns the real rows (`KELDORN.spl,Fire Shield (Blue),1,6,4,4,6,"12(p1=5,…)"`, …) including quoted effect strings |
| Formula engine | `=SUM(E2:E21)` → **53** (sum of the 20 spell levels) |
| HTML view | `wrote spells-sample.html (8892 bytes)`; `file` → HTML document |

Files (verified on disk):
```
2,832  ~/workspace/artcraft/work/grid/spells-sample.csv
5,368  ~/workspace/artcraft/work/grid/spells-sample.xlsx
8,892  ~/workspace/artcraft/work/grid/spells-sample.html
```

## 3. Proof: PhotoCraft nearest-neighbour on a real creature frame

Frame: `/run/media/sirboydimus/RAVENBENCH/bg2/icons/creatures/ABATG1E_f0.png` — a real extracted BG2 frame,
**13×8 RGBA** (PIL).

```
cd ~/workspace/artcraft/work/photocraft
cp …/ABATG1E_f0.png src-frame.png
photocraft-cli run src-frame.png \
  --cmd image.imageSize --params '{"width":52,"height":32,"resample":"nearest"}' \
  --out abatg1e-4x-nearest.png
```

Observed: command result `{"height":32,"width":52}`; output is **PNG 52×32, 8-bit RGBA**, 745 bytes,
**25 distinct colours** after a 4× upscale — i.e. hard pixel edges, no resampling blur.
`photocraft-cli info` on the input prints the layer/channel tree, so a batch can inspect before touching.
`convert` has **no `--scale` flag** (an attempt failed with `unexpected argument '--scale'`); resizing
must go through `run` + `image.imageSize`, which is the documented shape.

## 4. Boundary proof: SoundCraft and ACM

- RIFF WAV (`public/demo/cue-arcane.wav`): `soundcraft-cli info` → `format: Wav`, 1 ch, **30,869 frames**,
  22,050 Hz, Int16, 1.40 s. Works.
- Real game voice (`bg2/game/override-soa-backup/Am0201c1.wav`, `WAVC` header):
  `soundcraft-cli info` → `error: probe reached EOF at 76246 bytes … unsupported audio: core (probe):
  no suitable format reader found`; `soundcraft-cli convert` fails the same way.
- **Conclusion:** ACM is not readable by SoundCraft either. The workbench's honest "recognised, not
  played" ACM state is a real format boundary across local tools, not a gap unique to the app. A real
  ACM decoder (or a batch conversion step) is a separate project.

## 5. Recommended pipeline for this repo's deliverables

1. **Tables → GridCraft.** Export the card's `baldur-pack` CSVs into a workbook set
   (`spells.xlsx`, `items.xlsx`, `creatures.xlsx`, `animations.xlsx`) with formula columns
   (school counts, level histograms, icon coverage) and an HTML index. GridCraft round-trips real
   `.xlsx` and evaluates formulas — proven above. This is the canonical "lists and tables" artifact.
2. **Field guide → DesignCraft/PdfCraft.** Lay out the guide in DesignCraft (multi-page, print-grade),
   export PDF, then `pdfcraft-cli info` / `text` / `render` to verify page count and content. WordCraft
   is not installed here, so do not plan a `.docx` step on this machine.
3. **Frames → PhotoCraft batch.** `photocraft-cli batch` (action list) on a **copy** of the 42k PNG
   frames for nearest-neighbour sheets/thumbnails; keep the originals untouched. AniCraft is the wrong
   tool for pixel sprites (vector tweening), and the workbench already produces BAM/GIF/sheet exports
   from the source frames.

**Avoid:** MaterialCraft/TextureCraft (3D-only), AniCraft for pixel art, SoundCraft for ACM, DeckCraft/
WordCraft/FilmCraft/LightCraft (not installed on this box — install with Jason's yes if a deck/doc is
actually wanted).

**Craft Anything (REA):** `craft-anything-cli doctor` is healthy with Ghidra 12.2; a Clean-room triage of
the owned BG2 install is the right first move for animation/spell code paths, and `--deep` only with an
explicit yes. Do not point it at the SD card's only copy; work on a copy.
