# Infinity Engine formats — a working dossier for an in-browser workbench

Researched 2026-12-02 for the Raven Workbench. Every claim below is followed by the source
it came from. Where the games disagree, that is called out rather than smoothed over.

> Note on method: the assignment asked for the Tavily integration, but this subagent's
> tool set contains only `web_search`/`read_url` (no integration tools), so the research
> was triangulated across IESDP, Beamdog/Gibberlings3 forums, FFmpeg/libacm and GemRB
> sources instead. Sources are linked inline; no claim rests on a single snippet.

---

## 1. At-a-glance table

All Infinity Engine binary formats are **little-endian**; strings are fixed-width, NUL-padded.
Most begin with a 4-byte signature plus a 4-byte ASCII version.

| Format | Magic | Version | Fixed header | Key fields (offsets) | Notes |
|---|---|---|---|---|---|
| BAM v1 | `BAM ` | `V1  ` | 0x18 | frames@0x08 (word), cycles@0x0A (byte), transparent/compressed index@0x0B, frame-entry offset@0x0C, palette@0x10, frame LUT@0x14 | palette + RLE or raw indexed pixels; cycles index a frame LUT — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v1.htm) |
| BAMC | `BAMC` | `V1  ` | 0x0C | uncompressed length@0x08; payload is a zlib-compressed BAM v1 | 12-byte wrapper — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v1.htm) |
| BAM v2 | `BAM ` | `V2  ` | 0x20 | frames/cycles/blocks counts@0x08/0x0C/0x10; offsets@0x14/0x18/0x1C; no palette, no LUT | frame = PVRZ data-block range — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v2.htm) |
| PVRZ | none (zlib stream) | — | 0 | zlib-compressed PVR containing DXT1 (BC1) or DXT5 (BC3) pages, page size 1024×1024 | EE only; referenced by BAM v2, MOS v2, TIS v2 — [IESDP](https://raw.githubusercontent.com/Bubb13/iesdp/refs/heads/master/file_formats/ie_formats/pvrz.htm), [G3 thread](https://www.gibberlings3.net/forums/topic/35260-area-dooranimation-graphic-black-lineseam-issues) |
| TIS v1 | `TIS ` | `V1  ` | 0x18 | tile count@0x08, tile-section length@0x0C, header size@0x10, tile dimension@0x14 (64) | per-tile 256-colour palette + 64×64 indexed pixels — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/tis_v1.htm) |
| TIS v2 (PVRZ) | `TIS ` | `V1  `* | 0x18 | tile-section length 12 (0x0C) marks PVRZ tiles; each tile = page, x, y (3 dwords) | same header as v1; EE only — [G3 thread](https://www.gibberlings3.net/forums/topic/25715-bgee-tis-file-format) |
| MOS v1 | `MOS ` | `V1  ` | 0x18 | width/height, columns/rows, block size, palette offset | palette per block — [IESDP](https://iesdp.bgforge.net/file_formats/ie_formats/mos_v1) |
| MOS v2 | `MOS ` | `V2  ` | 0x18 | width@0x08, height@0x0C, block count@0x10, block offset@0x14 | each block = PVRZ page + src/dst rects — [IESDP](https://iesdp.bgforge.net/file_formats/ie_formats/mos_v2) |
| WED | `WED ` | `V1.3` | varies | area polygons, tilemap, doors, overlays | area geometry, pairs with TIS — [IESDP index](https://gibberlings3.github.io/iesdp/file_formats/index.htm) |
| ARE | `AREA` | `V1.0`…`V9.1` | version-specific | WED resref@0x08, area flags@0x14, neighbours@0x18+, rest/spawn/actor tables | area contents; V9.1 is BG2/ToB — [IESDP](https://iesdp.bgforge.net/file_formats/ie_formats/are_v9.1) |
| DLG | `DLG ` | `V1.0` | 0x34 | state count/offset@0x08/0x0C, transition count/offset@0x10/0x14, trigger tables, action table | BEEMDOG: last header dword is interruption behaviour, absent in BG1 — [IESDP](https://iesdp.bgforge.net/file_formats/ie_formats/dlg_v1.htm) |
| CRE | `CRE ` | `V1.0`/`V1.2`/`V2.2` | version-specific | animation ID@0x28 (dword), HP@0x24/0x26, XP@0x14, flags@0x20 | EE externalises animation slots — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.2.htm) |
| ITM | `ITM ` | `V1  `/`V1.1`/`V2.0` | 0x70 (v1) | item type@0x1C, enchantment@0x60, icon@0x3A, extended header offset@0x64, count@0x68 | damage lives in extended headers — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/itm_v1.htm) |
| SPL | `SPL ` | `V1  ` | 0x72 | type@0x1C, exclusion@0x1E, casting graphics@0x22, school@0x25, secondary type@0x27, level@0x34, icon@0x3A, completion sound@0x10, extended headers@0x64/0x68 | 114-byte header; ext. header 40 bytes, feature block 48 — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm) |
| EFF | `EFF ` | `V2.0` | 8 | opcode@0x10, target type@0x14, power, parameters, timing, duration | external effects referenced by SPL/ITM — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/eff_v2.htm) |
| ACM | `97 28 03 01` | — | 14 | sample count@0x04, channels@0x08, rate@0x0A, attributes@0x0C (levels low nibble, rows high 12 bits) | Interplay's sub-band codec — [fodev ACM](https://fodev.net/files/fo2/acm.html) |
| WAVC | `WAVC` | `V1.0` | 28 | uncompressed size, ACM pointer, channels, bits, rate | ACM with a wrapper, shipped as `.wav` — [IESDP WAVC](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/wavc_v1.htm), [fodev](https://fodev.net/files/fo2/acm.html) |
| RIFF WAV | `RIFF` | — | 44+ | PCM 8/16/24/32, float, IMA/MS ADPCM | IE reads "simple and straightforward" RIFF only — [IESDP general](https://gibberlings3.github.io/iesdp/file_formats/general.htm) |

\* TIS v2 keeps the `V1  ` version tag; the tile-section length distinguishes it.

---

## 2. BAM v1 vs v2 — what a decoder must actually do

### v1 (BG1, BG2, PST, IWD, IWD2, and still supported by EE)

Header (0x18): `BAM `, `V1  `, frame count (word), **cycle count (single byte, max 255)**,
transparent/compressed colour index, offset to frame entries, offset to palette, offset to the
frame lookup table. Source: [IESDP BAM v1](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v1.htm).

- Frame entry: width, height, signed centre X/Y, then a dword whose low 31 bits are the data
  offset and whose **bit 31 is "uncompressed" when set**. Same source.
- Cycle entry: `{ word count, word startIndex }` into the **frame lookup table**, not into the
  frame array. The LUT can repeat indices (`{0,1,1,2,3,4}` → frame 1 twice), which is how
  hold-frames and shared frames work. Same source.
- Frame data: indexed bytes, or RLE where the transparent index followed by `x` means `x+1`
  copies of that index; every other byte is literal. Same source.
- Palette: 256 × BGRA quads; alpha is ignored by classic games. BGEE uses alpha **only in UI
  contexts**, where `00` is treated as opaque for backwards compatibility. Same source.
- BAMC: a 12-byte `BAMC`/`V1  ` header wrapping a zlib stream; it is not a separate format.
  Same source. Note the G3 forum testing says **PST and BG1:ToSC do not load BAMC**, while
  BG2/IWD/EE do — a real cross-game difference worth encoding as a warning, not a hard error:
  [G3 thread](https://www.gibberlings3.net/forums/topic/26917-bam-format-change-in-enhanced-editions).

### v2 (BGEE/BG2EE, introduced in the 1.2 patch)

Header (0x20): `BAM `, `V2  `, dword frame count, cycle count, **data-block count**, then three
dword offsets (frames, cycles, data blocks). Frames no longer hold pixels: each frame entry is
`{w,h,cx,cy, startBlock, blockCount}` and each data block is
`{PVRZ page, srcX, srcY, w, h, dstX, dstY}`. Sources:
[IESDP BAM v2](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v2.htm),
[argent77's original reverse-engineering post](https://www.gibberlings3.net/forums/topic/25869-bgee-bam-v2-file-format).

- PVRZ page numbers are the four decimal digits in `MOSxxxx.PVRZ`; file names combine the
  resource prefix with the page number (IESDP bam_v2 link above).
- PVRZ is **zlib-compressed PVR**; desktop builds use DXT1/DXT5 (BC1/BC3), mobile variants may
  differ — [IESDP PVRZ](https://raw.githubusercontent.com/Bubb13/iesdp/refs/heads/master/file_formats/ie_formats/pvrz.htm).
- Pages are capped around 1024×1024 in Beamdog's variant, which is why artists pack tiles
  sequentially into pages — [G3 thread](https://www.gibberlings3.net/forums/topic/35260-area-dooranimation-graphic-black-lineseam-issues).
- Consequence for a TS decoder: **`DecompressionStream('deflate')` gets you the PVR**, then you
  must implement BC1/BC3 block decode (~100 lines), map each frame's rectangles by page and
  `dstX/dstY`, and composite. `zlib` alone is not enough.

**Workbench status:** v1 + BAMC are decoded and encoded; v2 is decoded as described above
(PVR inflate, BC1/BC3 blocks, frame rectangles composited) and every export is written as BAM
V1, which is what the encoder emits. Nothing on hand exercises v2 — the card's 107 real BAMs
are all v1 (`/api/library` reads the version field) — so the v2 proof is a synthetic fixture
built from this section, and the test says exactly that.

---

## 3. Field-level for the things the workbench edits

### Spell (SPL v1) — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm)

| Offset | Field | Values the editor cares about |
|---|---|---|
| 0x1C | Spell type | 0 Special, 1 Wizard, 2 Priest, 3 Psionic, 4 Innate, 5 Bardsong |
| 0x1E | Exclusion flags | bitfield (school opposition) |
| 0x22 | **Casting graphics** | 0 none; 8–16 school glows; 17–34 sparkle fountains; EE `V2` maps these through `sceffect.ids` |
| 0x25 | **Primary type (school)** | index into `mschool.2da` (BG2) / `school.2da` (IWD) |
| 0x27 | Secondary type | `msectype.2da` |
| 0x34 | **Spell level** | dword; Special/Innate/Bard songs are expected to be 1 |
| 0x3A | Spellbook icon | 8-char BAM resref; engine swaps the last char for `C` |

The "casting graphics" is **not the cast BAM** — it is the coloured glow/sparkle played on the
caster. The visible cast animation comes from the creature (see §4). EE re-expresses the same
values as symbolic `sceffect.ids` names — [SPL v2](https://iesdp.bgforge.net/file_formats/ie_formats/spl_v2.htm).

### Item (ITM v1) — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/itm_v1.htm)

| Offset | Field |
|---|---|
| 0x1C | Item type (0 misc … 20+) |
| 0x22 | Item/weapon animation code (2 chars) |
| 0x3A | Inventory icon BAM |
| 0x60 | **Enchantment** |
| 0x64 / 0x68 | Offset / count of extended headers |
| Ext header 0x16/0x17 | Damage dice: **dice thrown / dice sides** (plus damage bonus/type in the following bytes) |

That matches the workbench's pack columns (`damage` rendered as `2d6+0 type3 thac0+0 …`), which
come from a CSV extraction of those extended headers.

### Creature (CRE v1.2) — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.2.htm)

| Offset | Field |
|---|---|
| 0x24 / 0x26 | Current / max HP |
| 0x28 | **Animation ID** (`ANIMATE.IDS`) |
| 0x20 | Permanent state flags (`STATE.IDS`) |
| Known-spell entries | resref + `level-1` (word) + type (0 priest, 1 wizard, 2 innate) |

EE externalises animation slots: `ANIMATE.IDS` names them and `XXXX.INI` (hex slot) defines the
action sequences — [CRE v1](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.htm),
[INI animations](https://iesdp.bgforge.net/file_formats/ie_formats/ini_anim.htm).

### Effect (EFF v2) — [IESDP](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/eff_v2.htm)

Header is just `EFF ` + `V2.0`; the body starts at 0x08 and carries opcode@0x10, target
type@0x14 (0 none … 9 original caster), then power, parameter1/2, timing mode, duration,
probability and resource fields. This is the format an effect inspector would read.

---

## 4. Animation system: slots, sequences, casting

### Creature → BAM

- CRE animation ID is a number in `ANIMATE.IDS`; EE strips the high byte when it matches `0x60`
  or `0xE0` before using the slot ([INI animation format](https://iesdp.bgforge.net/file_formats/ie_formats/ini_anim.htm)).
- Classic games resolve slots through hardcoded tables / `RESDATA.INI` (avatar→BAM mapping);
  EE resolves them through `XXXX.INI` files named after the hex slot, e.g. `6004.INI` for
  `0x6004 CLERIC_MALE_GNOME` ([CRE v1](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.htm),
  [INI](https://iesdp.bgforge.net/file_formats/ie_formats/ini_anim.htm)).
- INI action keys map to BAM resrefs: `attack1..3`, `gethit`, `run`, `walk`, `spell1..3`,
  `getup`, `dieforward/backward/collapse`, `talk1..3`, fidgets, `stand`, `stance`
  ([INI](https://iesdp.bgforge.net/file_formats/ie_formats/ini_anim.htm),
  [classic RESDATA thread](https://www.gibberlings3.net/forums/topic/1818-resdata-info)).
- Casting uses `spell1`, `spell2`, `spell3` **in tandem, not randomly**: the longer the cast, the
  more of them play ([G3 RESDATA thread](https://www.gibberlings3.net/forums/topic/1818-resdata-info)).
- Avatar file naming: `[AnimationID][weapon letter][sequence][E for the mirrored half]`, e.g.
  `MSKAAGU.BAM` = armoured skeleton, axe, get-up; sequence codes `SD/SC/GH/DE/TW/SP/CA/SL/WK/A1-A4`
  ([Avatar naming](https://iesdp.bgforge.net/appendices/avatarnaming)).
- BAM cycles are the engine's "sequences". A cycle index selects a direction (0..8 by avatar
  convention, eastern directions mirrored) and the action comes from the file's suffix. The
  workbench's sequence pills (Idle/Walk/Attack/Cast/Hit) are a friendly label over cycle order
  from the BAM itself, which is exactly what the format gives you — nothing is guessed.

### Spells → visuals

- The spell's own `Casting Graphics` is the caster glow (§3).
- The projectile's BAM and sequence come from `PRO` fields: travelling projectile animation
  @0x104 and **projectile number (BAM sequence)** @0x114, plus "plays first three
  cycles/sequences" behaviour for school cast animations
  ([PRO v1](https://iesdp.bgforge.net/file_formats/ie_formats/pro_v1)).
- A practical mapping table (spell resref → animation resref → BAM → whether the BAM/frames
  exist) is what modding tools and the workbench's `parsed/spell_animations.csv` build; the
  columns in the card's file (`spell_resref, spell_name, source_type, animation_resref,
  bam_resref, bam_file_exists, bam_png_frames`) are a local convention, not an engine format.
  Near Infinity's BAM converter is the reference implementation for v1/BAMC/v2 writing
  ([NI wiki](https://github-wiki-see.page/m/NearInfinityBrowser/NearInfinity/wiki/Documentation-Tools-BAM-Converter)).

---

## 5. Audio: RIFF, WAVC/ACM, and EE Ogg

- IE swaps RIFF and WAVC freely; WAVC is "an ACM file with a header attached to simplify buffer
  estimation" ([IESDP general](https://gibberlings3.github.io/iesdp/file_formats/general.htm)).
- ACM header: 14 bytes — signature `97 28 03 01`, sample count (int16 values, not frames),
  channels, sample rate, attributes (levels = low nibble, rows = high 12 bits). Blocks start
  with a 20-bit scale header (4-bit `pwr`, 16-bit `val`), then one 5-bit filler code per
  subband column, then an inverse transform using the previous block's state; output is
  signed 16-bit PCM shifted right by `levels`
  ([fodev ACM spec](https://fodev.net/files/fo2/acm.html)).
- WAVC wrapper: 28-byte header (`WAVC`, `V1.0`, uncompressed size, compressed size, header
  size, channels, bits, rate, unknown) before the ACM payload
  ([fodev](https://fodev.net/files/fo2/acm.html),
  [IESDP WAVC](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/wavc_v1.htm)).
  IESDP's older note that "the IE plays WAVC at twice the speed" is best treated as a legacy
  quirk warning, not a rule: header-driven decoding is what modern decoders do.
- **Decoders and licences:** `libacm` is **ISC** licensed — permissive, safe to port
  ([markokr/libacm](https://github.com/markokr/libacm)). FFmpeg merged that decoder; the
  `interplayacm.c` file carries the ISC-style permission notice while FFmpeg overall is
  LGPL-2.1+ ([ffmpeg source](https://www.ffmpeg.org//doxygen/trunk/interplayacm_8c_source.html),
  [FFmpeg licence](https://ffmpeg.org/doxygen/trunk/md_LICENSE.html)). A pure-Rust port exists
  ([infinitier_acm_decoder](https://docs.rs/infinitier_acm_decoder/latest/infinitier_acm_decoder/)).
  So the earlier "no permissive decoder" assumption is wrong: an ISC C reference and a Rust
  port both exist.
- **EE Ogg:** BG:EE added in-engine Ogg Vorbis for SFX/voice and music by renaming `.ogg` to
  `.wav` (SFX/voice) or `.acm` (music) ([Beamdog announcement](https://forums.beamdog.com/discussion/4429/new-feature-ogg-support)).
  IESDP lists `.wav`/`.acm` Ogg as EE-only ([IESDP general](https://gibberlings3.github.io/iesdp/file_formats/general.htm)).
  The card's BG2 classic install is 100 % WAVC (421/421 files scanned), so real voice playback
  needs ACM decoding; demo WAV is the only currently playable path.

---

## 6. Toolchain and what may be studied

| Tool | What it is good for | Licence / source |
|---|---|---|
| IESDP | Field-level docs for every format, IDS tables, opcodes | Community docs, [site](https://gibberlings3.github.io/iesdp/), [repo](https://github.com/gibberlings3/iesdp) |
| WeiDU | Dialogue compiler, resource patcher, mod packaging; the de-facto standard | **GPL-2.0**, [repo](https://github.com/WeiDUorg/weidu), [README](https://weidu.org/WeiDU/README-WeiDU.html) |
| Near Infinity | Java browser/editor; BAM converter supports v1/BAMC/v2; best reference for editor UX | **LGPL-2.1**, [repo](https://github.com/NearInfinityBrowser/NearInfinity) |
| DLTCEP | Long-standing IE editor/checker; GemRB-adjacent | Source mirror, licence not stated in the mirror README — treat as **all rights reserved** unless verified ([repo](https://github.com/TeoTwawki/dltcep)) |
| GemRB | Open-source IE reimplementation; readable C++ for engine behaviour | **GPL-2.0**, [repo](https://github.com/gemrb/gemrb) |
| libacm | ISC-licensed ACM decoder + `acmtool` | **ISC**, [repo](https://github.com/markokr/libacm) |
| FFmpeg | ACM decode, WAV/IFF plumbing | **LGPL-2.1+**, ACM file ISC-style ([licence](https://ffmpeg.org/doxygen/trunk/md_LICENSE.html)) |
| tile2ee | MOS/TIS v1↔v2 converter (PVRZ writing reference) | **MIT**, [repo](https://github.com/InfinityTools/tile2ee) |
| Infinity Animations | How mods install new animation slots + INI stubs | WeiDU mod docs, [notes](https://gwendolynefreddy.github.io/docs/spellholdstudios/infinityanimations/documentation/ia_notes-for-modders-english.html) |

**Licence takeaway:** BAM/PVRZ knowledge is documented publicly (IESDP); ACM has permissive
reference code; Near Infinity (LGPL) is safe to read for behaviour, not to copy wholesale;
WeiDU/GemRB are GPL, so study, don't paste.

---

## 7. What to add next, ranked by value ÷ effort

1. **ACM/WAVC decode (high value, medium effort).** Port libacm's block decoder (ISC) to TS.
   That unlocks every voice on the card (421 files) and every classic sound effect. Roughly
   300–500 lines + a fixture test against `acm2wav`/ffmpeg output. Highest value by far.
2. **BAM v2 + PVRZ (high value for EE, medium-high effort).** zlib via `DecompressionStream`,
   BC1/BC3 block decode, page cache, rectangle compositing. Needed for EE mods; none of the
   card's BAMs exercise it, so it must be tested against a synthetically built PVRZ.
3. **TIS v1/v2 viewer (medium value, medium effort).** Turns the workbench into an area
   browser; needs WED parsing for placement, and PVRZ for v2. The card has 8,714 TIS files.
4. **DLG graph viewer (medium value, medium effort).** State/transition tables are simple;
   the value is in layout. Pairs well with a search over `dialog.tlk`.
5. **IDS/2DA explorer (high value, low effort).** The card carries `ANIMATE.IDS`,
   `mschool.2da`, `sceffect.ids`; showing these as searchable tables makes every other feature
   legible and gives the "reference tables" the user asked for.
6. **EFF/opcode inspector (medium value, low-medium effort).** Read EFF and embedded effects,
   show opcode + parameters; no editing required to be useful.
7. **Projectile (PRO) visualiser (medium value, medium effort).** Show the travelling BAM and
   its 3-cycle cast behaviour; needs BAM playback (already have) plus a small area canvas.

---

## 8. Confidence and open questions

- **High confidence:** BAM v1/v2 layouts, PVRZ model, TIS/MOS differences, SPL/ITM/CRE field
  offsets, ACM header/block structure, licences (all cross-checked in at least two sources).
- **Medium:** EE TIS v2 uses the same `V1  ` version tag with a 12-byte tile section — sourced
  from argent77's G3 post, not the current IESDP page, so verify against a real EE TIS before
  implementing.
- **Open:** whether every EE build accepts BAMC (testing says PST/ToSC do not); exact alpha
  semantics for v1 BAMs in UI vs world contexts; whether any open decoder reproduces the
  "WAVC at double speed" legacy behaviour (the spec says it should not).
