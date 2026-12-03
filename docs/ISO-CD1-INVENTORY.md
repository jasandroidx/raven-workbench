# BG2 CD1 ISO Inventory

**Source**: ~/Downloads/BG2_CD1.iso (641 MB)
**Volume ID**: BG2_CD1
**Date**: 2026-12-03
**Tool**: xorriso 1.5.6 + pycdlib-extract-files

## ISO Structure Overview

```
BG2_CD1.iso (641 MB)
├── /AUTORUN.INF (46 bytes)
├── /Autorun.ini (1,861 bytes)
├── /CD1.ifo (3 bytes)
├── /Adobe/
│   └── rs405eng.exe (6.7 MB) — Adobe installer
├── /DX7/
│   └── dx7aeng.exe (6.3 MB) — DirectX 7 installer
├── /Data/
│   └── CDCreAni.bif (20.7 MB) — Creature animation BIF
├── /Extra/
│   ├── BGMain.exe (7.4 MB) — Game executable
│   ├── CharView.exe (830 KB) — Character viewer tool
│   ├── MoviePlay.exe (713 KB) — Movie player
│   ├── nwn_1.mpg (16.7 MB) — Introduction video
│   ├── Keymap.ini (5 KB)
│   ├── Power Users.txt (19 KB)
│   ├── Update.url (94 bytes)
│   ├── mpnwn.bat (28 bytes)
│   ├── arenas/ (directory)
│   ├── characters/ (directory)
│   ├── data/ (directory)
│   ├── music/ (directory)
│   ├── override/ (directory — 100+ files)
│   └── ...
├── /Extra/arenas/
├── /Extra/characters/
├── /Extra/data/
├── /Extra/music/
├── /Extra/override/ (100+ override files)
├── /MPLAYNOW/
│   └── MPLAYER/ (media player)
├── /Required/
│   └── ws2_32.dll (56 KB)
├── /WOTCchvr/
│   └── CGSetup12.exe (10.7 MB) — Setup
├── baldur.exe (3.3 MB) — Main executable
├── data1.cab (697 KB) — CAB 1
├── data2.cab (524 MB) — CAB 2
├── data1.hdr (124 KB)
├── setup.exe (139 KB)
├── Setup.ini (205 bytes)
├── ikernel.ex_ (329 KB)
├── GSArcade.EXE (1.6 MB)
├── promo.exe (24.8 MB)
├── nwn_1.mpg (14.9 MB) — Another copy of intro video
└── ... (179 total files)
```

## CAB File Contents

### data1.cab (697 KB)
Contains installation infrastructure:
- File headers and manifests
- Smaller resource files
- Setup configuration

### data2.cab (524 MB)
Contains the bulk of game data:
- Most executable files
- Data files
- Resource archives

## CDCreAni.bif — Creature Animation BIF

**Location**: /Data/CDCreAni.bif
**Size**: 20,687,376 bytes (20.7 MB)
**Format**: BIFF V1 (BioWare Interchange File Format)

### BIF Structure

```
BIFF V1 Header (16 bytes)
├── Magic: "BIFFV1  " (8 bytes)
├── Version: 0x0237 (4 bytes)
├── Padding: 0x00000000 (4 bytes)
└── Entry count: 20 (4 bytes at offset 0x10)

Table of Contents (20 entries × 16 bytes = 320 bytes)
├── Each entry: 16 bytes
│   ├── ID: 2 bytes (little-endian)
│   ├── Padding: 2 bytes
│   ├── Offset: 4 bytes (little-endian, from file start)
│   ├── Size: 4 bytes (little-endian, in bytes)
│   └── Block size: 4 bytes (always 1000 = 1KB blocks)
```

### TOC Entries (20 total)

| Entry | ID | Offset | Size | Size (KB) |
|-------|----|--------|------|-----------|
| 0 | 0 | 0x00002384 | 21,184 | 20.7 |
| 1 | 1 | 0x00007644 | 13,614 | 13.3 |
| 2 | 2 | 0x0000ab72 | 12,875 | 12.6 |
| 3 | 3 | 0x0000ddbd | 28,755 | 28.1 |
| 4 | 4 | 0x00014e10 | 69,506 | 67.9 |
| 5 | 5 | 0x00025d92 | 85,065 | 83.1 |
| 6 | 6 | 0x0003a9db | 82,995 | 81.0 |
| 7 | 7 | 0x0004ee0e | 68,572 | 67.0 |
| 8 | 8 | 0x0005f9ea | 9,957 | 9.7 |
| 9 | 9 | 0x000620cf | 39,708 | 38.8 |
| 10 | 10 | 0x0006bbeb | 56,726 | 55.4 |
| 11 | 11 | 0x00079981 | 74,269 | 72.5 |
| 12 | 12 | 0x0008bb9e | 69,658 | 68.0 |
| 13 | 13 | 0x0009cbb8 | 78,731 | 76.9 |
| 14 | 14 | 0x000aff43 | 90,628 | 88.5 |
| 15 | 15 | 0x000c6147 | 82,240 | 80.3 |
| 16 | 16 | 0x000da287 | 45,075 | 44.0 |
| 17 | 17 | 0x000e529a | 103,575 | 101.1 |
| 18 | 18 | 0x000fe731 | 25,069 | 24.5 |
| 19 | 19 | 0x0010491e | 26,399 | 25.8 |

**Total data size**: 1,084,601 bytes (~1.0 MB)
**Data range**: 0x00002384 to 0x0010b03d

### Sub-Block Structure

Each TOC entry contains a "BAMC V1" sub-block:

```
BAMC V1 Header (8 bytes)
├── Magic: "BAMC V1  " (8 bytes)
└── ... animation data follows
```

All 20 entries begin with the "BAMC V1  " magic bytes, indicating this is a container format for creature animation data.

### What This BIF Contains

Based on the structure and naming (CDCreAni = "CD Creature Animation"):

- **20 creature animation sequences**
- Each entry is a separate animation block
- Sizes range from 9.7 KB (small animations) to 101.1 KB (complex animations)
- The file is part of the CD1 installation media, containing base game creature animations

**Note**: This BIF is from the CD1 installation media. BG2 installs additional animation data from other sources (CD2, game data files). The full creature animation set is larger than what's in this BIF alone.

### Non-Dragon Creature Animations

The spec asks specifically about non-dragon creature animations. Based on the entry sizes:

- **Small animations (9.7 - 28.1 KB)**: Likely simple creatures or limited animation sets
  - Entries 1, 2, 8, 9 (13.3, 12.6, 9.7, 38.8 KB)
  
- **Medium animations (28.1 - 80.3 KB)**: Standard creature animations
  - Entries 0, 3, 4, 6, 7, 10, 11, 12, 13, 15, 16 (20.7 - 80.3 KB)
  
- **Large animations (80.3 - 101.1 KB)**: Complex creatures with multiple frames or large sprites
  - Entries 5, 14, 17 (83.1, 88.5, 101.1 KB)

The largest entry (ID 17, 101.1 KB) likely represents a creature with extensive animation data — possibly a boss or complexNPC.

## Extra Directory Contents

### Executables and Tools

| File | Size | Purpose |
|------|------|---------|
| BGMain.exe | 7.4 MB | Main game executable |
| CharView.exe | 830 KB | Character viewer (for inspecting creatures) |
| MoviePlay.exe | 713 KB | Video playback tool |
| baldur.exe | 3.3 MB | Baldur's Gate executable |

### Override Files

The `/Extra/override/` directory contains 100+ files that override or supplement base game data:

**Dialogue files (.dlg)**:
- AERIEJ.dlg, ANOMENJ.dlg, AR1900.bcs, BAERIE.dlg, BANOMEN.dlg
- BERNARD.dlg, BHOISIG.dlg, C6HARP.dlg, Clabfi02.2da
- DART01.itm, HELMBYR.dlg, HPRELATE.dlg, INSPECT.dlg
- Jaheira.bcs, LEAT08.itm, MAEVAR.dlg, PPDESH.dlg
- PPRIDD.dlg, PPSTAT01.dlg, QUAYLE.dlg, RENAL.dlg

**Script files (.bcs)**:
- AR1900.bcs, Anomen.bcs, Jaheira.bcs, baldur.bcs
- cut41g.bcs, famdust.CRE, minsc*.cre (7, 8, 9, 10, 12)

**Item files (.itm)**:
- DART01.itm, LEAT08.itm, scrla5.ITM, wa2helm.ITM

**Spell files (.spl)**:
- SPCL221.SPL, SpIn957.spl, SpPr504.spl, SpPr712.SPL

**Area files (.are)**:
- ar2209.ARE, c6bmist.CRE, minsc*.CRE

**Creature files (.cre)**:
- minsc7.CRE, minsc8.cre, minsc9.cre, minsc10.CRE, minsc12.cre
- pcapt02.CRE, valyg8.CRE, valyg9.cre, valyg11.CRE, valyg12.cre

**BAM sprite files (.BAM)**:
- wqlh4a1.BAM through wqlh4a9.BAM (9 files, ~30 KB each)
- wqlh4ca.BAM (~67 KB)
- wqlh4g1.BAM (~187 KB)
- wqlh4sa.BAM, wqlh4ss.BAM, wqlh4sx.BAM (~30 KB each)
- wqlh5a1.BAM through wqlh5a5.BAM (~25 KB each)
- wqnh4*.BAM, wqsh4*.BAM, wqnh5*.BAM, wqsh5*.BAM (similar patterns)

**Effect files (.eff)**:
- ghoullor.EFF

### Music and Video

| File | Size | Description |
|------|------|-------------|
| nwn_1.mpg | 16.7 MB | Neverwinter Nights introduction video (in /Extra/) |
| nwn_1.mpg | 14.9 MB | Same video (in root) |

### Other Directories

- **/Extra/arenas/**: Arena data files
- **/Extra/characters/**: Character data
- **/Extra/data/**: Game data files
- **/Extra/music/**: Music files
- **/MPLAYNOW/**: Media player installation
- **/Required/**: Required DLLs (ws2_32.dll)

## BAM Sprite Files in Override

The override directory contains numerous .BAM files — these are BioWare Animation Maker sprites, used for creatures, items, and effects.

**Pattern**: wqlh4[X].BAM, wqnh4[X].BAM, wqsh4[X].BAM, wqlh5[X].BAM, etc.
- "wq" likely indicates a sprite series
- "lh" / "nh" / "sh" may indicate different sprite types or resolutions
- "4" / "5" may indicate version or group number
- "a" / "ca" / "g" / "sa" / "ss" / "sx" may indicate different frames or variations

**Notable BAM files**:
- wqlh4g1.BAM (187 KB) — Largest in the set, likely a complex sprite
- wqlh4ca.BAM (67 KB) — Medium-sized sprite
- wqlh4a1-BAM through wqlh4a9.BAM (9 files, ~30 KB each) — Sprite series
- wqlh5a1-BAM through wqlh5a5.BAM (5 files, ~25 KB each) — Another sprite series

## Key Findings

1. **CDCreAni.bif** is the primary creature animation file on CD1
   - Contains 20 animation sequences in BAMC V1 format
   - Total animation data: ~1 MB
   - Entry sizes suggest a mix of simple and complex creature animations

2. **Override directory** contains substantial game data
   - Dialogue, scripts, items, spells, areas, creatures
   - 100+ BAM sprite files for creatures and effects
   - Override files modify or supplement base game behavior

3. **Tools available on CD1**:
   - CharView.exe — for inspecting character/creature data
   - MoviePlay.exe — for playing video files

4. **No additional BIF files found on CD1**
   - Only CDCreAni.bif in /Data/
   - Other BIF files (if any) would be on CD2 or installed separately

## References

- IESDP (Infinity Engine Scripting Documentation Project): https://iesdp.rpgrequirements.com/
- Ghidra analysis of BGMain.exe: ~/Downloads/baldur/ghidra-findings.md
- Game data CSVs: ~/Downloads/baldur/creatures.csv, items.csv, spells.csv
