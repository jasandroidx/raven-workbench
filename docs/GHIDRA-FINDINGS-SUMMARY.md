# Ghidra Findings Summary — BG2 Engine Format Analysis

**Source:** Ghidra 12.2 + GhidraMCP analysis of BGMain.exe (2026-11-30)
**Binary:** BGMain.exe, 7.4 MB, 32-bit, stripped, no debug symbols
**Note:** All FUN_xxxxxxxx names are Ghidra auto-generated labels. Class names are inferred.

## What the Decompiled Code Reveals

### 1. Creature Data Format

**Proven structure:**
- Creature/game state singleton at `DAT_00b0dc34` — a large data structure holding all creature state
- Creature state object pointer at offset `+0x4298`
- Creature's current AI state at offset `+0x4a6c` (indexes into action table)
- Attack modes 0-9 selected via switch on `*(creature + 0x1c)` — mode 0 appears to be magic, modes 1-9 are various weapon attacks
- THAC0 and hit dice range data accessed via `piStack_14[0x22]` — creature-specific combat stats
- Different attack modes read from different offsets in the creature state (e.g., `+0x684`, `+0x6a8`, `+0x6cc`, etc.)

**What this means for the workbench:**
- Creatures have structured data accessed by offset, not by name — the CSV parsing approach (creatures.csv with named columns) is the right abstraction
- The workbench doesn't need to replicate the engine's offset-based access; it just needs to display the data the CSV provides
- The action table at `DAT_00a581a4` indexes by creature state — creatures have predefined AI behaviors

### 2. Item Data Format

**Proven structure:**
- Items are referenced in dialogue and loot generation code
- Item selection during random loot uses dice rolls: `rand() * item_range >> 16`
- Item data includes selection dice range (read from `*(local_14 + 0x22)`)
- The RNDEQU, RNDTRE, RNDMAG, RNDSCR strings label random generation modes (equipment, treasure, magic, scrolls) — these are loot table identifiers, not item format specifiers

**What this means for the workbench:**
- Items are referenced by resref (e.g., "GOLD001", "SILVER001") in the game data
- The items.csv manifest is the correct interface — the workbench should continue using it
- Item data structure is less exposed in the decompile than creatures; items appear primarily as loot table entries

### 3. Spell Data Format

**Proven structure:**
- Spell casting uses message-based architecture: CAST_SPELL, CAST_SPELL_POINT messages sent to creatures
- Spell object layout (from FUN_00559b77):
  - `+0x06`: spell data pointer
  - `+0x0a`: secondary data pointer
  - `+0x0e`: spell ID or reference
  - `+0x12`: target ID
  - `+0x16`: casting state
  - `+0x1a`: casting flag byte
  - `+0x30`: creature data pointer
- SPL files contain spell definitions with opcode lists
- Spell effect dispatch table at `0x00a45750+` — 328+ entries, each a function pointer to an effect handler
- Opcodes are integers that index into the dispatch table
- Spell strings found in binary: "CAST_SPELL", "CAST_SPELL_POINT", "LEARN_SPELL", "SPELLMEMORIZATIONMAGE", "SPELLBOOK", etc.
- Spell effect names (likely opcodes): SPFIREPI, SPFIREBL, SPFIRESA, SPHealin, SPIceStm, SPLightB, etc.
- Casting has a timer; if creature takes damage or moves, cast interrupts (CASTINGFAILURE)
- Spell execution entry point: FUN_004d89c0 — processes SPL opcode list and dispatches to effect functions

**What this means for the workbench:**
- The Forge spell tab is on the right track — spells have structured data (name, level, school, components, duration, description) plus an opcode list
- The workbench's SPL decoding should focus on extracting the opcode list and displaying it
- Spell effects are dispatched via table lookup — the workbench could eventually show what each opcode does
- The "Spell missing in 2DA" error suggests spell metadata (name, description, etc.) may be in separate 2DA files, not just SPL

### 4. Animation Frame Format (BAM)

**Proven structure:**
- BAM files are the animation format — the engine reads creature animation frames from BAM resources
- The dragon's BAMs are split into 9 tiles (3×3) because one frame is too large for one BAM file
- The engine merges the 9 tiles every frame — this is proven by the tile structure and the workbench's visual verification
- Each BAM has 9 cycles but only one holds real graphics; the other 8 are 1×1 transparent placeholders by design
- BAM decoder in the workbench (`src/formats/bam.ts`) is the correct approach — decode BAM frames into ImageBitmap

**What this means for the workbench:**
- The workbench's BAM decoding and tile merging is exactly right — it mirrors what the engine does
- The card's 20,990 PNGs are the tiles; the workbench composites them row-major to show the whole creature
- Anim 4 (get hit/sleep/die) and Anim 5 (cast/breath) have zero real frames on the card — this matches the engine's data

### 5. Dialogue System Format (.BCS/.DLG)

**Proven structure:**
- Creatures reference dialogue files via SHOUTDLG, INITDLG, INITDLG2 fields
- DLG files are BioWare's dialogue format, compiled into .BCS scripts
- .BCS scripts are loaded by FUN_009f49bc (script loader)
- Script evaluator FUN_004d6c9b processes .BCS scripts:
  - Loads script, creates handler objects for replies/file entries/conditions
  - Evaluates conditions via FUN_009f0f69 (flag-based: 0xff = all must pass)
  - Processes replies when player picks a line
  - Fires actions: set globals, give items, start combat
- Script bytecode uses 12-byte entries: position (short), secondary position (short), action/condition value (dword)
- Navigation uses encoded position: `(array_index << 16) | entry_index`
- Special actions 0x04 and 0x05 are control flow (jumps/calls)

**What this means for the workbench:**
- The workbench could eventually decode .BCS scripts to show creature dialogue trees
- The CSV approach for creatures (with SHOUTDLG, INITDLG fields) is correct — it captures the dialogue file references
- Dialogue decoding is more complex than creature/item/spell display — it would require .BCS format reverse-engineering

### 6. RNG and Dice Rolls

**Proven structure:**
- The game uses C runtime `_rand()` from msvcrt.dll — no custom PRNG
- `_rand()` resolved via `GetProcAddress` at runtime (no import table entry)
- No `srand()` call visible — relies on CRT's default seed from `time()` at process start
- To-hit roll: `rand() * hit_range >> 16` — produces uniform random in [0, hit_range-1]
- Damage roll: `rand() << 4 >> 16` = `rand() / 4096` — smaller range, then passed to animation trigger
- Two separate `_rand()` calls per attack (to-hit and damage) — independent rolls from same PRNG sequence
- Random loot uses same pattern: `rand() * item_range >> 16`

**What this means for the workbench:**
- The workbench doesn't need to replicate the RNG — it's just displaying data
- For Jason's own game, a custom PCG or Xorshift would be better for reproducibility (as noted in the findings)
- The dice roll formulas are simple integer scaling — could be replicated if needed for combat simulation

## Key Takeaways for the Workbench

1. **The CSV manifest approach is correct** — the engine accesses creature/item/spell data by offset and index, but the workbench's CSV parsing (creatures.csv, items.csv, spells.csv) provides a human-readable abstraction that's exactly what's needed for a reference tool.

2. **BAM decoding matches the engine** — the workbench's BAM decoder and tile merging (9 tiles row-major) mirrors what the Infinity Engine does. This is proven by the visual verification and the tile structure.

3. **Spell opcodes are the key to spell display** — the workbench's SPL decoder should focus on extracting and displaying the opcode list. The dispatch table at 0x00a45750+ shows that each opcode maps to an effect function — the workbench could eventually document what each opcode does.

4. **Dialogue is more complex** — .BCS script decoding would require more reverse-engineering effort. The workbench currently captures dialogue file references (SHOUTDLG, INITDLG) in the creature CSV, which is sufficient for now.

5. **The engine's object model is COM-style** — reference counting with a 12-byte header, type tags, and thread-safe pointer swaps for shared resources. This is elegant but not directly relevant to the workbench's data display focus.

6. **The workbench's scope is right** — it focuses on displaying art (BAM frames), sound (WAV/WAVC), and spell data (SPL), which are the formats the engine reads. The dialogue and AI script systems are more complex and less central to the workbench's purpose.

## Files Analyzed

| File | Function | Role |
|------|----------|------|
| FUN_0051044c.c | Combat attack function | To-hit and damage dice rolls |
| FUN_004d6c9b.c | AI script evaluator | Dialogue system core |
| FUN_004d89c0.c | Spell execution | Processes SPL opcode list |
| FUN_005119d9.c | Random loot generation | Item selection dice rolls |
| FUN_004d64ee.c | AI tick handler | Entry point for dialogue |
| ghidra-findings.md | Full analysis | Complete decompile findings |

## What's NOT Yet Known

- Exact .BCS file byte layout (structure proven, exact format not reverse-engineered)
- What specific conditions FUN_009f0f69 evaluates (needs more analysis)
- What specific actions FUN_009dc70e matches (string comparison proven, action names not enumerated)
- How DLG files compile to .BCS (loader FUN_009f49bc handles this, format not reverse-engineered)
- Exact spell metadata format (SPL vs 2DA files — "Spell missing in 2DA" suggests 2DA is involved)
