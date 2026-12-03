# ravenpack — BAM v1 / BAMC decoder (Phase 1 spike)

The first stage of the pack pipeline: turn Infinity Engine `.bam` files into PNG frames plus
the anchor/cycle metadata the frozen [`docs/PACK-CONTRACT.md`](../../docs/PACK-CONTRACT.md)
asks for.

This is a spike, not the whole pipeline. It decodes and writes frames; it does not yet map
creatures or spells to BAMs, trim margins, or build WebP atlases.

## Run it

Python 3.11+; no runtime dependencies (the PNG writer uses `zlib` from the stdlib).

```sh
cd tools/ravenpack

python3 -m ravenpack inspect /path/to/ANIM.BAM          # header, cycles, frames, centres
python3 -m ravenpack inspect /path/to/ANIM.BAM --json   # machine-readable
python3 -m ravenpack inspect /path/to/ANIM.BAM --all    # every frame entry
python3 -m ravenpack render /path/to/ANIM.BAM 0 out.png # one frame as RGBA PNG
```

`inspect` only reads. `render` writes exactly the PNG path you give it.

```sh
python3 -m pytest          # 92 tests, no game data needed
```

## Creature → BAM prefix

Hops 1–3 of [`docs/CRE-ANIMATION-CHAIN.md`](../../docs/CRE-ANIMATION-CHAIN.md): read the CRE
header's Animation ID at `0x0028`, join it through `ANIMATE.IDS`, then through a slot→BAM
prefix crosswalk. The creature's resref is recorded on the result and is **never** used to look
anything up.

```sh
python3 -m ravenpack resolve AATAQAH.CRE --ids /path/to/ANIMATE.IDS --resref AATAQAH
# AATAQAH
#   animation slot   0x3000 (12288)
#   ANIMATE.IDS      ANKHEG
#   BAM prefix       MAKH
#   BAM naming       MAKH[sequence][direction].BAM — hop 4, per scheme
```

Exit `0` when the chain resolves, `1` when a link is missing (the reason is printed, e.g.
`no slot→BAM prefix for 0x9999`), `2` on unreadable input. `--json` for machine output,
`--verbose` to also print the table-level warnings.

`ravenpack/data/anim_slots.csv` is the crosswalk: 520 slots from the
[Infinity Animations chart](https://gwendolynefreddy.github.io/docs/spellholdstudios/infinityanimations/documentation/ia_animations_ref_chart.html),
351 of them with a BAM prefix. The other 169 are rows the chart marks NO/MISS/UNKNOWN or
leaves blank; they stay as entries with an empty prefix, so the resolver can say "known slot,
no prefix" instead of "unknown slot".

The table is generated, not typed, so its provenance can be checked:

```sh
python3 gen_anim_slots.py                     # refetch the chart and rewrite the CSV
python3 gen_anim_slots.py --check             # exit 1 if the committed CSV has drifted
python3 gen_anim_slots.py --chart saved.html  # same, from a saved copy (offline audit)
```

The CSV header records the chart URL and the SHA-256 of the exact bytes it was generated from.
Two details the generator handles that a copy-paste transcription does not: 63 chart rows put
`colspan` on the availability cells (without expanding it, those rows lose their slot), and a
BAM cell can read `NO`/`MISS`/`UNKNOWN` — words that fit the 8-character resref shape and
would otherwise be stored as prefixes.

Checked against a real BG2+ToB install (2026-12-02): `ANKHEG01.CRE` → `0x3000` → `ANKHEG` →
`MAKH`, and `MAKHG1` decodes to 85 frames / 32 cycles with an ankheg sprite. All 3,163 CREs
resolve, but 93 of them (2.9%) land on a prefix with no shipped BAM, and only **281 of the 351
prefixed rows name a family that install ships**: 39 name a prefix it lacks (`MBER_BL` where it
has `MBERG1`) and 31 name slots its IDS does not list. The chart's `Name` column also disagrees
with the IDS on 43 rows. Audit any install yourself:

```sh
python3 audit_install.py --game /path/to/bg2/game --creatures /path/to/bg2/extracted --list
```

Details in [`docs/CRE-ANIMATION-CHAIN.md` §7](../../docs/CRE-ANIMATION-CHAIN.md).

Hop 4 is deliberately absent: `[prefix][sequence code]` depends on the animation scheme, and
the published sources only enumerate the codes for the BG1 monster and IWD styles, so no
filename is invented here.

## What is covered

| Format | Status |
|---|---|
| `BAM ` + `V1  `, compressed (RLE) frames | Yes |
| `BAM ` + `V1  `, uncompressed frames (bit 31 of the data word) | Yes |
| `BAMC` (`BAMC` + `V1  `, 12-byte header, zlib payload) | Yes, layout-detected (see below) |
| 256-entry BGRA palette, transparent index, frame anchors, cycle lookup table | Yes |

## What is not covered — deliberately

- **BAM v2 / PVRZ.** `BAM ` + `V2  ` frames live in external PVRZ blocks. The decoder raises
  a named error instead of reading them as v1 and producing garbage.
- **Trimming transparent margins, atlas packing, WebP, thumbnails.** Separate stages.
- **PLT paperdolls, TIS/WED area art, VVC/PRO/VEF resolution.** Separate stages.
- **Hop 4 of the creature chain, and the spell chain.** A creature's slot and BAM *prefix* now
  resolve (see above), but `<prefix><sequence><direction>.BAM` depends on the animation scheme
  and is not composed here. Spell SPL → PRO → VVC/VEF → BAM is untouched.
- **Palette alpha.** Opaque pixels are written alpha 255. The IESDP says BGEE palette alpha
  only matters for UI art (and `00h` there means opaque), so it is not applied. The
  transparent index is the sole source of alpha 0.
- **BAMC against a real file.** No `.bamc` exists on this machine, so that path is tested
  only with synthetic streams. See the caveat below.

## Format notes that cost time to get right

**RLE.** The IESDP rule is *not* a general run-length code: a byte equal to the header's
transparent index escapes `next + 1` copies of that index, and every other byte is one
literal pixel. All 270 frames of a real 62 KB BAM decoded to exactly `width × height` pixels
with that rule and no clamping, so it is implemented strictly: a run that overflows the frame
or a stream that ends early is an error, not a silent truncation.

**Cycle entries** are `(count, first lookup index)` — the second word is an index into the
frame lookup table, not a byte offset. Confirmed on the real file: cycles read `(56, 0)`,
`(56, 56)`, and the lookup table's first entries are `0, 1, 2, 3…`.

**BAMC** is a 12-byte header (`BAMC`, `V1  `, declared uncompressed length) and a zlib
stream. The IESDP does not say whether the stream includes the BAM's 8-byte signature, and
writers differ, so the decoder looks at the inflated bytes: `BAM ` → whole file; `V1  ` →
prepend `BAM `; otherwise → prepend `BAM V1  `. The declared length is treated as
informational: a mismatch becomes a warning on `Bam.warnings` (zlib's own checksum is what
proves the payload is intact). **This is the one path without a real-file test.**

**Anchors.** `center_x`/`center_y` are read as signed words; negative centres are real and
round-trip in the tests.

**Determinism.** A frame encodes to identical PNG bytes across runs on the same Python/zlib
build: IHDR + a single IDAT + IEND, filter type 0 on every scanline, no `tIME`/`tEXt`.
Across *different* zlib versions the compressed bytes may differ while the pixels do not —
if the pipeline ever needs cross-machine byte equality, hash the pixels, not the PNG.

## Validation performed

Read-only, against a real file that happened to be on this machine
(`~/Downloads/wqnh5ca.BAM`, 62,538 bytes — never copied into the repo):

- header: `BAM ` `V1  `, 270 frames, 72 cycles, RLE index 0, palette at 0xDE0 (256 × 4),
  lookup at 0x11E0, frame table at 0x18 — all offsets internally consistent;
- all 270 frames decode to exactly `width × height` (3 of them uncompressed);
- frame 0 is 11×21 with centre (6,62), renders to a 308-byte PNG with 103 opaque and 128
  transparent pixels; two renders produced the same SHA-256.

## Next steps for this lane

1. Hop 4: compose BAM resrefs from a resolved prefix plus the sequence codes for the row's
   scheme, starting with the BG2/IWD-style set once it is sourced rather than assumed.
2. Spell chain: SPL → PRO → VVC/VEF → BAM, keeping travel and impact separate.
3. Atlas page packing (2048 px WebP) + `art/animations.json`, then `--verify`.
