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
python3 -m pytest          # 50 tests, no game data needed
```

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
- **Creature/spell → BAM mapping.** Not in the file; it needs the CRE animation ID → INI
  scheme → BAM chain, which is a later lane task.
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

1. CRE animation ID → animation INI scheme → BAM resref mapping (per the contract, never by
   filename).
2. Spell chain: SPL → PRO → VVC/VEF → BAM, keeping travel and impact separate.
3. Atlas page packing (2048 px WebP) + `art/animations.json`, then `--verify`.
