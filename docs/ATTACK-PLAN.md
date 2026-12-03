# Attack plan

Where the workbench is, what the card makes possible, and the order to build it in.

Research behind every claim here lives in `docs/research/`:

| File | What it answers |
|---|---|
| `CARD-ATLAS.md` | 32 tables computed from the real BG2 data on the card (records, distributions, coverage, asset counts) |
| `IE-FORMATS.md` | Field-level formats: BAM v1/v2, TIS, SPL/ITM/CRE offsets, ACM, the tool licence table |
| `MODS-AND-BUILDS.md` | What the enduring mods and UI overhauls do that we should borrow, and the packaging/export shape |
| `REA-INTEL.md` | What the card's extracted tables and scripts confirm or contradict in our own docs |
| `CRAFT-APPS.md` | Which ArtCraft apps work here, proven on card data, and the pipeline for the field guide |

## Where it stands

- The published build (`https://boydscomp.tail20a090.ts.net:8443`) is **powered by the SD card**: `/health` reports the card's own `baldur-pack` with 107 real BAMs, 19 WAVC voices and 65,606 frames, and `/api/library` counts the rows of the icon manifest it advertises (4,266 in the card's `icons/manifest.csv`); `/api/file` serves them through a realpath jail. Browse auto-imports the pack (3,195 creatures, 1,990 items, 981 spells) with icons served from the card; the Forge lists and opens card BAMs and voices. **The card's 593 creature-animation frame sets (65,606 frames) are indexed at `/api/frames` and open in the Forge's Card panel as playable, paintable sprites; Browse's rail links straight to them.** `frames` has one meaning everywhere — the frames of those sets. The index carries a signature over the mtimes of the directories it was read from and is rebuilt when that signature changes, so `/health`, `/api/library` and `/api/frames` read one snapshot: a swapped or ejected card is visible on the next request, a card mounted after the service started is found within a second, and no endpoint can advertise files from the old one. The card's `extracted/` folder contains 371 files named `.bam` that are actually WED/TIS area data — the server sniffs signatures, so the list is the 107 real BAMs. No `.pvrz` exists on the card.
- Editing and export are proven end to end on real data: paint → frame PNG, sheet+JSON zip, GIF, BAM V1, and spell JSON/CSV all leave through real downloads and decode back with the edit. A painted colour now gets its own palette slot instead of being rounded to brown.
- **BAM v2 / PVRZ is decoded too**: `src/formats/pvrz.ts` inflates a page and decodes DXT1/DXT5 blocks, and `decodeBamV2` composites each frame's rectangles. No v2 file exists on the card, so the proof is a synthetic fixture built from the spec and a v2 → document → BAM V1 round trip — not a shipped EE asset, and the test says so.
- **No-install floor is done**: `public/demo/` now carries a generated library — two BAM v1 animations, a BAM v2 with its DXT1 PVRZ page, a 32×32 item icon, a 2 s WAVC voice and an `rven01.spl` — written by `tools/ravenpack/make_demo_assets.py` and checked by `src/lib/__tests__/samples.test.ts`. Browse counts the samples in its animation and voice lanes, adds a weapons lane (ITEMTYPE.IDS codes 15–30) and an **Open samples** button; a card or a picked folder still wins.
- **Spell files are editable**: `src/formats/spl.ts` decodes SPL v1 (114-byte header) and `encodeSpl` patches a copy, writing a field only when its decoded value changed. Extended headers, feature blocks, unused resref padding and every unknown byte survive; a level edit on a real card file changes exactly one byte. The Forge's Spells tab opens a `.spl`, edits type/school/level/casting graphics/icon/sound, previews the attached cast animation and voice, and exports a file it reads back.
- **Interplay ACM is done**: `src/formats/acm.ts` decodes WAVC and bare ACM (14-byte header, sub-band bitstream, per-column fillers, integer juggle/delay line). It is bit-exact against libacm on five card files (stereo and mono WAVC, stereo plain ACM) and exports WAVs whose samples match that reference exactly; `Am0072.wav` also matches ffmpeg's `interplayacm` decode sample-for-sample. Browse's **Card voices** shelf and the Forge's Voices tab both show the real duration, channels, rate and waveform and play through Web Audio.

## Phase 1 — real voices — DONE

`src/formats/acm.ts` is a clean-room TypeScript port of the ISC libacm / FFmpeg `interplayacm` behaviour (no C vendored): WAVC 28-byte wrapper plus the ACM header (channels, rate, total values, level, rows), LSB-first bit reader with ffmpeg-style zero padding, the 32 filler modes, `juggle_block` with the wrap buffer, and `>> level` output. Validated sample-for-sample against libacm (0 differing samples on all five reference files) and against ffmpeg (exact on four; ffmpeg itself differs from libacm by ±1 on 25 tail samples of `AM0201c1.wav`). Committed synthetic fixture covers the codec in `npm test` without the SD card.

Done when: `Am0201c1.wav` plays in Voices with a waveform, real duration matches the header, WAV export round-trips, and a test decodes five card files against reference PCM. The "recognised, not played" state disappears for ACM. — **met**, and proven on the published tailnet build with Playwright (AudioContext running, position advancing, downloaded WAV validated as RIFF and compared to ffmpeg).

## Phase 2 — EE sprites — DONE (synthetic fixture only)

`src/formats/pvrz.ts` reads a `.pvrz` page: zlib through `DecompressionStream`, the 52-byte PVR v3 header, the pixel-format enum (DXT1/BC1 and DXT5/BC3 accepted, anything else refused by name), and the block decoder with alpha from BC3's endpoint table. `decodeBamV2` reads the 0x20 header, frame entries `{w, h, cx, cy, startBlock, blockCount}`, 28-byte data blocks `{page, srcX, srcY, w, h, dstX, dstY}` and cycle entries that index frames directly, then copies each block's rectangle onto the frame with an `MOSxxxx.PVRZ`-named error when a page is missing.

The Forge accepts `.pvrz` files in the same pick as the BAM, indexes them by the four digits in the name, and paints the result: a v2 document is RGBA, so it exports as PNG/sheet/GIF and as a **BAM V1** with a palette quantised from its own colours.

Done when: the compositor is checked against a known page, and the suite proves the header, the block decoding, the refusals and the round trip. — **met** by `src/formats/__tests__/pvrz.test.ts` (DXT1 colour, DXT1 transparency, BC3 alpha, zlib wrapper, PVRTC refusal, byte-swapped header, truncated page, missing page name, sync refusal, and v2 → doc → BAM V1). **Not met against a shipped EE file**: there is none on this machine, and the test file says so rather than implying coverage it does not have.

## Phase 3 — make the data resolve

- **Creature animation resolver.** CRE animation slot is a WORD at `0x28` (confirmed on 3,163 CREs, 263 distinct slots; AATAQAH → `0x7F05`); `ANIMATE.IDS` resolves 305 slots to animation codes; the card's frame PNGs are named by animation code, not resref (0 of 3,196 resrefs align). Ship a slot→prefix crosswalk, then Browse can show a real creature's walk/attack cycles instead of "NO FOLDER".
- **Cycle labels from `SEQ.IDS`** (17 canonical actions) rather than `Sequence N`.
- **Spell route provenance.** 1,599 spells resolve to a BAM through VVC (627), projectile (612) or PRO (360); surface which route and play the real cast BAM. Note the corrected SPL projectile offset `0x26` (not iesh's `0x22`).

## Phase 4 — the reference product

- Spell browser grouped by level with school facets and an always-visible description (the LeUI / Infinity UI++ pattern), using the atlas numbers: 45.4% of spells have school 0, level 1 is 31.9% of rows.
- Item/weapon tables with type codes labelled from `ITEMTYPE.IDS` (the atlas keeps them raw today), damage patterns, enchantment histogram; icons for the 56.4% that have them.
- Build planner: THAC0 (signed!), AC, APR, saves, kit legality, dual-class timing — the numbers the build guides actually optimise. THAC0 signedness is confirmed on real bytes (ABAZIGAL `0xF8` = −8).
- Export pair: `raven-pack.json` as the source of truth plus a generated `setup-raven.tp2` projection (COPY/SAY), never pretending to install.

## Phase 5 — breadth

TIS/MOS viewer (area art), DLG tree viewer, 2DA/IDS explorer, EFF/PRO inspectors. Cheap and high-value first: IDS/2DA tables.

## How the work gets made

- **GridCraft** converts card CSVs to workbooks/HTML for the reference tables (proven: 20-spell extract → 5,368-byte xlsx, `=SUM` works). **PhotoCraft** batches nearest-neighbour sprite work on copies of the 42k frames. **DesignCraft → PdfCraft** for the field guide; DeckCraft/WordCraft are not installed here.
- Craft Anything + Ghidra for REA, clean-room first; the card has no decompiled engine code, only extracted tables, scripts and assets.
- Every phase ends the same way: `tsc`, full vitest, `node --test scripts/serve-dist.test.mjs`, `npm run build`, restart `raven-workbench`, then a Playwright run against `https://boydscomp.tail20a090.ts.net:8443` with downloads validated independently.

## Non-goals

Shipping game data, vendoring GPL mod code, or claiming a format is supported without a decoded sample and a test that proves it.
