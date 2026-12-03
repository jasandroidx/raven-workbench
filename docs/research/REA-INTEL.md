# REA intel from the RAVENBENCH card — what is actually proven

**Scope:** read-only mining of `/run/media/sirboydimus/RAVENBENCH/bg2` on 2026-12-02.
**Method:** directory inventory, signature scans, header reads over real files, one
`ANIMATE.IDS` lookup per CRE, manifest cross-checks, and grep of the bundled Python format
library (`iesh-repo`). No repo files were modified.

**Headline:** the card contains **no decompiled engine code**. `decompiled/` is 5,355 game
scripts (2,825 `.baf`, 2,530 `.d`), not Ghidra C, and there are no `FUN_*.c` files anywhere
on the card. The Ghidra report that does exist (`baldur-pack/ghidra-findings.md`) covers only
object refcounting and the pool allocator. Everything below that is called **CONFIRMED** is
confirmed from data files, real asset headers, or an independent open-source parser — not
from a decompiled gameplay function.

---

## 1. Inventory of the REA material

| Path | Size / count | What it actually is | Value for this workbench |
|---|---|---|---|
| `BGMain.exe` | 7,405,614 B, PE32, base 0x400000, stripped | SoA engine binary (the Ghidra target) | Only useful for new Ghidra work; nothing gameplay-level is decompiled yet |
| `decompiled/` | 170 MB, 5,355 files (2,825 `.baf`, 2,530 `.d`) | Compiled/uncompiled **game scripts**, not engine C | Script-level behaviour only (AI, cutscenes); no engine internals |
| `baldur-pack/ghidra-findings.md` | 5,409 B | Ghidra 12.2 + GhidraMCP report: refcount (`FUN_009f478d`), cleanup, pool allocator, SEH callbacks | **Zero** animation/casting/sound/stat intelligence; design lessons only (allocator split) |
| `baldur-pack/fight-logic.md` | 2,790 B | Combat maths written from **GemRB** source, not this binary; says "file:line receipts are in the subagent handoff" (receipts absent here) | Useful hypotheses; several are contradicted by the card's own bytes (§3) |
| `workbench-research-report.md` | 28,971 B | Parallel deep-research report (React/TS/SQLite architecture, Near Infinity patterns), cited | Architecture/secondary evidence, no format facts |
| `fixpack-report.md` | 12,317 B | BG2 Fixpack v15 data read: 1,733 patch blocks, the 1% probability bug, 670 alignment fixes | Design lessons + evidence that data validation matters |
| `patch26498-report.md` | 11,780 B | BioWare ToB patch analysis (TLK diff, 56 override files) | Content, not engine behaviour |
| `extracted/` | 3,258 `.cre`, 579 `.bam`, 214 `.spl`; card-wide 8,714 `.tis` (actually BAMC), 104 `.ids`, 498 `.2da` | The extracted game data — the real engine tables | **Primary evidence** for everything below |
| `game/override/` | 107 real `BAM V1` files, 421 `WAVC`, IDS/2DA/TLK | Patched game install | Real animation and voice assets to drive features |
| `game/` | 2.4 GB | Chitin.key, dialog.tlk, data, override, backups | Source of the pack |
| `iesh-repo/` | 7.0 MB | "iesh" Python IE format library + `bam_composer` | Independent parser: offsets corroborate/contradict our pipeline |
| `spell_anim_map.py` | 24,971 B | The SPL→VVC/PRO→BAM resolver that produced `parsed/spell_animations.csv` | Documents the cast chain with offsets, verified against 1,599 rows |
| `bam2png.py` / `parse_game.py` | 6,259 / 9,133 B | BAM decoder; CRE/ITM parser | Offset receipts for CRE fields |
| `installed/` | 896 MB, 30 component dirs (`hd0_*`, `_Engine_*`) | WeiDU component payloads (IWD2-era prefixes) | Mod-content mining, not engine code |
| `weidu/` | 5.3 MB | WeiDU-Linux binary | Tooling |
| `iso/`, `cd2/`, `cd3/`, `cd4/`, `tob/`, `fixpack/` | 524 MB / 627 MB / 651 MB / 598 MB / 32 KB / 52 MB | Disc images and install trees | Asset supply, not intelligence |
| `tob/installed/hd0_Override` | small | ToB override payload | Animation/sound overrides |

**Not present / not usable:** `ghidra-findings.md`'s deeper follow-ups (`workbench-research-report.md`
mentions them, `loot-work-checkpoint.md` records the stall), `free-api-research-report.md`,
`crush-upgrades-report.md`, and any decompiled `Animate`/`Casting`/`PlaySound` functions.
`ANIMSND.2da` exists but is a 38-line **template** whose every row is `hiccup` / `0` — it is not
real engine data and must not be shipped as such.

---

## 2. Ten confirmed engine facts that matter

### F1. A creature's animation slot is a WORD at CRE offset `0x0028`
- `iesh-repo/infinity/formats/cre_v10.py:83-87` —
  `{'key': 'animation_id', 'type': 'WORD', 'off': 0x0028, 'enum': 'ANIMATE'}`.
- Verified against the card: read from **3,163 CRE files**; **263 distinct slots**.
  `AATAQAH.cre` → `0x7F05` → `DJINNI`; `ACOLYTE1.cre` → `0x6000` → `CLERIC_MALE_HUMAN`.
- **Why it matters:** hop 1 of the creature→BAM chain is now available locally for 3,163
  creatures, so the app can offer a real "creature animation" workflow instead of a stub.

### F2. `ANIMATE.IDS` is present and resolves 305 slots
- `extracted/ANIMATE.ids` — 305 hex rows; e.g. line 30 `0x3000 ANKHEG`, line 23
  `0x1200 DRAGON_RED`, line 201 `0x7F13 SNAKE`, line 239 `0xB000 COW`.
- **Why it matters:** hop 2 is closed and the names can be displayed and searched.

### F3. `SEQ.IDS` defines the canonical action order (17 base actions)
- `extracted/SEQ.ids:2-18` — `0 SEQ_ATTACK, 1 SEQ_AWAKE, 2 SEQ_CAST, 3 SEQ_CONJURE,
  4 SEQ_DAMAGE, 5 SEQ_DIE, 6 SEQ_HEAD_TURN, 7 SEQ_READY, 8 SEQ_SHOOT, 9 SEQ_TWITCH,
  10 SEQ_WALK, 11 SEQ_ATTACK_SLASH, 12 SEQ_ATTACK_BACKSLASH, 13 SEQ_ATTACK_JAB,
  14 SEQ_EMERGE, 15 SEQ_HIDE, 16 SEQ_SLEEP`.
- **Why it matters:** these are the engine's own action names. BAM cycles can be labelled
  with them instead of "Cycle 1…N" wherever the set follows the sequence order (the mapping
  is per-animation, so label it as inferred, not universal).

### F4. A BAM cycle entry is 8 bytes: frame count + first LUT index
- `iesh-repo/infinity/formats/bam.py:116-129` — `cycle_desc` = `frame_cnt` WORD at +0x0000,
  `frame_lut_ndx` WORD at +0x0002; `bam.py:183-186` loops `header['cycle_cnt']`.
- Also in our own `bam2png.py`: *"Cycle entry (4 bytes): u16 frame-index count, u16 first
  lookup index."*
- **Why it matters:** cycle membership is a LUT window, not contiguous frames. Any UI that
  plays a cycle must follow the lookup table, which our decoder already does.

### F5. The 827 "animation" rows in the pack are real BAMC, despite `.tis` names
- `parsed/spell_animations.csv` and `baldur-pack/manifest-cd2.csv`: 827 rows,
  `source_file` values like `MSNKG1.tis`.
- Signature scan: **827/827 resolved, 827/827 magic `BAMC`**; decompressed headers matched
  the manifest's `frames`/`cycles` for 40/40 sampled rows (0 mismatches). Median cycle count
  is 54, max 80.
- The pipeline says so itself (`spell_anim_map.py:20-24`): *"the extractor's type map
  mislabels high-range types, so .tis files are really BAM/BAMC"* and lookup is by signature.
- **Why it matters:** the pack already carries 827 playable BAMC animation sets. The app's
  animation role is not empty — it is mis-extensioned.

### F6. Spell → projectile → PRO/VVC → BAM is fully resolved for 1,599 spells
- `spell_anim_map.py:1-30` documents the routes and offsets: SPL extended-header projectile
  at **0x26** indexing MISSILE.IDS with an off-by-one against PROJECTL.IDS; PRO travel/
  explosion/spread fields hold VVC or BAM resrefs; VVC V1.0 holds its BAM at **0x08**;
  opcode 215 (Play Visual Effect) and opcode 177 (Use EFF → EFF V2.0 opcode 0x10, resource
  0x30) add routes; opcode 141 is a hardcoded table because PROJECTL has an engine gap.
- `parsed/spell_animations.csv`: **1,599 rows, all with a resolved `bam_resref`**;
  route split **VVC 627 / projectile 612 / PRO 360**.
- Corroborated by `iesh-repo/infinity/formats/vvc.py:31-35` (`animation` RESREF at 0x08).
- **Why it matters:** the Forge can attach a real cast animation to a real spell today,
  with provenance (which route resolved it), instead of demo-only links.

### F7. Projectiles carry their own WAVC sound resrefs
- `iesh-repo/infinity/formats/pro.py:67-73` — offset `0x10` labelled *"WAVC resref"*,
  offset `0x18` *"Explosion WAVC resref"* (and an unused one at 0x20).
- The card's WAVs are all `WAVC` (Interplay ACM): 421 files, every one magic `WAVC`.
- **Why it matters:** spell/projectile audio is linked from data, not guessed. It is ACM, so
  metadata/preview naming works but decoding does not (our stated boundary).

### F8. Creature combat fields are where the docs say — and THAC0 is signed in practice
- `iesh-repo/infinity/formats/cre_v10.py:186-195` — `thac0` BYTE at `0x0052`,
  `num_attacks` BYTE at `0x0053`; saves start `0x0054`.
  `parse_game.py:88-90` reads exactly `d[0x52]`, `d[0x53]`, `d[0x54:0x59]`.
- Verified on real CREs: `AATAQAH` thac0 11 / attacks 1; `ACOLYTE1` 18/1; `ABYDEM01` 4/4;
  `ABAZIGAL` thac0 byte `0xF8` (**248 unsigned = −8 signed**) / attacks 3.
- **Why it matters:** any stat tool or import validator must read THAC0 as a signed byte or
  elite creatures show as AC 248. Attacks byte matches the CSV as-is.

### F9. The engine mirrors directions; eastern frames are not shipped
- `iesh-repo/infinity/formats/are_v10.py:1154` — animation flag mask:
  `0x0800: 'Mirrored'` (plus `0x0200 Play all frames`, `0x0400 Use palette bitmap`).
  `are_v10.py:1139` — ARE animation entry carries an *"Animation BAM resref"*.
- **Why it matters:** confirms the doc's warning that a 9-direction set cannot be complete
  from files alone; mirroring must be a render choice, not a fabricated asset.

### F10. `ANISND.IDS` maps every animation slot to a 4-letter soundset prefix
- `extracted/ANISND.ids` — 302 hex rows, e.g. `0x0300 SPSM` (smoke), `0x0400 SKLH` (trap
  skull), `0x6000 CHMB` (cleric male human), `0x6010 CHFB` (cleric female human).
- **Why it matters:** a creature's animation slot implies a default soundset base, so
  "play this animation with its voice" can be derived from data. The actual clips are ACM.

### Negative fact (do not ship as data)
`extracted/ANIMSND.2da` is a 38-line template with every action mapped to `hiccup`/`0`.
It is not a real animation→sound table. The real linkage is `ANISND.IDS` (F10) plus the
soundset fields in CRE.

### What the Ghidra report actually proves (and does not)
`baldur-pack/ghidra-findings.md` is rigorous about its own limits: names are Ghidra labels,
class names are inferred, and the only real string found is `CObject` (MFC). It proves a
refcount header at `obj-12`, a type tag at `+8`, a custom 1 MB pool allocator with a lock at
index 9, and a shared-pointer swap at `+0x0C` guarded by a critical section at `+0x10`.
It proves **nothing** about animations, casting, projectiles, sound or combat maths, and the
report's own follow-up notes (loot system) never produced decompiled functions.

---

## 3. Where the card contradicts or refines our docs

| Doc line (quoted) | Card evidence | Verdict |
|---|---|---|
| `CRE-ANIMATION-CHAIN.md` §5: "`.cre` bytes … **Absent.**" | **3,258 `.cre` files** in `extracted/`; 3,163 readable slots | **Stale.** Hop 1 is available now. |
| Same table: "`ANIMATE.IDS` (BG2) … **Absent.**" | `extracted/ANIMATE.ids`, 305 slots | **Stale.** Hop 2 is available. |
| Same table: "BAM corpus … **Absent** except one stray `BAM V1` file" | 107 `BAM V1` in `game/override` + 827 `BAMC` referenced by the pack | **Stale.** |
| Same table: "Rendered `<BAM>_fN.png` frames … **0.** The 2,915 frame-like PNGs … are item/spell icon frames" | **42,323 PNGs** under `icons/`, of which **19,020 + 18,928** are creature frame sets (`creatures/`, `creatures-cd3/`), 3,146 items, 101 sample | **Stale and understated.** |
| `CRE-ANIMATION-CHAIN.md` §1: "CRE header, offset **`0x0028`**, 4 bytes (dword)" | iesh: WORD at 0x28 (`cre_v10.py:84-87`) with an unknown WORD at 0x2A; **0 of 3,163** CREs have a non-zero 0x2A | **Refine:** read the WORD; the dword happens to work only because the high word is always 0 here. |
| `PACK-CONTRACT.md`: "The Creatures tab plays `<CRE resref>_fN.png`" | Creature frames are **animation-prefix** named (`ABATG1E_f0.png`, 513-frame sets); **0 of 3,196** creature resrefs match a frame stem | **Contradicted by this extraction.** The tab cannot match by resref; it needs the slot→prefix map or an "all sets" view. |
| `PACK-CONTRACT.md`: "`animations.csv` is a **summary** of what the pipeline rendered: one row per BAM" | The shipped role file `manifest-cd2.csv` names `.tis` sources, but all 827 are BAMC and header-consistent | **Refine:** typing must be by signature; the contract's `.tis`-suffix assumption is wrong for this pack. |
| `fight-logic.md`: "Attacks per round — Comes from creature (CRE) data, **stored doubled: 1 attack = 2**" | Raw `0x53` equals the CSV for 1, 3 and 4 APR (AATAQAH 1, ABAZIGAL 3, ABYDEM01 4). A 1-APR creature reads **1**, not 2 | **Contradicted for the bytes on this card** (GemRB may double after load). |
| `fight-logic.md`: THAC0 is a byte; "BG2 flips the sign internally" | `ABAZIGAL` `0x52 = 0xF8` = **−8 signed**, i.e. the stored byte itself is negative | **Refine:** treat as signed at read time. |
| `spell_anim_map.py`: "SPL extended-header projectile field (offset **0x26**)" vs `iesh-repo/…/spl.py:265-270` labelling **0x22** as projectile | Across **247 extended headers**: 0x22 is **always 1**; 0x26 varies **1…273** (49 distinct), the projectile-index range | **0x26 confirmed; iesh's descriptor is mislabelled** (empirical, not a doc conflict). |

---

## 4. Five features this unlocks, ranked

1. **Creature animation resolver + extraction priority.**
   Read `0x28` per CRE (3,163 today), map through `ANIMATE.ids` (305 names), rank slots by
   frequency (top: `0x6100 FIGHTER_MALE_HUMAN` 301, `0x6300 THIEF_MALE_HUMAN` 125,
   `0x6000 CLERIC_MALE_HUMAN` 119). Evidence: F1, F2. Blocker: hop 3 (slot→BAM prefix)
   remains absent — no `<hex>.INI` animation files and no `EXTANIM.2DA` on the card.
2. **A real Animations library from the 827 BAMC sets.**
   Surface `manifest-cd2.csv` rows as playable BAMC in Browse/Forge (median 54 cycles).
   Evidence: F5. This is the cheapest visible win: data and decoder already exist.
3. **Spell cast preview from real data, with route provenance.**
   Use `parsed/spell_animations.csv` (1,599 links; VVC 627 / projectile 612 / PRO 360) to
   attach the real BAM, and read PRO `0x10`/`0x18` to name the cast/impact WAVC.
   Evidence: F6, F7. Audio playback stops at ACM, but the link and metadata are real.
4. **Cycle labels from the engine's own action names.**
   Use `SEQ.IDS` (F3) and the BAM cycle LUT (F4) to label cycles Attack/Cast/Walk/etc.
   instead of indices, marked as inferred where order is not guaranteed.
5. **Stat-correct import validation and tooltips.**
   Validate `creatures.csv` against the CRE bytes with signed THAC0, attacks byte and five
   saves (F8), and expose `STATS.IDS` IDs (7 THAC0, 8 NUMBEROFATTACKS, 9–13 saves) in the
   effect/stat tooling. Evidence: F8 + `game/override/Stats.ids:8-14`.

Also worth building, but ranked lower: animation→soundset derivation (F10) to suggest a
voice for a creature sprite; and an engine-gap guard for PROJECTL opcode-141 projectiles.

---

## 5. Reproduction notes

```sh
R=/run/media/sirboydimus/RAVENBENCH/bg2
# slots in real creatures
python3 - <<'EOF'
import os,struct,collections
R='/run/media/sirboydimus/RAVENBENCH/bg2/extracted'
ids={int(l.split()[0],16):l.split()[1] for l in open(f'{R}/ANIMATE.ids',encoding='latin-1') if l[:2].lower()=='0x'}
c=collections.Counter()
for f in os.listdir(R):
    if f.lower().endswith('.cre'):
        d=open(os.path.join(R,f),'rb').read()
        if len(d)>0x2c: c[struct.unpack_from('<H',d,0x28)[0]]+=1
print(len(c), [(hex(k), ids.get(k,'?'), v) for k,v in c.most_common(5)])
EOF
# BAMC manifest cross-check
python3 - <<'EOF'
import csv,os,struct,zlib
R='/run/media/sirboydimus/RAVENBENCH/bg2'
rows=list(csv.DictReader(open(f'{R}/baldur-pack/manifest-cd2.csv',encoding='utf-8-sig')))
ok=bad=0
for r in rows[:40]:
    raw=open(f"{R}/extracted/{r['source_file']}",'rb').read()
    data=zlib.decompress(raw[12:]) if raw[:4]==b'BAMC' else raw
    f,c=struct.unpack_from('<HB',data,8)
    ok += (f,c)==(int(r['frames']),int(r['cycles'])); bad += (f,c)!=(int(r['frames']),int(r['cycles']))
print('match',ok,'mismatch',bad)
EOF
```

**Confidence tags used:** CONFIRMED = read from a real file/header or corroborated by an
independent parser; INFERRED = a mechanism consistent with data but not proven by a
decompiled function (notably anything about runtime ordering, e.g. cycle→SEQ mapping).
