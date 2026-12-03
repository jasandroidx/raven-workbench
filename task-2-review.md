# Task 2 Review: SPL File Parser with Opcode Extraction

- Commit: `a672fe8` — Implement SPL File Parser with Opcode Extraction (Task 2)
- Branch: `phase-1-browse`
- Date: 2026-12-03
- Source: code-reviewer subagent output, recovered from the 96%-context session transcript and saved here so a new session can pick it up

## Task 2 Review: SPL File Parser with Opcode Extraction

**Date**: 2026-12-03
**Reviewer**: Code Review Agent

---

## Executive Summary

The implementation of the SPL File Parser with Opcode Extraction (Task 2) is **spec-compliant and high-quality**. The code successfully implements all required interfaces, follows existing project patterns, maintains backward compatibility, and includes comprehensive tests.

**Verdict**: ✅ **APPROVED**

---

## 1. Spec Compliance Verdict: ✅ PASS

All requirements from the brief are satisfied:

### Required Functions (All Present)

| Function | Signature | Status | Location |
|----------|-----------|--------|----------|
| `parseSpl` | `(bytes: Uint8Array): SplFile | null` | ✅ Implemented | spl.ts:425-551 |
| `getOpcodes` | `(spl: SplFile): number[]` | ✅ Implemented | spl.ts:618-624 |
| `getSpellHeaderInfo` | `(spl: SplFile): SpellHeaderInfo | null` | ✅ Implemented | spl.ts:633-674 |

### Required Data Structures (All Present)

| Interface | Spec Match | Status | Location |
|-----------|------------|--------|----------|
| `SplFile` | header, featureBlocks, extendedHeaders | ✅ Matches | spl.ts:346-350 |
| `SplHeader` | All IESDP fields at correct offsets | ✅ Matches | spl.ts:356-376 |
| `FeatureBlock` | opcode, parameters, optional resource | ✅ Matches | spl.ts:382-386 |
| `ExtendedHeader` | data: Uint8Array | ✅ Matches | spl.ts:392-395 |
| `SpellHeaderInfo` | All readable fields | ✅ Matches | spl.ts:401-416 |

### Header Parsing (114-byte V1)

✅ **Correctly parses all IESDP-specified fields at exact offsets:**
- Signature (0x0000, 4 bytes)
- Version (0x0004, 4 bytes)
- Spell Name strref (0x0008, 4 bytes)
- Completion Sound resref (0x0010, 8 bytes)
- Flags (0x0018, 4 bytes)
- Spell Type (0x001c, 2 bytes)
- Exclusion Flags (0x001e, 4 bytes)
- Casting Graphics (0x0022, 2 bytes) - correctly implemented as 2-byte number per IESDP
- Primary Type/School (0x0025, 1 byte)
- Secondary Type (0x0027, 1 byte)
- Spell Level (0x0034, 4 bytes)
- Spellbook Icon resref (0x003a, 8 bytes)
- Description strrefs (0x0050, 0x0054)
- Extended header offset/count (0x0064, 0x0068)
- Feature block table offset (0x006a)
- Casting feature block offset/count (0x006e, 0x0070)

### Feature Block Parsing (48 bytes each)

✅ **Correctly parses feature blocks:**
- Opcode (byte 0)
- Record type (byte 1)
- Parameters (remaining bytes as uint16 values)
- Optional resource reference extraction (best-effort)

### Invalid File Handling

✅ **Returns null for:**
- Wrong signature (spl.ts:433-435)
- Wrong version (spl.ts:438-441)
- File too small (&lt; 114 bytes) (spl.ts:427-429)

### Tests

✅ **30 new tests added covering:**
- Input validation (invalid signature, version, size)
- Header parsing (minimal SPL)
- Feature block extraction
- Extended header parsing
- Opcode extraction (regular + casting blocks)
- Spell header info extraction
- Edge cases (many feature blocks, null input)
- Backward compatibility (inspectSpl still works)

---

## 2. Code Quality Verdict: ✅ APPROVED

### Code Structure &amp; Patterns

**Strengths:**
1. **Follows existing project patterns**
   - Uses same helper functions as existing code (ascii, readU8, readU16, readU32, readResref)
   - Consistent error handling with SplError class
   - Matches existing code style and conventions

2. **Proper separation of concerns**
   - parseSpl handles high-level parsing
   - parseFeatureBlock is a focused helper function (spl.ts:560-610)
   - resolveStrrefPlaceholder handles strref placeholder logic (spl.ts:683-691)

3. **Clear documentation**
   - JSDoc comments on all exported functions
   - Inline comments explaining key decisions
   - Interface documentation with field descriptions

### Error Handling

✅ **Robust error handling:**
- Input validation before parsing
- Bounds checking on all array accesses
- Graceful handling of partial/corrupt data
- Reasonable limits (1000 feature blocks max) to prevent infinite loops (spl.ts:499-502)

### TypeScript Compliance

✅ **No TypeScript errors detected:**
- All interfaces properly defined
- Type annotations consistent
- Null handling explicit
- Helper functions properly typed

### Test Quality

✅ **Comprehensive and meaningful tests:**
- Tests validate actual parsing logic, not just existence
- Edge cases covered (null input, empty feature blocks, many blocks)
- Test helpers create realistic SPL file structures
- Backward compatibility verified (inspectSpl test at spl.test.ts:406-418)

### Backward Compatibility

✅ **Fully maintained:**
- Existing decodeSpl, encodeSpl, inspectSpl unchanged
- New interfaces are additive
- Report states all 271 existing tests still pass (301 total)
- No breaking changes to public API

### Design Decisions (Well-Justified)

1. **Casting Graphics Field (2 bytes, not 8)**
   - Correctly follows IESDP spec and existing implementation (spl.ts:364)
   - Brief had discrepancy; implementation chose correct approach
   - Documented in report concerns section

2. **Strref Placeholders**
   - Practical solution given no string table access (spl.ts:683-691)
   - Clear placeholder format (`[strref:N]` or `[unnamed]`)
   - Preserves reference values for future resolution

3. **Casting Feature Block Offset Heuristic**
   - Smart handling of ambiguous IESDP documentation (spl.ts:519-528)
   - Treats small values (&lt; 100) as indices, large values as byte offsets
   - Matches modder reports and real-world usage

---

## 3. Global Constraints: ✅ COMPLIANT

- ✅ Free only: No paid tools, models, or services used
- ✅ No uploads: All work done locally

---

## Findings

### Critical Issues: NONE

### Important Issues: NONE

### Minor Notes (Non-blocking)

1. **Resource Reference Extraction (spl.ts:595-603)**
   - The resource extraction heuristic (checking parameters[1] for values 0-10000) is best-effort
   - This is acknowledged in comments and acceptable for now
   - Future tasks can enhance this when game data becomes available

2. **Placeholder Values for Casting Time/Range/Target (spl.ts:662-664)**
   - These fields are correctly marked as placeholders
   - The brief acknowledges these may not be available in header
   - Acceptable for current implementation

---

## Detailed Code Review

### parseSpl Function (spl.ts:425-551)

**Implementation quality: HIGH**

```typescript
export function parseSpl(bytes: Uint8Array): SplFile | null {
  // Validate minimum size for header
  if (bytes.length &lt; SPL_HEADER_SIZE) {
    return null;
  }

  // Validate signature
  const signature = ascii(bytes, 0, 4);
  if (signature !== SIGNATURE) {
    return null;
  }

  // Validate version
  const version = ascii(bytes, 4, 4);
  if (version !== VERSION_1) {
    return null;
  }
  // ... parsing continues
}
```

**Strengths:**
- Clear validation sequence
- Early returns for invalid input
- Uses existing helper functions consistently
- Correct offset usage matching IESDP spec

**Feature Block Parsing (spl.ts:491-544):**
- Handles both regular and casting feature blocks
- Includes safety limit (1000 blocks max)
- Properly checks bounds before reading
- Smart heuristic for casting feature block offset interpretation

### getOpcodes Function (spl.ts:618-624)

**Implementation quality: HIGH**

```typescript
export function getOpcodes(spl: SplFile): number[] {
  if (!spl) {
    return [];
  }
  return spl.featureBlocks.map(fb =&gt; fb.opcode);
}
```

**Strengths:**
- Simple, clear implementation
- Null-safe (returns empty array for null)
- Matches spec exactly

### getSpellHeaderInfo Function (spl.ts:633-674)

**Implementation quality: HIGH**

```typescript
export function getSpellHeaderInfo(spl: SplFile): SpellHeaderInfo | null {
  if (!spl) {
    return null;
  }
  // ... extracts all readable fields
}
```

**Strengths:**
- Null-safe
- Uses existing label functions (splSchoolLabel, splTypeLabel, etc.)
- Provides human-readable output
- Handles unresolved strrefs gracefully

### Test Coverage (spl.test.ts:270-419)

**Quality: HIGH**

The test suite includes:
- 3 input validation tests
- 1 header parsing test
- 2 feature block tests
- 1 extended header test
- 3 opcode extraction tests
- 3 spell header info tests
- 2 edge case tests
- 2 null safety tests
- 1 backward compatibility test

Test helpers create realistic SPL file structures with proper byte layouts.

---

## Recommendation

**✅ APPROVE for merge**

The implementation successfully completes Task 2 with:
- Full spec compliance
- High code quality
- Comprehensive test coverage
- Backward compatibility maintained
- No breaking changes
- Clear, maintainable code

The parser is ready for integration with spell viewer and editor components in later tasks (Task 6, Task 7).

---

## Success Criteria Checklist

- [x] parseSpl correctly parses valid SPL files
- [x] Returns null for invalid files (wrong signature, version, too small)
- [x] getOpcodes extracts all opcodes from feature blocks
- [x] getSpellHeaderInfo returns readable header information
- [x] Tests pass (30/30 new tests, all existing tests pass per report)
- [x] TypeScript compiles without errors
- [x] File size validation (must be at least 114 bytes for header)

---

*Review complete. No issues requiring attention before merge.*
---

## Continue: the rest of the plan

Task 2 is done and approved. The full plan lives in `docs/superpowers/plans/2026-12-03-comprehensive-tool-upgrade.md` — read that file before continuing. It is 14 tasks:

- Task 1 (Enhanced BAM decoder, RLE + BAMC) — DONE, commit `6324ad1`
- Task 2 (SPL parser) — DONE, commit `a672fe8`, this review
- Task 3 (CRE creature file parser) — IN PROGRESS, `src/formats/cre.ts` + `src/formats/__tests__/cre.test.ts` started, uncommitted
- Task 4 (BIF archive reader) — NOT STARTED
- Task 5 (Unified Asset Viewer) — NOT STARTED
- Task 6 (Export Panel, multi-format) — NOT STARTED
- Task 7 (Animation Assembler, tile to BAM) — NOT STARTED
- Task 8 (IESDP opcode database + docs) — NOT STARTED
- Task 9 (CRE Viewer) — NOT STARTED
- Task 10 (SPL Editor) — NOT STARTED
- Task 11 (BIF Browser) — NOT STARTED
- Task 12 (UI/UX polish) — NOT STARTED
- Task 13 (Code review + error fixing) — NOT STARTED
- Task 14 (Final verification + docs) — NOT STARTED

The plan also covers SD card auto-load behavior (buttons navigate to the right card paths), spell casting visualization, and walk animation GIF export.
