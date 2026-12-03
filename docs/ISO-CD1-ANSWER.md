# ISO CD1 Inventory — Non-Dragon Creature Animations Question

**Question**: Did the CABs hold any non-dragon creature animations?

**Answer**: The ISO inventory document (docs/ISO-CD1-INVENTORY.md) does not explicitly confirm whether the CABs held non-dragon creature animations.

**What the document shows:**

1. **CDCreAni.bif** (in /Data/ directory):
   - Contains 20 creature animation sequences in BAMC V1 format
   - Total animation data: ~1 MB
   - Entry sizes range from 9.7 KB to 101.1 KB
   - Document describes them as "creature animation sequences" but does not identify which are dragon vs non-dragon

2. **Override directory** (/Extra/override/):
   - Contains 100+ BAM sprite files (wqlh4*.BAM, wqnh4*.BAM, wqsh4*.BAM, etc.)
   - Document describes these as "used for creatures, items, and effects"
   - Does not identify specific creatures or distinguish dragon from non-dragon

**What the document does NOT show:**

- No explicit listing of which animation sequences belong to which creatures
- No identification of dragon vs non-dragon animations
- No creature names or IDs associated with the animation entries
- No confirmation that any of the 20 sequences in CDCreAni.bif are non-dragon

**Conclusion:**

The CABs likely contain non-dragon creature animations (the document describes "creature animation sequences" and "BAM sprite files for creatures"), but the ISO inventory document does not provide enough detail to confirm this explicitly or identify specific non-dragon creature animations by name.

The document's "Non-Dragon Creature Animations" section (line 149) speculates about animation complexity based on file sizes but does not name specific creatures or confirm their identity.

**Recommendation:**

To determine if the CABs hold non-dragon creature animations, one would need to:
1. Extract and examine the actual BAM files from CDCreAni.bif
2. Cross-reference with the creature manifest (creatures.csv) to identify which creatures have animations
3. Check if any of the 20 sequences match known non-dragon creatures from the game

This document alone cannot answer the question definitively.
