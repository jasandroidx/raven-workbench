
---

## SD Card Organization (RAVENBENCH)

**Mount point:** `/run/media/sirboydimus/RAVENBENCH/bg2/`

**Structure:**
```
bg2/
├── baldur-pack/           # CSV manifests and icons
│   ├── creatures.csv      # 547 KB - creature data
│   ├── items.csv          # 124 KB - item data
│   ├── spells.csv         # 141 KB - spell data
│   ├── manifest-cd2.csv   # 23 KB - CD2 manifest
│   └── icons/
│       ├── creatures/     # 646 MB - 20,990 creature PNG frames
│       ├── items/
│       └── spells/
├── game/
│   └── override/          # 1066 files - game overrides
│       ├── *.BAM          # BAM animation files
│       ├── *.SPL          # Spell files (MARW*.spl, SPIN*.spl, etc.)
│       ├── *.CRE          # Creature files
│       └── *.ITM          # Item files
├── sounds/                # 298 WAV files (75 KB - 340 KB each)
│   ├── AM*.wav            # Ambient sounds
│   ├── Am*.wav            # Effect sounds
│   └── *.wav              # Various sounds
└── extracted/             # 0-byte BAM placeholders (not real BAMs)
    └── MDR*.BAM
```

**Key findings:**
- Real BAM files are in `game/override/` (1066 files)
- Creature sprites are PNGs in `baldur-pack/icons/creatures/` (20,990 files, 646 MB)
- Spell files (.SPL) are in `game/override/` (MARW*.spl, SPIN*.spl, etc.)
- Sound files (.WAV) are in `sounds/` (298 files)
- CSV manifests are in `baldur-pack/` (creatures.csv, items.csv, spells.csv)
- No CDCreAni.bif found on this SD card (was on ISO in ~/Downloads/BG2_CD1.iso)
- `extracted/` directory contains 0-byte BAM placeholders (not real BAMs)

**Loading behavior requirement:** Buttons that load data should automatically navigate to the correct SD card location:
- "Load Creatures" → `baldur-pack/creatures.csv` + `baldur-pack/icons/creatures/`
- "Load Items" → `baldur-pack/items.csv` + `baldur-pack/icons/items/`
- "Load Spells" → `baldur-pack/spells.csv` + `game/override/*.spl`
- "Load Animations" → `game/override/*.BAM`
- "Load Sounds" → `sounds/*.wav`
- "Load All" → all of the above

## New Feature Requests

### Spell Casting Visualization
- Show spells being cast with visual effects
- Display casting animation (BAM) alongside spell info
- Show target visualization (cone, circle, etc.)
- Play casting sound when available
- Animate the cast sequence

### Walk Animation GIF Export
- "Walk" button for sprites that plays walk animation
- Export walk animation as GIF
- Support for all 9 facings or selected facing
- Configurable frame rate, loop count
- Skip if too difficult — don't break the tool

---

## File Structure

### New Files to Create

- `src/formats/bam-enhanced.ts` — Enhanced BAM decoder with RLE, palettes, frame lookup tables, BAMC support
- `src/formats/spl.ts` — SPL file parser (114-byte header, feature blocks, opcodes)
- `src/formats/cre.ts` — CRE creature file binary parser
- `src/formats/bif.ts` — BIF archive reader and extractor
- `src/features/forge/SplEditor.tsx` — SPL viewer and editor component
- `src/features/forge/CreViewer.tsx` — CRE creature file viewer component
- `src/features/forge/BifBrowser.tsx` — BIF archive browser and extractor
- `src/features/forge/ExportPanel.tsx` — Unified export panel for all asset types
- `src/features/forge/AnimationAssembler.tsx` — Tile-to-BAM assembly tool
- `src/features/forge/OpcodesDatabase.ts` — IESDP opcode reference data
- `src/components/IESDPDocs.tsx` — IESDP documentation link component
- `src/lib/export-utils.ts` — Export utility functions (PNG, SPL, CRE, BIF)
- `src/mcp/server.ts` — Workbench MCP server, stdio (Task 15)
- `src/mcp/tools.ts` — MCP tool definitions over the workbench data layer (Task 15)
- `src/lib/export-packet.ts` — Export-to-LLM packet builder (Task 15)
- `src/styles/tool-theme.ts` — Polished theme for tool components

### Modified Files

- `src/formats/bam.ts` — Add RLE decompression, palette handling, frame lookup table support
- `src/features/forge/ForgeScreen.tsx` — Add new tabs for SPL editor, CRE viewer, BIF browser, export panel
- `src/features/forge/card.ts` — Add BAMC (zlib-compressed BAM) support
- `src/features/play/CreaturesTab.tsx` — Enhance with animation type info, sequence names, orientation labels
- `src/features/play/SpellTab.tsx` — Add full SPL header display, opcode list with IESDP links
- `src/features/browse/ResultTable.tsx` — Add IESDP documentation links in tooltips
- `src/App.tsx` or `src/features/shell/Shell.tsx` — Add unified navigation, improve layout
- `src/components/AssetViewer.tsx` — Create unified asset viewer component (replaces scattered viewers)
- `package.json` — Add zlib/decode dependencies if needed for BAMC support

---

## Task 1: Enhanced BAM Decoder with RLE and BAMC Support

**Files:**
- Create: `src/formats/bam-enhanced.ts`
- Modify: `src/formats/bam.ts:1-200`
- Test: `tests/formats/bam-enhanced.test.ts`

**Interfaces:**
- Consumes: Existing BAM decoder infrastructure from `src/formats/bam.ts`
- Produces: 
  - `decodeBamEnhanced(bytes: Uint8Array): BamEnhanced` — full BAM parser
  - `decompressRLE(data: Uint8Array, width: number, height: number): ImageData` — RLE decompression
  - `parseBamc(bytes: Uint8Array): Uint8Array` — BAMC zlib decompression
  - `extractPalette(bam: BamEnhanced): Uint8Array` — extract 256-color palette
  - `getFrameLookupTable(bam: BamEnhanced): number[]` — frame index mapping

- [ ] **Step 1: Write failing test for RLE decompression**

```typescript
// tests/formats/bam-enhanced.test.ts
import { decompressRLE } from '../../src/formats/bam-enhanced';

test('RLE decompression produces correct ImageData', () => {
  // Test data from a known BAM file with RLE compression
  const compressedData = Uint8Array.from([/* RLE-compressed frame data */]);
  const result = decompressRLE(compressedData, 256, 256);
  expect(result.width).toBe(256);
  expect(result.height).toBe(256);
  expect(result.data.length).toBe(256 * 256 * 4);
  // Verify transparency handling: RGB(0,255,0) becomes transparent
  expect(result.data[3]).toBe(0); // alpha = 0 for transparent pixels
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- tests/formats/bam-enhanced.test.ts`
Expected: FAIL with "decompressRLE not defined"

- [ ] **Step 3: Implement `decompressRLE` in `src/formats/bam-enhanced.ts`**

RLE format: counts followed by pixel values, terminated by zero count. Handle both compressed and uncompressed frames based on bit 31 of frame data offset.

```typescript
export function decompressRLE(data: Uint8Array, width: number, height: number): ImageData {
  const imageData = new ImageData(width, height);
  const pixels = new Uint32Array(imageData.data.buffer);
  
  let pixelIndex = 0;
  let dataIndex = 0;
  
  while (pixelIndex < width * height && dataIndex < data.length) {
    const count = data[dataIndex++];
    if (count === 0) break;
    
    const pixel = data[dataIndex++]; // palette index
    const r = palette[pixel * 3];
    const g = palette[pixel * 3 + 1];
    const b = palette[pixel * 3 + 2];
    
    // Transparency: RGB(0,255,0) is transparent
    const alpha = (r === 0 && g === 255 && b === 0) ? 0 : 255;
    
    for (let i = 0; i < count && pixelIndex < width * height; i++) {
      pixels[pixelIndex++] = (alpha << 24) | (b << 16) | (g << 8) | r;
    }
  }
  
  return imageData;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test -- tests/formats/bam-enhanced.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/formats/bam-enhanced.ts tests/formats/bam-enhanced.test.ts
git commit -m "feat: add BAM RLE decompression support"
```

- [ ] **Step 6: Write failing test for BAMC decompression**

```typescript
test('BAMC zlib decompression produces valid BAM data', () => {
  const compressedBamc = Uint8Array.from([/* compressed BAMC data */]);
  const result = parseBamc(compressedBamc);
  expect(result.length).toBeGreaterThan(0);
  // Verify it starts with BAM signature
  expect(result.slice(0, 4)).toEqual(new Uint8Array([0x42, 0x41, 0x4D, 0x20])); // 'BAM '
});
```

- [ ] **Step 7: Implement `parseBamc`**

Use zlib decompression library or Tauri backend for decompression.

- [ ] **Step 8: Implement full `decodeBamEnhanced`**

Parse complete BAM V1 structure: header, frame entries, cycle entries, palette, frame lookup table, frame data with RLE support.

- [ ] **Step 9: Run all tests**

Run: `npm run test`
Expected: All tests pass

- [ ] **Step 10: Commit**

```bash
git add src/formats/bam-enhanced.ts src/formats/bam.ts
git commit -m "feat: complete enhanced BAM decoder with RLE, palettes, and BAMC support"
```

---

## Task 2: SPL File Parser with Opcode Extraction

**Files:**
- Create: `src/formats/spl.ts`
- Test: `tests/formats/spl.test.ts`

**Interfaces:**
- Consumes: Raw SPL file bytes from card or imported files
- Produces:
  - `parseSpl(bytes: Uint8Array): SplFile | null` — parse SPL V1 header and feature blocks
  - `getOpcodes(spl: SplFile): number[]` — extract opcode list from feature blocks
  - `getSpellHeaderInfo(spl: SplFile): SpellHeader` — extract readable header fields

```typescript
interface SplFile {
  header: SplHeader;
  featureBlocks: FeatureBlock[];
  extendedHeaders: ExtendedHeader[];
}

interface SplHeader {
  signature: string;
  version: string;
  spellNameUnid: number;
  completionSound: string;
  flags: number;
  spellType: number;
  exclusionFlags: number;
  castingGraphics: string;
  primaryType: number; // School
  secondaryType: number;
  spellLevel: number;
  spellbookIcon: string;
  descriptionUnid: number;
  extendedHeaderOffset: number;
  featureBlockTableOffset: number;
  castingFeatureBlockOffset: number;
  castingFeatureBlockCount: number;
}

interface FeatureBlock {
  opcode: number;
  parameters: number[];
  resource?: string;
}
```

- [ ] **Step 1: Write failing test for SPL header parsing**

```typescript
import { parseSpl } from '../../src/formats/spl';

test('SPL header parses correctly', () => {
  const splBytes = createTestSplFile(); // Create minimal valid SPL
  const spl = parseSpl(splBytes);
  expect(spl).not.toBeNull();
  expect(spl!.header.signature).toBe('SPL ');
  expect(spl!.header.version).toBe('V1 ');
  expect(spl!.header.spellLevel).toBe(1);
  expect(spl!.header.primaryType).toBe(1); // Evocation
});
```

- [ ] **Step 2: Implement `parseSpl`**

Parse the 114-byte V1 header according to IESDP specification, then parse feature block table.

- [ ] **Step 3: Write failing test for opcode extraction**

```typescript
test('feature blocks extract opcodes correctly', () => {
  const spl = parseSpl(splBytes);
  const opcodes = getOpcodes(spl!);
  expect(opcodes).toContain(67); // Summon creature opcode
  expect(opcodes).toContain(127); // Summon from 2DA opcode
});
```

- [ ] **Step 4: Implement `getOpcodes` and `getSpellHeaderInfo`**

Extract opcodes from feature blocks, provide readable header information.

- [ ] **Step 5: Commit**

```bash
git add src/formats/spl.ts tests/formats/spl.test.ts
git commit -m "feat: add SPL file parser with opcode extraction"
```

---

## Task 3: CRE Creature File Binary Parser

**Files:**
- Create: `src/formats/cre.ts`
- Test: `tests/formats/cre.test.ts`

**Interfaces:**
- Consumes: Raw CRE file bytes
- Produces:
  - `parseCre(bytes: Uint8Array): CreFile | null` — parse CRE V1.0 structure
  - `getCreatureStats(cre: CreFile): CreatureStats` — extract readable stats
  - `getAnimationInfo(cre: CreFile): AnimationInfo` — extract animation ID and info

```typescript
interface CreFile {
  header: CreHeader;
  knownSpells: number[];
  memorizedSpells: MemorizedSpell[];
  effects: Effect[];
  items: CreItem[];
  itemSlots: ItemSlot[];
}

interface CreHeader {
  signature: string;
  version: string;
  longName: number; // strref
  shortName: number; // strref
  flags: number;
  xp: number;
  powerLevel: number;
  gold: number;
  statusFlags: number;
  currentHp: number;
  maxHp: number;
  animationId: number;
  metalColor: number;
  minorColor: number;
  majorColor: number;
  skinColor: number;
  leatherColor: number;
  armorColor: number;
  // ... ThAC0, saves, stats, etc.
}
```

- [ ] **Step 1: Write failing test for CRE header parsing**

```typescript
import { parseCre } from '../../src/formats/cre';

test('CRE header parses correctly', () => {
  const creBytes = createTestCreFile();
  const cre = parseCre(creBytes);
  expect(cre).not.toBeNull();
  expect(cre!.header.signature).toBe('CRE ');
  expect(cre!.header.version).toBe('V1.0');
  expect(cre!.header.animationId).toBe(0x1200); // Dragon animation type
  expect(cre!.header.maxHp).toBe(50);
});
```

- [ ] **Step 2: Implement `parseCre`**

Parse CRE V1.0 structure according to IESDP: header (0x0000-0x0031+), known spells section, spell memorization, effects, items section, item slots.

- [ ] **Step 3: Implement helper functions**

`getCreatureStats`, `getAnimationInfo` for readable output.

- [ ] **Step 4: Commit**

```bash
git add src/formats/cre.ts tests/formats/cre.test.ts
git commit -m "feat: add CRE creature file binary parser"
```

---

## Task 4: BIF Archive Reader and Extractor

**Files:**
- Create: `src/formats/bif.ts`
- Test: `tests/formats/bif.test.ts`

**Interfaces:**
- Consumes: Raw BIF file bytes
- Produces:
  - `parseBif(bytes: Uint8Array): BifFile | null` — parse BIF archive structure
  - `extractResource(bif: BifFile, resourceType: number, index: number): Uint8Array | null` — extract specific resource
  - `listResourcesByType(bif: BifFile, type: number): ResourceInfo[]` — list resources of a type

```typescript
interface BifFile {
  signature: string; // 'BIFC'
  resourceCount: number;
  resources: ResourceInfo[];
  data: Uint8Array;
}

interface ResourceInfo {
  type: number; // 0x03e8 = BAM, 0x03ee = SPL, etc.
  offset: number;
  size: number;
  name?: string;
}
```

- [ ] **Step 1: Write failing test for BIF parsing**

```typescript
import { parseBif } from '../../src/formats/bif';

test('BIF parses CDCreAni.bif correctly', () => {
  const bifBytes = readFileSync('path/to/CDCreAni.bif');
  const bif = parseBif(bifBytes);
  expect(bif).not.toBeNull();
  expect(bif!.signature).toBe('BIFC');
  expect(bif!.resourceCount).toBe(20);
  // Verify all resources are BAMC type
  expect(bif!.resources.every(r => r.type === 0x03e8)).toBe(true);
});
```

- [ ] **Step 2: Implement `parseBif`**

Parse BIF V1 structure: BIFC header, resource count, offset table, resource data.

- [ ] **Step 3: Implement extraction functions**

`extractResource`, `listResourcesByType` for browsing and extracting.

- [ ] **Step 4: Commit**

```bash
git add src/formats/bif.ts tests/formats/bif.test.ts
git commit -m "feat: add BIF archive reader and extractor"
```

---

## Task 5: Unified Asset Viewer Component

**Files:**
- Create: `src/components/AssetViewer.tsx`
- Modify: `src/features/forge/ForgeScreen.tsx:1-100`

**Interfaces:**
- Consumes: Asset data (BAM frames, SPL info, CRE stats, etc.)
- Produces: Unified viewer with tabs for different asset types, consistent UI

- [ ] **Step 1: Create AssetViewer component**

Unified viewer with:
- Asset type selector (Creature, Spell, Item, Animation)
- Tabbed interface: Preview, Details, Frames, Opcodes (for spells), Stats (for creatures)
- Consistent styling with polished theme
- IESDP documentation links in tooltips

- [ ] **Step 2: Integrate with ForgeScreen**

Replace scattered viewers with unified AssetViewer.

- [ ] **Step 3: Commit**

```bash
git add src/components/AssetViewer.tsx src/features/forge/ForgeScreen.tsx
git commit -m "feat: add unified asset viewer component"
```

---

## Task 6: Export Panel with Multi-Format Support

**Files:**
- Create: `src/features/forge/ExportPanel.tsx`
- Create: `src/lib/export-utils.ts`
- Test: `tests/lib/export-utils.test.ts`

**Interfaces:**
- Consumes: Asset data from viewers
- Produces: Downloadable files in various formats

- [ ] **Step 1: Write test for PNG export**

```typescript
import { exportPng, exportFrameSequence } from '../../src/lib/export-utils';

test('PNG export produces valid image', () => {
  const canvas = createTestCanvas();
  const blob = exportPng(canvas, 'test-frame.png');
  expect(blob.type).toBe('image/png');
  expect(blob.size).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Implement export utilities**

`exportPng`, `exportFrameSequence`, `exportSpl`, `exportCre`, `createBifArchive`

- [ ] **Step 3: Create ExportPanel component**

UI with:
- Asset selection
- Format selector (PNG, SPL, CRE, BIF)
- Options (resolution, palette preservation, etc.)
- Export button with progress
- Download trigger

- [ ] **Step 4: Commit**

```bash
git add src/features/forge/ExportPanel.tsx src/lib/export-utils.ts tests/lib/export-utils.test.ts
git commit -m "feat: add export panel with multi-format support"
```

---

## Task 7: Animation Assembler (Tile to BAM)

**Files:**
- Create: `src/features/forge/AnimationAssembler.tsx`
- Modify: `src/features/play/media.ts:180-243`

**Interfaces:**
- Consumes: 9 tile images (from drag/drop or selection)
- Produces: Composite sprite, optional BAM export

- [ ] **Step 1: Create AnimationAssembler component**

UI for:
- 9 tile slots (3×3 grid)
- Drag-and-drop or file picker for tiles
- Live preview of composite
- Zoom/rotate controls
- Export as PNG or BAM

- [ ] **Step 2: Enhance tile merging in media.ts**

Add option to export merged frame as standalone image.

- [ ] **Step 3: Commit**

```bash
git add src/features/forge/AnimationAssembler.tsx src/features/play/media.ts
git commit -m "feat: add animation tile assembler"
```

---

## Task 8: IESDP Opcode Database and Documentation Integration

**Files:**
- Create: `src/features/forge/OpcodesDatabase.ts`
- Create: `src/components/IESDPDocs.tsx`
- Test: `tests/features/forge/opcodes.test.ts`

**Interfaces:**
- Consumes: Opcode numbers from SPL parser
- Produces: Opcode descriptions, IESDP links, search functionality

- [ ] **Step 1: Create opcode database**

Extract opcode list from IESDP documentation (manual entry or scrape):
```typescript
export const opcodes = [
  { id: 67, name: 'Summon Creature', description: 'Summons a creature from a CRE file', link: 'https://gibberlings3.github.io/iesdp/opcodes/bgee.htm#67' },
  { id: 127, name: 'Summon from 2DA', description: 'Summons creatures listed in a 2DA file', link: '...' },
  // ... 300+ opcodes
];
```

- [ ] **Step 2: Create IESDPDocs component**

Tooltip/modal showing opcode documentation with IESDP links.

- [ ] **Step 3: Integrate with SpellTab**

Show opcode descriptions when viewing spell effects.

- [ ] **Step 4: Commit**

```bash
git add src/features/forge/OpcodesDatabase.ts src/components/IESDPDocs.tsx src/features/forge/SpellTab.tsx
git commit -m "feat: add IESDP opcode database and documentation integration"
```

---

## Task 9: CRE Viewer Component

**Files:**
- Create: `src/features/forge/CreViewer.tsx`
- Modify: `src/features/forge/ForgeScreen.tsx:200-300`

**Interfaces:**
- Consumes: CRE file bytes or parsed CRE data
- Produces: Creature viewer with stats, sprites, equipment, spells

- [ ] **Step 1: Create CreViewer component**

Display:
- Creature name, stats (HP, THAC0, saves, etc.)
- Color indices with visual preview
- Animation ID with IESDP reference
- Known spells list
- Equipment/items
- Import CRE file button

- [ ] **Step 2: Integrate with ForgeScreen**

Add CRE viewer tab.

- [ ] **Step 3: Commit**

```bash
git add src/features/forge/CreViewer.tsx src/features/forge/ForgeScreen.tsx
git commit -m "feat: add CRE creature file viewer"
```

---

## Task 10: SPL Editor Component

**Files:**
- Create: `src/features/forge/SplEditor.tsx`
- Modify: `src/features/forge/ForgeScreen.tsx:150-200`

**Interfaces:**
- Consumes: SPL file bytes or parsed SPL data
- Produces: SPL viewer/editor with opcode editing, save functionality

- [ ] **Step 1: Create SplEditor component**

Display and edit:
- Full SPL header fields (name, level, school, casting time, range, etc.)
- Feature block list with opcode selector
- Add/remove feature blocks
- Parameter editing for each opcode
- Save modified SPL file

- [ ] **Step 2: Integrate with ForgeScreen**

Add SPL editor tab.

- [ ] **Step 3: Commit**

```bash
git add src/features/forge/SplEditor.tsx src/features/forge/ForgeScreen.tsx
git commit -m "feat: add SPL spell editor"
```

---

## Task 11: BIF Browser Component

**Files:**
- Create: `src/features/forge/BifBrowser.tsx`
- Modify: `src/features/forge/ForgeScreen.tsx:250-350`

**Interfaces:**
- Consumes: BIF file bytes or file picker
- Produces: BIF archive browser with resource listing, extraction

- [ ] **Step 1: Create BifBrowser component**

Display:
- BIF file info (signature, resource count)
- Resource tree by type (BAMs, SPLs, CREs, etc.)
- Resource details on selection
- Extract single resource or all resources
- Preview extracted resources (BAM viewer, SPL info, etc.)

- [ ] **Step 2: Integrate with ForgeScreen**

Add BIF browser tab.

- [ ] **Step 3: Commit**

```bash
git add src/features/forge/BifBrowser.tsx src/features/forge/ForgeScreen.tsx
git commit -m "feat: add BIF archive browser"
```

---

## Task 12: UI/UX Polish and Streamlined Workflow

**Files:**
- Modify: Multiple files across src/features, src/components, src/styles

**Interfaces:**
- Consumes: All existing and new components
- Produces: Polished, cohesive user experience

- [ ] **Step 1: Create consistent theme**

`src/styles/tool-theme.ts` with:
- Unified color palette (brass, bone, ink, cabinet colors)
- Consistent spacing and typography
- Smooth transitions and hover states
- Responsive layout adjustments

- [ ] **Step 2: Improve navigation**

- Unified sidebar or tabs for all major functions
- Quick access to recent assets
- Breadcrumb or path display

- [ ] **Step 3: Enhance visual design**

- Better card layouts for asset info
- Improved animation preview with controls
- Polished waveform display for audio
- Consistent icon usage

- [ ] **Step 4: Streamline workflows**

- Fewer clicks to common operations
- Context menus for quick actions
- Keyboard shortcuts for power users
- Progress indicators for long operations

- [ ] **Step 5: Commit**

```bash
git add src/styles/tool-theme.ts src/features/*/*.tsx src/components/*.tsx
git commit -m "feat: polish UI/UX and streamline workflow"
```

---

## Task 13: Code Review and Error Fixing

**Files:**
- Modify: Any files with issues found

**Interfaces:**
- Consumes: Entire codebase
- Produces: Fixed errors, improved code quality

- [ ] **Step 1: Run full test suite**

Run: `npm run test`
Expected: Identify failing tests

- [ ] **Step 2: Run TypeScript typecheck**

Run: `npm run typecheck`
Expected: Identify type errors

- [ ] **Step 3: Run build**

Run: `npm run build`
Expected: Identify build errors

- [ ] **Step 4: Review error handling**

Check all file operations, network requests, user inputs for proper error handling.

- [ ] **Step 5: Check for security issues**

- No sensitive data exposure
- No command injection
- Proper input validation
- Safe file handling

- [ ] **Step 6: Fix all identified issues**

- [ ] **Step 7: Run tests again**

Run: `npm run test`
Expected: All tests pass

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "fix: address all code review findings and errors"
```

---

## Task 14: Final Verification and Documentation

**Files:**
- Modify: README.md, docs/ if needed

**Interfaces:**
- Consumes: Complete codebase
- Produces: Verified working tool, updated documentation

- [ ] **Step 1: Run dev server and test all features**

Run: `npm run dev`
- Test BAM viewer with RLE and BAMC support
- Test SPL parser with opcode display
- Test CRE viewer with stats display
- Test BIF browser with extraction
- Test export functionality
- Test animation assembler
- Test UI polish

- [ ] **Step 2: Take screenshots**

Capture screenshots of all major features for documentation.

- [ ] **Step 3: Update documentation**

- Update README.md with new features
- Add usage guide for new tools
- Document IESDP references

- [ ] **Step 4: Final typecheck and build**

Run: `npm run typecheck && npm run build`
Expected: No errors

- [ ] **Step 5: Final test run**

Run: `npm run test`
Expected: All tests pass

- [ ] **Step 6: Commit documentation**

```bash
git add README.md docs/*.md
git commit -m "docs: update documentation for comprehensive tool upgrade"
```

---

## Task 15: Workbench MCP Server + Export-to-LLM Endpoint

**Depends on:** Task 5 (Unified Asset Viewer), Task 6 (Export Panel). Do after Tasks 5–6.

**Goal:** Any agent/LLM can look at the workbench, pull reference assets from it, and receive the full asset as the starting point for making new original art for Jason's game — no clipboard, no starting from scratch.

**Files:**
- Create: `src/mcp/server.ts` — stdio MCP server (JSON-RPC 2024-11-05), spawned on demand by the agent
- Create: `src/mcp/tools.ts` — tool definitions wrapping the same data layer the UI uses
- Create: `src/lib/export-packet.ts` — export packet builder (asset + PNG frames + metadata + transform instruction)
- Modify: `src/features/forge/ExportPanel.tsx` — add "Export to LLM" button
- Modify: `scripts/serve-dist.mjs` — add `POST /api/export` and `GET /api/export/:id` on the existing workbench server (127.0.0.1:4173), no new server process
- Test: `src/mcp/__tests__/server.test.ts`, `src/lib/__tests__/export-packet.test.ts`

**Interfaces:**
- Consumes: Asset data from viewers (BAM frames, SPL info, CRE stats, item icons, sounds)
- Produces: MCP tools for any agent; export packets served over local HTTP

MCP tools:
- `wb_search_assets` — search creatures, items, spells, animations by name/type
- `wb_get_creature` / `wb_get_item` / `wb_get_spell` — full metadata JSON for one asset
- `wb_get_sprite` — PNG frame(s) for a creature/animation, by facing and frame range
- `wb_get_sound` — WAV file path for a sound
- `wb_export_packet` — build an export packet for an asset, return its id and endpoint URL

Export packet (JSON):
- `assetType`, `assetId`, `source`: "BG2 reference data, RAVENBENCH SD card"
- `frames`: the actual sprite PNGs (base64 or file refs) — the real asset, not a description
- `metadata`: stats, opcodes, sounds, palette
- `transformInstruction`: "Use this as the starting point. Reimagine and redraw it as original art for an original game — change silhouette, palette, and details. Do not copy it verbatim."
- `provenance`: reference only; transformed output must not go back into the BG2 pack

Flow (fancy handoff, no clipboard):
1. Browse → select asset in the viewer → "Export to LLM" in the Export Panel
2. Workbench builds the packet, stores it locally, shows its id and endpoint URL (`http://127.0.0.1:4173/api/export/<id>`)
3. The agent fetches the packet from the endpoint, then transforms it with the ArtCraft bridge and/or Pixelbolt into a new original sprite
4. New art is saved to the game project folder — never back into `baldur-pack/` or `game/override/`

**Rules:**
- No new paid services; the only new dependency is the official MCP TypeScript SDK (MIT, free)
- No new always-on process: the MCP server is stdio, spawned on demand; the export endpoint rides on the existing workbench server
- Must run on BoydsComp (3.1 GB RAM) — keep the server light, no extra daemon

- [ ] **Step 1: Write tests for the export packet**

```typescript
import { buildExportPacket } from '../../src/lib/export-packet';

test('export packet contains the real asset', () => {
  const packet = buildExportPacket({ assetType: 'creature', assetId: 'MDR2', frames: [testPng] });
  expect(packet.frames.length).toBeGreaterThan(0);
  expect(packet.metadata).toBeDefined();
  expect(packet.transformInstruction).toMatch(/original/);
  expect(JSON.parse(JSON.stringify(packet))).toBeDefined();
});
```

- [ ] **Step 2: Implement export packet builder**

`buildExportPacket` in `src/lib/export-packet.ts` — asset + PNG frames + metadata + transform instruction + provenance.

- [ ] **Step 3: Add export endpoints to serve-dist.mjs**

`POST /api/export` (build + store a packet, return id and URL), `GET /api/export/:id` (serve the stored packet). Local only, on the existing server.

- [ ] **Step 4: Add "Export to LLM" button to ExportPanel**

Button builds the packet via the endpoint and shows the packet id and endpoint URL. No clipboard involved.

- [ ] **Step 5: Implement MCP server**

`src/mcp/server.ts` + `src/mcp/tools.ts` — stdio server over the same data layer the UI uses. Tools: `wb_search_assets`, `wb_get_creature`, `wb_get_item`, `wb_get_spell`, `wb_get_sprite`, `wb_get_sound`, `wb_export_packet`.

- [ ] **Step 6: Round-trip test**

Export from the UI, fetch the packet over HTTP from the endpoint, confirm the PNGs decode and the metadata is complete.

- [ ] **Step 7: Commit**

```bash
git add src/mcp/ src/lib/export-packet.ts src/features/forge/ExportPanel.tsx scripts/serve-dist.mjs
git commit -m "feat: add workbench MCP server and export-to-LLM endpoint"
```

---

## Execution Handoff

**Plan complete and saved to `docs/superpowers/plans/2026-12-03-comprehensive-tool-upgrade.md`. Please review the plan. Does it capture what you want?**

This plan covers 15 tasks that build on each other, starting with the foundational format parsers (Tasks 1-4), then the UI components (Tasks 5-11), then polish and verification (Tasks 12-14), plus the MCP server and Export-to-LLM endpoint (Task 15, builds on Tasks 5-6). The tasks are sequenced so each produces testable, working software that the next task builds upon.

**Recommended approach:** Subagent-driven development, because the tasks have tight interface dependencies (the parsers feed the viewers which feed the editors which feed the export tools), and a shipped mistake in the format parsing would corrupt every downstream feature. Each task can be verified independently with its tests before moving to the next.

Does the plan capture what you want, and which approach should we use?
