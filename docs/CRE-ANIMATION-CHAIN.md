# Creature → animation BAM chain

**Written:** 2026-12-02. **Sources checked:** 2026-12-02 (Parallel advanced search + IESDP pages
read directly). **Settles:** how a creature row reaches the BAM frames the Bench draws.
**Contract impact:** [`PACK-CONTRACT.md`](./PACK-CONTRACT.md) v1.1 — two optional
`creatures.csv` columns; nothing in v1 changes.

The Creatures tab plays `<CRE resref>_fN.png`. Nothing in the v1 pack ties a creature row to a
BAM, so the tab can only ever show "no sprite set". This note records the chain that has to be
built, exactly which hop is missing from which input, and what may not be guessed.

## 1. The chain is four hops

```
creature (.cre)
  └─ CRE header 0x0028 (dword) = animation slot   e.g. 0x3000
       └─ ANIMATE.IDS names the slot              ANKHEG
            └─ slot→prefix table gives the BAM    MAKH
                 └─ prefix + strip               MAKHG1.BAM (walk is a cycle inside)
```

| # | Hop | Lives in | Derivable from extracted records? | In this pack today |
|---|---|---|---|---|
| 1 | creature → animation slot | CRE header, offset **`0x0028`**, 4 bytes (dword), field **Animation ID** | Yes — read the `.cre`; no CSV column carries it | **No.** No `.cre` bytes anywhere, and `creatures.csv` has no animation column (44 columns, checked) |
| 2 | slot → symbolic name | `ANIMATE.IDS` (`0x7F13 SNAKE`) | Yes — it is a plain text IDS file | **No.** No `.ids` file in the pack |
| 3 | slot → BAM prefix | BGEE/IWDEE: `<hex slot>.INI`, key `resref`. Classic BG2: hard-coded in the engine executable | **No.** Not in CRE, not in any IDS, not in any 2DA | **No.** Needs the INIs or the published crosswalk (§3) |
| 4 | prefix → frame files | Naming scheme: `[prefix][sequence code][E]`, e.g. `MSNKA1.BAM` | Yes, once the prefix is known | Partly: `animations.csv` carries 827 BAM resrefs, not creature links |

IESDP on hop 1, verbatim: *"0x0028 | 4 (dword) | **Animation ID**"*, with the note that in
BGEE *"Animation slots have been (for the most parts) externalised. Symbolic names are defined
in ANIMATE.IDS … Animation definitions can be found in PST-style INI files where filenames are
made up from the hexadecimal representation of the slot value and the `.INI` extension"*, and
that in the other games *"there is some structure to the ordering of these entries, however, it
is mostly hard-coded into the .exe, and uneditable."*

## 2. Hop 3 cannot be derived — it is a lookup, not a rule

The prefix is **not** a function of the symbolic name. Same table, same shape, different
letters:

| Slot | `ANIMATE.IDS` name | BAM prefix |
|---|---|---|
| `0x3000` | `ANKHEG` | `MAKH` |
| `0x1200` | `DRAGON_RED` | `MDR1` |
| `0x7F10` | `RAKSHASA` | `MRAK` |
| `0x7F11` | `UMBER_HULK` | `MUMB` |
| `0x7F12` | `VAMPIRE` | `MVAM` |
| `0x7F13` | `SNAKE` | `MSNK` |
| `0xB000` | `COW` | `ACOW` |

So the project's existing rule holds unchanged: **never guess a BAM from a record's name.**

## 3. Where the slot → prefix table comes from

1. **BGEE 2.0+ / IWDEE 1.4+:** a PST-style INI per slot, named after the hex slot —
   `0x6004 CLERIC_MALE_GNOME` is defined in `6004.INI` — whose `resref` attribute is *"the
   prefix which is used to determine the BAM resources associated with the creature animation"*.
   This is the authoritative, machine-readable source when the pack is EE-based.
2. **Classic BG2 / IWD:** those INIs do not exist; the mapping is in the executable. The only
   pre-EE contract-level substitute was the limited `EXTANIM.2DA` / `EXTSPEED.2DA` pair, which
   does not carry a full prefix map.
3. **Published crosswalk (REPORTED, not an engine dump):** the Infinity Animations slots chart
   lists one row per slot as *Type / hex / Name (ANIMATE.IDS) / BAM / EE / ToB / …*, covering
   vanilla slots and the mod's own. It is the practical way to get the table without the game
   binaries, and it is fan-maintained, so it must be spot-checked (§7) before it is trusted as a
   whole. `tools/ravenpack/gen_anim_slots.py` fetches that chart and writes
   `tools/ravenpack/ravenpack/data/anim_slots.csv` from it (520 slots, 351 with a prefix); the
   CSV header pins the chart's SHA-256, so `--check` can prove the committed table is what the
   chart said. `type` and `name` are copied for readability only — the lookup is by slot.

## 4. Naming scheme (hop 4), and the trap in it

BG2/IWD style is `[C/D][Animation ID]xxxx` — the 3-character code is the table value from §3,
followed by a sequence code: `G1` stand/combat, `G11` walk, `G2` attack, `A1`–`A4` attacks
(including ranged), `CA` cast, `SD`/`SC` stand states. BG1 monster and IWD styles differ, so the
scheme has to be keyed off the slot's type, not assumed.

**Do not carry the published example over to a real install.** The BG2+ToB install checked in §7
ships `MAKHG1`, `MAKHG2`, `MAKHG3`, their `D` forms (`MAKHDG1` …) and an `E` form of each — twelve
`MAKH*` BAMs in all — and **no `MAKHG11`**. The walk is a cycle inside `MAKHG1` (32 cycles, 85
frames), not a separate file. So hop 4 cannot be "append `G11`": the sequence set has to be read
from the scheme's own table.

**The E-file claim is also wrong for this install.** IESDP says BG2/IWD-style sets ship no `E`
files and that the eastern orientations are generated by code, but the install ships **1,364
`E`-suffixed BAMs out of 12,235**, including six of the twelve `MAKH*` resrefs. A pipeline that
skips `E` files on that assumption would drop real frames; a pipeline that mirrors west→east
would double them. Check which case applies per install instead of assuming either.

## 5. Exactly what the pack is missing

Found on the `RAVENBENCH` SD card (BG2 + ToB, 2026-12-02):

| Input | Needed for | State |
|---|---|---|
| `.cre` bytes | Hop 1 — the only hop with no published substitute | **Found.** 3,163 in `bg2/extracted` |
| `ANIMATE.IDS` | Hop 2 | **Found.** `bg2/game/override/Animate.ids` (321 slots); the BIF copy `bg2/extracted/ANIMATE.ids` is older (305) |
| Slot → prefix crosswalk | Hop 3 | **Found, incomplete.** Generated from the chart (§3.3); 281 of 351 prefixed rows hold on this install, 39 do not (§7) |
| BAM bytes | Playback | **Found.** 12,235 BAM resrefs in `Chitin.key`; 8,358 of them already extracted |
| Rendered `<BAM>_fN.png` frames | Playback | **Still missing.** One BAM decodes (`MAKHG1` → 85 frames); no bulk frame run |

**The extracted folder mislabels its files.** `MAKHG1.tis` is a `BAMC`, and `AR0011.bam` is a
`WED`; the extractor's type→extension map is shifted. Identify BAMs by their first four bytes
(`BAM ` / `BAMC`), not by `.bam`, or a bulk run silently misses every creature animation.

## 6. Smallest proving step

One creature, end to end, before any bulk run:

1. Take one `.cre` (ANKHEG), read `0x0028` → `0x3000`.
2. `0x3000` → `ANKHEG` in `ANIMATE.IDS`; `0x3000` → `MAKH` from the crosswalk.
3. `MAKH` → `MAKHG1.BAM` (85 frames, 32 cycles) plus `MAKHG2` (85/24) and `MAKHG3` (100/16), and
   their `D`/`E` forms. There is no `MAKHG11`; one of `MAKHG1`'s 20-frame cycles renders a
   walking pose.

Steps 1–2 are implemented in `tools/ravenpack` and were run against the real install (§7):
`python3 -m ravenpack resolve ANKHEG01.CRE --ids ANIMATE.IDS` prints `0x3000` / `ANKHEG` /
`MAKH`. Step 3 (hop 4, composing filenames) is not implemented and, per §4, is not a simple
`+G11` — see the README's `resolve` section.
4. Decode with `tools/ravenpack` (already works on `BAM V1`/`BAMC`).
5. Emit frames as `ANKHEG_f0.png …` in the frame folder the Bench is pointed at.
6. In the Bench: Creatures tab → ANKHEG plays.

If step 6 shows a creature walking, the chain is proven and the bulk run is mechanical. If it
does not, the failure is isolated to one hop instead of the whole tab.

## 7. Trust and verification

- **VERIFIED here:** the offset and field name and the IDS contents, read from the sources on
  2026-12-02.
- **VERIFIED against a real install** (BG2 + ToB on the `RAVENBENCH` card, 2026-12-02):
  `ANKHEG01.CRE` reads slot `0x3000`, the install's own `ANIMATE.IDS` names it `ANKHEG`, the
  chart row gives `MAKH`, the install ships twelve `MAKH*` BAMs, `MAKH.2da` reads
  "Makh/ankheg", and frames 8 and 12 of `MAKHG1` render an ankheg. The row holds end to end.
  Two more hold the same way: `AATAQAH` → `0x7F05` → `DJINNI` → `MDJI` (13 strips) and
  `GORION` → `0x6200` → `MAGE_MALE_HUMAN` → `CHMW` (96 strips).
- **VERIFIED, batch:** all 3,163 extracted CREs resolve through the chain — 263 distinct slots,
  no misses, no malformed headers. **But 93 of them (2.9%) resolve to a prefix with no BAM
  anywhere in the key**, and 25 of those CREs appear in an area file. Chain resolution is not
  art: the resolver answers wherever the chart has a row, so "100% resolved" says nothing about
  whether the Bench would have frames to draw.
- **VERIFIED, and it narrows the chart's meaning.** Numbers below use the IDS the game loads,
  `bg2/game/override/Animate.ids` (321 slots). The BIF copy (305 slots) gives 270 hold / 35
  no-strip / 46 unlisted instead of 281/39/31, so the file matters when quoting these counts.
  Of the 351 rows with a prefix:
  - **281 hold:** the IDS names the slot and the key ships BAMs under that prefix;
  - **39 name a prefix the install does not ship:** `MBER_BL` where it ships `MBERG1`,
    `MSPI_GI` where it ships `MSPIG1`, and `MSPI_WR` on the `WOLF` row where wolves use `MWLF`;
  - **31 name a slot this IDS does not list** (11 of those prefixes do exist as strips, 20 do
    not).
  Fifteen of the 39 slots have creatures placed in areas (`BEARBL`, `GLBEAR2`, `GHAST01`,
  `JELGRE01`, … — 25 CREs between them), which is direct evidence the engine is not using the
  chart's prefix for them.
  The pattern is consistent with Infinity Animations' per-variant naming — the chart is IA's —
  but that attribution is inference. What is verified is narrower: those prefixes have no BAM,
  and their base families (`MBER`, `MSPI`, `MSLI`, `MWLF`) do.
- **VERIFIED, correcting an earlier claim:** the chart's `Name` column is **not** IDS-verbatim.
  **43 of the 351 prefixed rows** disagree with the IDS spelling, e.g. `0x7F09 SAHUAGIN` vs
  `SAHAUGIN`, `0x1300 DEMOGORGON` vs `DEMIGORGON`, and one different animation entirely:
  `0x7F3A IRENICUS_ROBED` vs `HULA_WIZARD`. The resolver keys rows by slot and never reads the
  `Name` cell, so resolution is unaffected — but the column is descriptive, not a second source.
- **Consequence:** the crosswalk is reliable exactly where it names a shipped family. It is not
  a vanilla-BG2 prefix table, and a vanilla pipeline must fall back to the base family or the
  install's own table. `gen_anim_slots.py --check` still proves the CSV is what the chart said;
  it cannot make the chart vanilla-correct.
- **Reproduce:** `python3 tools/ravenpack/audit_install.py --game <game> --creatures <dir>
  [--areas <dir>] [--list]` reads `Chitin.key` (no extraction), resolves every CRE, and prints
  the buckets, the orphan count and, with `--list`, every failing row and Name disagreement.
- **Contract check:** `--verify` must fail when a creature row carries an `animation_id` that
  resolves to neither a set nor a `missing` entry, so silence can never stand in for a gap.

## Sources

- [IESDP — CRE file format v1](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.htm) — `0x0028` Animation ID, the BGEE INI note, "mostly hard-coded into the .exe".
- [IESDP — INI file format: Creature Animations](https://gibberlings3.github.io/iesdp/file_formats/ie_formats/ini_anim.htm) — `<hex>.INI`, the `resref` prefix attribute, per-type animation schemes, `EXTANIM.2DA`/`EXTSPEED.2DA` history.
- [IESDP — BG2 animate.ids](https://gibberlings3.github.io/iesdp/files/ids/bg2/animate.htm) — the slot → symbolic-name list.
- [IESDP — Avatar Naming Schemes](https://gibberlings3.github.io/iesdp/appendices/avatarnaming.htm) — sequence codes, weapon letters, 9 orientations with 7 generated.
- [Spellhold Studios — Infinity Animations slots chart](https://gwendolynefreddy.github.io/docs/spellholdstudios/infinityanimations/documentation/ia_animations_ref_chart.html) — the published slot → prefix crosswalk (REPORTED).
