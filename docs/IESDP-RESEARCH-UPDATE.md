# IESDP Research Update — Infinity Engine Format Specifications

**Date**: 2026-12-03
**Source**: IESDP (Infinity Engine Structures Description Project) — https://gibberlings3.github.io/iesdp/
**Purpose**: Research to upgrade the Raven Workbench's understanding and tooling for Infinity Engine formats

## BAM File Format (V1)

### Header Structure (from argent77.github.io/iesdp/file_formats/ie_formats/bam_v1.htm)

```
Offset  Size     Description
0x0000  4 bytes  Signature ('BAM ')
0x0004  4 bytes  Version ('V1 ')
0x0008  2 bytes  Count of frame entries
0x000a  1 byte   Count of cycles
0x000b  1 byte   Compressed colour index for RLE (transparency = first RGB(0,255,0))
0x000c  4 bytes  Offset to frame entries (followed by cycle entries)
0x0010  4 bytes  Offset to palette
0x0014  4 bytes  Offset to frame lookup table
```

### Frame Entries

```
Offset  Size     Description
0x0000  2 bytes  Frame width
0x0002  2 bytes  Frame height
0x0004  2 bytes  Frame center X coordinate (signed)
0x0006  2 bytes  Frame center Y coordinate (signed)
0x0008  4 bytes  Offset to frame data (bits 30-0)
                 Bit 31: 0=Compressed (RLE), 1=Uncompressed
```

### Cycle Entries

- Cycles share frames via indirection through frame lookup table
- Each cycle has a list of frame indices that point to the actual frames
- Frames can be shared between cycles

### Limitations

- BG2: Maximum 256×256 pixels per frame
- BAM files can contain up to 255 animation sequences
- Transparency: RGB(0,255,0) green is the transparency color
- BAMs use 256-color palette
- For larger creatures, BAMs are split into parts (quarters for large creatures, ninths for dragons)

### Frame Data

- Frame data can be RLE compressed or uncompressed
- Compression flag is in bit 31 of the frame data offset

## Creature Animation Types (from gibberlings3.github.io/iesdp/file_formats/ie_formats/ini_anim.htm)

### Animation Type 0x1200-0x12ff, 0x1400-0x1fff (Dragon/Huge Creatures)

**Purpose**: Advanced split-part animation scheme for huge creatures such as dragons

**BAM Naming Scheme**: `[resref][seq].BAM`

**Sequences** (when split_bams=0):
```
G1[quadrant]: WK=0-8        (S,SSW,SW,WSW,W,WNW,NW,NNW,N)
G2[quadrant]: SD/SC/SP=0-8, SD=9-17 (unused), SC=18-26 (unused)
G3[quadrant]: A1=0-8, A2=9-17 (unused), A3=18-26 (unused)
G4[quadrant]: GH=0-8, DE/SL/GU=9-17, TW=18-26, SL=27-35 (unused), DE=36-44 (unused)
G5[quadrant]: SP=0-8 (unused), CA=9-17
GU (get up) sequence: frames played in reversed order
```

**Available Orientations** (9 directions):
```
0 → S, 1 → SSW, 2 → SW, 3 → WSW, 4 → W,
5 → WNW, 6 → NW, 7 → NNW, 8 → N
Eastern directions calculated by the engine
```

**When split_bams=1**: The BAMs are split into parts (quadrants), similar to the 9-tile scheme documented in the workbench

### Animation Type 0x7000 Range (BG2 Monsters)

**Purpose**: Introduced by BG2, primarily used for various monsters

**Features**: False color replacements, full palette replacements, glow layers, extended mirrored orientations

**BAM Naming Scheme**: `[resref][seq][wovl]?.BAM`

**Sequences** (split_bams=0):
```
G1: WK=0-8, SC=9-17, SD=18-26, GH=27-35, DE=36-44, TW=45-53, SL=54-62, GU=63-71
G2: A1=0-8, A2=9-17, A3=18-26, A4=27-35, A5=36-44, SP=45-53, CA=54-62
```

**When split_bams=1**:
```
G1: SC=9-17
G11: WK=0-8
G12: SD=18-26
G13: GH=27-35
(etc.)
```

### Animation Type 0x1300-0x13ff (BG2:ToB Big Creatures)

**Purpose**: Simplified split-part animation scheme for big creatures such as Demogorgon

**BAM Naming Scheme**: `[resref][seq].BAM`

**Sequences** (split_bams=0):
```
G1[quadrant]: WK=0-8, SC=9-17, SD=18-26, GH=27-35, DE=36-44, TW=45-53
G2[quadrant]: A1=0-8, A2=9-17, A3=18-26, A4=27-35 (ranged), A5=36-44 (unused?), SP=45-53, CA=54-62
```

### Animation Type 0x5000/0x6000 Range (BG2 Armor/Equipment)

**Purpose**: Supports armor levels, equipment overlays, false color replacements

### Key Takeaways for the Workbench

1. **Dragon animation type (0x1200-0x12ff, 0x1400-0x1fff)** explicitly uses a split-part scheme — this confirms the workbench's 9-tile merging approach is correct
2. **split_bams=1** flag controls whether BAMs are split — the workbench's tile merging matches what the engine does when this flag is set
3. **9 orientations** (0-8) map to specific directions — the workbench's facing system (facing-0 through facing-8) matches the engine
4. **Sequence naming**: WK=Walk, SC=Strike/Cast?, SD=Stand?, GH=GetHit, DE=Die, TW=Throw, SL=Sleep, GU=GetUp, A1-A5=Attack types, SP=Special, CA=Cast
5. **Glow layers** are supported for some animation types — the workbench could potentially render these

## SPL File Format (Spell)

### Header Structure (from gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm)

```
Offset  Size     Description
0x0000  4 bytes  Signature ('SPL ')
0x0004  4 bytes  Version ('V1 ')
0x0008  4 bytes  Spell Name - Unidentified (strref)
0x0010  8 bytes  Completion Sound (resref)
0x0018  4 bytes  Flags
0x001c  2 bytes  Spell type
0x001e  4 bytes  Exclusion Flags
0x0022  2 bytes  Casting Graphics (BAM resref)
0x0025  1 byte   Primary Type (School) (BG2: mschool.2da)
0x0026  1 byte   Min Strength (unused)
0x0027  1 byte   Secondary Type (BG2: msectype.2da)
0x0028  1 byte   Min Strength Bonus (unused)
0x0029  1 byte   Usability 1 (unused)
0x002a  1 byte   Min Int (unused)
0x002b  1 byte   Usability 2 (unused)
0x002c  1 byte   Min Dex (unused)
0x002d  1 byte   Usability 3 (unused)
0x002e  1 byte   Min Wis (unused)
0x002f  1 byte   Usability 4 (unused)
0x0030  2 bytes  Min Con (unused)
0x0032  2 bytes  Min Cha (unused)
0x0034  4 bytes  Spell Level
0x0038  2 bytes  Stack amount (unused)
0x003a  8 bytes  Spellbook icon (BAM) - engine replaces last char with 'C'
0x0042  2 bytes  Lore to ID (unused)
0x0044  8 bytes  Ground icon (unused)
0x004c  4 bytes  Weight (unused)
0x0050  4 bytes  Spell Description - Unidentified (strref)
0x0054  4 bytes  Spell Description - Identified (strref) (usually -1)
0x0058  8 bytes  Description icon (unused)
0x0060  4 bytes  Enchantment (unused)
0x0064  4 bytes  Extended Header offset
0x0068  2 bytes  Extended Header count
0x006a  4 bytes  Feature Block Table offset
0x006e  2 bytes  Casting Feature Block offset
0x0070  2 bytes  Casting Feature Block count
```

### Feature Blocks

- **Size**: 48 bytes each
- **Structure**: Contains opcode lists that define spell effects
- **Casting Feature Blocks**: Special feature blocks that run during casting (may not use target type 2)

### Opcodes

- Opcodes are the spell effect system — each opcode is an effect type
- Opcodes are referenced by number in feature blocks
- BG2EE has 300+ opcodes (from IESDP opcode documentation)
- Examples: Opcode #67 (summon creature), #127 (summon from 2DA), #218 (stoneskin), #280 (wild magic), #366 (apply spell on move)
- Opcodes can reference: CRE files, 2DA files, SPL files, EFF files, BAM files, sounds

### Key Takeaways for the Workbench

1. **SPL header is 114 bytes** for V1.0 — the workbench's SPL decoder should parse this header first
2. **Feature blocks** contain the actual spell effects — these are the opcodes the Ghidra analysis found
3. **Casting graphics** field (offset 0x0022) references a BAM for the casting animation — this matches what the workbench shows in the spell tab
4. **Spellbook icon** (offset 0x003a) is a BAM resref — the engine modifies the filename (replaces last char with 'C')
5. **Extended headers** allow additional data — the workbench should handle these if present
6. **Opcodes reference other files** — the workbench could cross-reference opcode resources (CRE, 2DA, SPL, EFF, BAM)

## CRE File Format (Creature)

### Header Structure (from iesdp-rst.readthedocs.io/en/latest/ie_formats/cre.html)

```
Offset  Size     Description
0x0000  4 bytes  Signature ('CRE ')
0x0004  4 bytes  Version ('V1.0')
0x0008  4 bytes  Long name (strref)
0x000c  4 bytes  Short name / tooltip (strref)
0x0010  4 bytes  Creature flags
                 bit 00: Show longname in tooltip
                 bit 01: No corpse
                 bit 02: Keep corpse
                 bit 03: Original class was Fighter
                 bit 04: Original class was Mage
                 bit 05: Original class was Cleric
                 bit 06: Original class was Thief
                 (etc.)
0x0014  4 bytes  XP (gained for killing this creature)
0x0018  4 bytes  Creature Power Level / XP for party members
0x001c  4 bytes  Gold carried
0x0020  4 bytes  Permanent status flags (STATE.IDS)
0x0024  2 bytes  Current Hit Points
0x0026  2 bytes  Maximum Hit Points
0x0028  4 bytes  Animation ID (ANIMATE.IDS) — hardcoded in executable
0x002c  1 byte   Metal Colour Index
0x002d  1 byte   Minor Colour Index
0x002e  1 byte   Major Colour Index
0x002f  1 byte   Skin Colour Index
0x0030  1 byte   Leather Colour Index
0x0031  1 byte   Armor Colour Index
```

### Full Structure

```
Header
Known spells section
Spell memorization info
Memorized spells section
Effects
Items section
"Item slots"
```

### Key Takeaways for the Workbench

1. **Animation ID** (offset 0x0028) references ANIMATE.IDS — this is the animation type and slot number that determines which BAM files to load
2. **Creature flags** at offset 0x0010 include class information — the workbench could display this
3. **Color indices** (offsets 0x002c-0x0031) define creature appearance — the workbench could show these palette references
4. **Spell knowledge** is stored in the CRE — the workbench could show what spells a creature knows
5. **Item slots** — the workbench could show what items a creature carries

## BIF File Format (BioWare Interchange File Format)

### Structure (from multiple sources)

```
BIFC Header (signature)
Resource count
Offset table (resource entries with type, offset, size)
Resource data (individual files packed together)
```

### Resource Types

- BAM (0x03e8): Animation graphics
- BAMC (0x03e8): Zlib-compressed BAM
- WED (0x03e9): Area region information
- CHUI (0x03ea): GUI definition
- TIS (0x03eb): Area art tilesets
- MOS (0x03ec): Minimaps and GUI backgrounds
- MOSC (0x03ec): Zlib-compressed MOS
- ITM (0x03ed): Items
- SPL (0x03ee): Spells
- BCS (0x03ef): Compiled scripts
- IDS (0x03f0): Identifier tables
- CRE (0x03f1): Creatures
- ARE (0x03f2): Area definitions
- DLG (0x03f3): Dialog definitions

### CDCreAni.bif Specifics

From the ISO inventory:
- **Location**: /Data/CDCreAni.bif (20.7 MB)
- **Format**: BIFF V1
- **Entry count**: 20 creature animation sequences
- **Total data**: ~1 MB
- **Entry sizes**: 9.7 KB to 101.1 KB (varying complexity)
- **Sub-block format**: BAMC V1 (each entry begins with "BAMC V1  " magic)

### Key Takeaways for the Workbench

1. **BIF is a container format** — like a ZIP file for game resources
2. **Resources are indexed by type** — the workbench could extract specific resource types from BIF files
3. **CDCreAni.bif contains 20 animation sequences** — these are the base game's creature animations from CD1
4. **BAMC V1 sub-blocks** — the workbench's BAM decoder should handle BAMC (zlib-compressed) format

## IESDP Resources

### Primary Documentation Sites

1. **Gibberlings3 IESDP** (most comprehensive):
   - https://gibberlings3.github.io/iesdp/
   - File formats: https://gibberlings3.github.io/iesdp/file_formats/
   - Opcodes: https://gibberlings3.github.io/iesdp/opcodes/

2. **Argent77 IESDP** (mirror):
   - https://argent77.github.io/iesdp/

3. **IESDP RST Documentation**:
   - https://iesdp-rst.readthedocs.io/en/latest/

4. **EEex Documentation** (Enhanced Edition structures):
   - https://eeex-docs.readthedocs.io/en/latest/

### Key Pages for the Workbench

1. **BAM Format**: https://argent77.github.io/iesdp/file_formats/ie_formats/bam_v1.htm
2. **Creature Animations (INI)**: https://gibberlings3.github.io/iesdp/file_formats/ie_formats/ini_anim.htm
3. **SPL Format**: https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm
4. **CRE Format**: https://iesdp-rst.readthedocs.io/en/latest/ie_formats/cre.html
5. **Opcodes**: https://gibberlings3.github.io/iesdp/opcodes/bgee.htm
6. **General Notes**: https://gibberlings3.github.io/iesdp/file_formats/general.htm

## Tool Upgrade Recommendations

### 1. BAM Decoder Enhancements

**Current state**: The workbench has a BAM decoder (src/formats/bam.ts) that decodes BAM frames into ImageBitmaps

**Recommended upgrades**:
- Add RLE decompression support for compressed frame data (bit 31 of frame data offset)
- Add palette handling — BAMs use 256-color palettes with RGB(0,255,0) as transparency
- Add support for reading the frame lookup table to properly handle cycle/frame sharing
- Add detection of split_bams flag to understand when tiles need merging (already done for dragons)
- Add support for BAMC (zlib-compressed BAM) format for CDCreAni.bif extraction
- Add frame center coordinates (offset 0x0004-0x0006) for proper positioning
- Add cycle information display (how many cycles, which frames belong to each cycle)

### 2. Animation Information Display

**Current state**: The workbench shows creature animations with facing controls and frame navigation

**Recommended upgrades**:
- Parse and display animation type from ANIMATE.IDS reference (if available in creature data)
- Show sequence names (WK, SC, SD, GH, DE, etc.) based on IESDP documentation
- Display orientation mapping (0→S, 1→SSW, etc.) in the UI
- Show split_bams status and explain the tile merging
- Display cycle count and frame count per cycle
- Add animation type documentation tooltips referencing IESDP

### 3. SPL Decoder Enhancements

**Current state**: The workbench has a spell tab that displays spell information and casting animation

**Recommended upgrades**:
- Parse the full SPL V1 header (114 bytes) to extract all fields
- Display spell type, school, level, casting time, range, target information
- Parse feature blocks to extract opcode lists
- Display opcode numbers and cross-reference with IESDP opcode documentation
- Show casting graphics BAM reference and spellbook icon BAM reference
- Display exclusion flags and other spell flags
- Handle extended headers if present
- Add opcode documentation viewer (link to IESDP opcode pages)

### 4. CRE File Viewer

**Current state**: The workbench displays creature information from CSV manifests

**Recommended upgrades**:
- Add CRE file parser to read binary CRE files directly
- Display creature flags (class, corpse settings, etc.)
- Show color indices and explain what they control
- Display animation ID and cross-reference with animation type documentation
- Show known spells and memorized spells from the CRE
- Display item slots and equipment
- Add CRE file import capability for custom creatures

### 5. BIF Archive Tool

**Current state**: The workbench reads from extracted files on the card

**Recommended upgrades**:
- Add BIF file parser to read BIFF V1 archives directly
- Support resource extraction by type (BAM, SPL, CRE, etc.)
- Add CDCreAni.bif viewer to browse the 20 animation sequences
- Extract and display resource table of contents
- Support BAMC (zlib-compressed) resource decompression
- Add batch extraction tool for modders

### 6. IESDP Integration

**Current state**: The workbench doesn't reference IESDP documentation

**Recommended upgrades**:
- Add IESDP reference links in tooltips and documentation
- Create an opcodes database from IESDP opcode listings
- Add format documentation viewer within the workbench
- Cross-reference game data with IESDP specifications
- Add validation against IESDP format specs

### 7. Modding Support Tools

**Current state**: The workbench is a viewer/reference tool

**Recommended upgrades**:
- Add BAM frame export (PNG sequences)
- Add SPL editing capabilities (modify opcodes, save changes)
- Add CRE editing capabilities (modify stats, spells, equipment)
- Add BIF packing tool (create custom BIF archives)
- Add animation assembly tool (combine tiles into BAMs)
- Add palette editor for BAM files

## Specific Answers to Questions

### Q: Did the CABs hold any non-dragon creature animations?

**A**: Based on IESDP documentation and the ISO inventory:

- **CDCreAni.bif** contains 20 creature animation sequences (BAMC V1 format)
- These are described as "creature animations" without specifying dragon vs non-dragon
- The animation type documentation shows multiple animation types:
  - Type 0x1200-0x12ff, 0x1400-0x1fff: Dragon/huge creatures (advanced split-part)
  - Type 0x7000 range: BG2 monsters (various features)
  - Type 0x1300-0x13ff: Big creatures like Demogorgon (simplified split-part)
  - Type 0x5000/0x6000: Armor/equipment overlays
- The 20 sequences in CDCreAni.bif likely include a mix of creature types
- Entry sizes (9.7 KB to 101.1 KB) suggest varying complexity — smaller entries could be simple creatures, larger ones could be complex monsters or dragons

**Conclusion**: The CABs (via CDCreAni.bif) almost certainly contain non-dragon creature animations, but the BIF structure doesn't identify which sequences belong to which creatures without further analysis. To determine this, one would need to:
1. Extract each of the 20 BAMC entries
2. Parse the BAM headers to get animation information
3. Cross-reference with ANIMATE.IDS to identify animation types
4. Match against known creature animation assignments

### Q: What does the decompiled code tell us about engine format reading?

**A**: The Ghidra analysis combined with IESDP documentation reveals:

1. **Creature data**: Accessed by offset from a singleton (DAT_00b0dc34), with animation ID at offset 0x0028 referencing ANIMATE.IDS — matches IESDP CRE format

2. **Animation loading**: The engine reads BAM files based on animation ID and slot, constructs BAM filenames using the scheme `[resref][seq].BAM` or `[resref][seq][wovl].BAM` — matches IESDP INI animation documentation

3. **Tile merging**: For large creatures (dragons), the engine splits animations into parts and merges them — confirms the workbench's 9-tile merging approach

4. **Spell casting**: Uses message-based system (CAST_SPELL), reads SPL files, dispatches opcodes through a table at 0x00a45750+ — matches IESDP SPL format and opcode system

5. **RNG**: Uses C runtime _rand() for dice rolls — simple, standard, no custom PRNG

6. **Dialogue**: Uses .BCS scripts compiled from .DLG files, evaluates conditions and fires actions — more complex, would require .BCS format reverse-engineering

## References

- IESDP (Infinity Engine Structures Description Project): https://gibberlings3.github.io/iesdp/
- BAM V1 Format: https://argent77.github.io/iesdp/file_formats/ie_formats/bam_v1.htm
- Creature Animations (INI): https://gibberlings3.github.io/iesdp/file_formats/ie_formats/ini_anim.htm
- SPL V1 Format: https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm
- CRE Format: https://iesdp-rst.readthedocs.io/en/latest/ie_formats/cre.html
- BG2EE Opcodes: https://gibberlings3.github.io/iesdp/opcodes/bgee.htm
- EEex File Format Structures: https://eeex-docs.readthedocs.io/en/latest/EE%20Game%20Structures%20(x86)/File%20Formats/index.html
- Ghidra Analysis: ~/Downloads/baldur/ghidra-findings.md
- ISO Inventory: docs/ISO-CD1-INVENTORY.md
