# Research Dossier — Sourced Findings

Compiled 2026-11-30 for Raven Workbench. This file is the citation-backed companion to
[`ARCHITECTURE.md`](./ARCHITECTURE.md): the architecture doc is a synthesis, this one records
**what was actually read or measured**, with a link for every claim.

## How to read the evidence markers

| Marker | Meaning |
|---|---|
| **[R]** | I read the page/README/docs myself (fetched with the read tool). |
| **[P]** | I ran a probe locally in this repo and am quoting its output. |
| **[S]** | The claim comes from a search-result excerpt, not a page I opened. Treat as a lead. |
| **[N]** | Not verified. My inference, a design recommendation, or an open question. |

Rule used throughout: no claim is marked [R] unless the wording in this file is supported by the
page text I read. Where a source is a fan compilation or a manual PDF seen only as an excerpt, it
is marked [S].

---

## 1. Bottom line (decisions this research supports)

| Decision | Evidence | Detail |
|---|---|---|
| **Pick the query engine on FTS features, not vibes.** `sql.js` 1.17.0 here has FTS3/FTS4, no FTS5, no `bm25()`; `@sqlite.org/sqlite-wasm` has FTS5 + trigram + `bm25()` but no FTS4. | probes in this repo [P] | §3.1–3.4 |
| **Keep the catalog read-only in memory unless you add persistence.** sql.js states the database is stored in memory and changes are not persisted; import/export a typed array instead. | sql.js README [R] | §3.3 |
| **Simulate in fixed ticks with a seeded RNG in state, forked per subsystem, plus a command log.** | Gaffer, OpenHeroes, DriftEngine, deterministic-combat-sim [R] | §6 |
| **Never present "same seed, different inputs" as evidence of a change's effect.** SimulationCraft warns that action order shifts and consumes rolls differently. | SimulationCraft docs [R] | §6.1 |
| **Calculators return an explanation tree; integer math in the hot path, decimal only for display.** | Path of Building's breakdown tab [R] | §5 |
| **Use IESDP as the spec; parse/extract offline; ship SQLite to the browser.** No maintained JS/TS IE *binary* parser surfaced; BGforge-MLS is TypeScript but handles text formats and editor lookups. | IESDP, Near Infinity, GemRB, iesh, Infinitier, BGforge-MLS [R/S] | §2 |
| **Keep the UI on TanStack faceting + virtualisation; add Comlink only if the worker protocol outgrows a small typed switchboard.** | TanStack v8 API, Comlink README [R] | §3.5, §4.1 |

Scope note on part (1): §8 covers skills, MCP servers and integrations I could actually inspect in
this workspace. A market survey of third-party services (error tracking, asset CDNs, CI) was **not**
done, so I make no recommendation there. [N]

Executable artifacts: the FTS5 schema is in §3.4, the pack-versioning rules in §3.6, and the tick
skeleton in §6.3.

---

## 2. Data layer: formats, specs, and extraction tools

### 2.1 IESDP — the primary format documentation

- **Index of formats and versions**: <https://gibberlings3.github.io/iesdp/file_formats/index.htm>
  — lists 2DA, ACM, ARE, BAM v1/v2, BCS, BIF, BMP, CHR, CHU, CRE v1/v1.2/v2.2/v9, DLG, EFF, ITM,
  MOS, PLT, SPL, TLK, TIS, WED, WFX, and others. [R]
- **General notes / resource types**: <https://iesdp.bgforge.net/file_formats/general.htm> (mirror).
  Maps extensions to signatures and resource type numbers, e.g. `.bam` → `BAM ` / `BAMC`,
  `.itm` → `ITM `, `.spl` → `SPL `, `.cre` → `CRE `, `.wav` → `WAVC` or RIFF, `.tis`, `.mos`. [S]
  The search excerpt also notes that a `.2da` signature "may not occur at the start of the file"
  and that a file may be XOR-encrypted. [S] — verify before trusting a naive 2DA reader.
- **Legal/usage note**: IESDP is documentation of the original engine's formats. Reading it is not
  the same as licensing game content; the repo already keeps reference data out of git. [N]

### 2.2 CRE — creatures (BG2 vs IWD2)

Read: <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v2.2.htm> (IWD2). [R]

Confirmed structure: header, known-spells section, spell-memorization info, effects, items table,
item slots. Fields relevant to a browser and a stat block:

| Offset | Field | Note |
|---|---|---|
| 0x0008 / 0x000c | long name / short name (strref) | resolve through TLK |
| 0x0010 | creature flags (bitfield) | includes class-origin bits, "no corpse", "invulnerable", etc. |
| 0x0024 / 0x0026 | current / max HP | word each |
| 0x0028 | animation ID (`ANIMATE.IDS`) | joins creature → animation set |
| 0x002c–0x0032 | colour indices | BG1-era palette customisation (0x0033 is the EFF version byte) |
| 0x0266–0x026b | STR, INT, WIS, DEX, CON, CHA | one byte each |
| 0x0384–0x0389 | EA, GENERAL, RACE, CLASS, SPECIFIC, SEX | `*.IDS` enumerations |
| 0x038f | alignment (`ALIGNMEN.IDS`) | |
| — | known spells (index into `list*.2da`, memorised, remaining) | IWD2 uses 2DA spell lists, not SPL resrefs |
| — | items table (8-byte resref + charges + flags), 52 item slots | slot order is **not** `SLOTS.IDS` order |

The same page documents 52 item slots in a fixed order (helmet, armour, shield, gloves, rings,
amulet, belt, boots, weapons/shields 1–4, quivers, cloak, quick items, inventory 1–24, magic
weapon, selected weapon, selected weapon ability). [R] This is the join table for "creature → loot
→ item" and belongs in the resource graph, not in a JSON blob.

BG2 uses CRE v1 (also documented at
<https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v1.htm>); I read only the v2.2
page in full, so do not assume the offsets above apply to BG2 without checking v1. [N]

### 2.3 ITM — items

Read: <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/itm_v2.0.htm> (IWD2). [R]

Confirmed: header is 114 bytes, extended header 56 bytes, feature block 48 bytes. The header holds
identified/unidentified names (strrefs), replacement item, flags, item type, usability bitmask,
min level/STR/INT/DEX/WIS/CON/CHA, price, stack amount, inventory/ground icons (BAM resrefs),
lore, weight, descriptions, enchantment, and offsets/counts to extended headers + equipping feature
blocks. [R]

Extended header (the "ability") is where the combat calculator gets its inputs: attack type
(none/melee/projectile/magic/launcher), target type, range, projectile type, speed, **THAC0 bonus
(0x0014)**, **dice sides (0x0016)**, **dice thrown (0x0018)**, **damage bonus (0x001a)**, **damage
type (0x001c)**, charges and depletion behaviour, attack type (normal/bypass armour/keen), melee
animation, and bow/crossbow qualifiers. [R]

Feature blocks are `(opcode, target type, power, param1, param2, timing mode, …)` — the same
effect record family used by spells. [R] Treat opcodes as data with a versioned interpreter table,
not as code paths scattered through the UI. [N]

### 2.4 SPL, EFF, and the opcode table

Read: <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm> (BG2). [R] Header is
114 bytes, extended header 40 bytes, feature block 48 bytes. The header holds unidentified/identified
name strrefs, completion sound (resref), flags, spell type (0 special, 1 wizard, 2 priest,
3 psionic, 4 innate, 5 bard song), descriptions, extended-header offset/count, and casting feature
blocks. [R] Each extended header (the "ability") carries location, memorised icon (BAM), target type,
range, level required, **casting time at 0x0012**, projectile (in BG2 this value is off-by-one from
`projectl.ids`), and a feature-block count/offset. [R]

Read: <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/eff_v2.htm>. [R] An effect is a
record of (opcode, target type, power, parameter 1, parameter 2, timing mode, duration, probability,
resource fields, parent resource). Timing mode includes `4096 = absolute duration`, where the
duration is an expiry tick rather than a length, and the page states duration is "measured in
seconds or ticks (1/15 second), depending on `Timing mode`". [R] The page says the engine
"appears to roll" a probability for each valid target type, and that an embedding SPL/ITM overrides
some EFF fields (duration, timing) while copying others. [R]

Read: <https://gibberlings3.github.io/iesdp/opcodes/index.htm>. [R] Effects are "one of the main
methods of affecting creatures", and each engine revision has its own range: BG2:ToB 0–317, IWD2
0–457 (299–399 do not exist), BG2:EE 0–367 since patch 2.0. [R] The same page warns that "not all
effects respect all parameters". [R]

Implication: opcode numbers need a **versioned interpreter table per game/edition**, and the
calculator must show ignored parameters rather than assume them. [N] Keep `opcode` as data and key
it by ruleset; do not bake BG2 semantics into IWD2 rows. [N]

IWD2's SPL v2.0 is described by Infinitier's crate docs as a 130-byte header, "a strict superset of
V1: same 114 bytes, plus two duration_modifier bytes at 0x72 / 0x73 and a 14-byte trailer". [S] I
did not read an IESDP page for SPL v2.0; confirm before parsing IWD2 spells. [N]

### 2.5 BAM — animations (the viewer's core format)

Read: <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v1.htm>. [R]

Confirmed layout: header → frame entries → cycle entries → palette → frame lookup table → frame
data.

- Header: signature `BAM `, version `V1  `, frame count, cycle count, compressed colour index,
  and offsets to frames, palette, lookup table. [R]
- Frame entry: width, height, centre X/Y (signed), and a dword whose **bit 31** is
  `0 = RLE compressed, 1 = uncompressed`, bits 30–0 = offset. [R]
- Cycle entry: frame count + start index into the frame lookup table; cycles may share frames. [R]
- Palette: RGBQUAD array laid out `BB GG RR AA`; alpha unused in BG1/BG2/PST/IWD/IWD2. [R]
- Lookup table can repeat a frame index to hold it for multiple time periods. [R]
- RLE: any byte that is not the transparent index represents itself; the transparent index
  followed by `x` means `(x+1)` copies of the transparent index. [R]
- `BAMC` = 12-byte header (`BAMC`, `V1  `, uncompressed length) + zlib-compressed BAM. [R]

This is enough to decode a BAM to RGBA in the browser with no library: parse, RLE-decode each
frame, expand through the palette, `putImageData`, then `createImageBitmap` (or upload as a PixiJS
texture). [N] The engine caps displayed frame size (BG2: 256×256 per the same page); enforce a cap
when previewing unknown files. [R]

### 2.6 Extraction and inspection tools worth reading

What to borrow from each is in §7; this table is about what they are and what they prove.

| Tool | What it is | License / status | What to take |
|---|---|---|---|
| **Near Infinity** <https://github.com/NearInfinityBrowser/NearInfinity> | Java file browser/editor for IE resources; built with Ant, Java 8+. [R] | LGPL-2.1 (repo metadata). [R] | Resource-oriented navigation, structured search, field-level inspection. Do not copy code into a proprietary tool. |
| **GemRB** <https://gemrb.github.io/Dev-docs.html> | Portable open-source reimplementation of the Infinity Engine; its dev docs call itself "in a sense … a reference implementation" and point to IESDP for formats. [R] | GPL (repo) — treat as read-only reference. [N] | The place to check *behaviour* (what a field does at runtime), not just layout. |
| **iesh** <https://github.com/gemrb/iesh> | Python shell + `infinity` package to load, inspect, search (`find_objects`), edit and export IE files; loads `CHITIN.KEY`/`DIALOG.TLK`. [R] | GPL-2.0 (repo metadata). [R] | The batch-extraction workflow: load game → `find_objects(resref, type)` → export. Its `*_desc` field tables are a model for a declarative format schema. [R] |
| **Infinitier** <https://github.com/ufoscout/infinitier> | Rust readers/writers for IE formats, with a status matrix: 2DA, ACM, BAM, BCS, BIF, CRE, ITM, SPL, TLK, TIS, WAVC, WED, KEY, GAM, IDS, MOS, PLT, PVRZ "Done"; ARE, CHR, CHU, DLG, EFF, GUI, LUA, MAZE, MENU, MUS, PRO, SRC, STO, TOH, TOT, VAR, VEF, VVC, WFX are blank. [R] | GPL-3.0 (repo metadata). [R] | A trustworthy checklist of what a complete extractor must handle; its ACM decoder provenance is `markokr/libacm`. [R] |
| **DLTCEP** <https://github.com/TeoTwawki/dltcep> | C++ "game file editor/checker/browser" for IE games. [S] | GPL (SourceForge lineage; not verified here). [N] | Editor + consistency checker in one tool; validation as a first-class panel. [S] |
| **EEex docs — file structures** <https://eeex-docs.readthedocs.io/en/latest/EE%20Game%20Structures%20%28x64%29/File%20Formats/index.html> | Reverse-engineered x64 engine structs (BAM, BIF, CRE, ARE …). [S] | docs site. [S] | A second opinion when IESDP is ambiguous; engine-side field names. [S] |

**Gap:** none of these is JavaScript/TypeScript. My searches for an npm IE-format parser returned
no maintained package. [S/N] A GitHub code search (connected integration, this session) found
[BGforge-MLS](https://github.com/BGforgeNet/BGforge-MLS) — a TypeScript language server (82.3% TS
by GitHub's language bar) for IE/WeiDU *text* formats (2DA, TRA, BAF, D, TP2), whose client has IE
resource modules (`creature-index`, `thumbnails`, `strref-picker`, `kit-usability`); its README
points IE users at IElib and documents binary editors only for Fallout PRO/MAP, so it is editor-side
prior art, not a CRE/ITM/BAM parser. [R] The pragmatic path is: extract and normalise offline with your own
script (or a thin wrapper over one of the above), emit SQLite + asset manifests, and keep the
browser free of binary-format parsing except BAM/WAV previews. [N]

### 2.7 Sound

- IESDP's general notes: `.wav` may be `WAVC` (an Interplay ACM stream with a header) or plain
  RIFF; Enhanced Editions may ship Ogg Vorbis. [S]
- Infinitier documents a streaming decoder that autodetects RIFF vs WAVC and delegates WAVC to an
  ACM decoder; WAVC is 22050 Hz / 16-bit. [S] (Crate docs excerpt; the README's format matrix
  confirms WAVC reader/writer "Done". [R])
- Browser-side, `decodeAudioData()` asynchronously decodes a complete audio file's `ArrayBuffer`
  into an `AudioBuffer`, resampled to the context rate; it does **not** accept fragments. [R]
  So: decode ACM→PCM offline (or in WASM), ship WAV/OGG, and use Web Audio for playback and
  waveform inspection. [N]

---

## 3. Search: SQLite in a worker, measured

### 3.1 What this repo's `sql.js` actually supports (probe)

Command run in this workspace after `npm install --no-save --no-package-lock sql.js`
(installed package version: 1.17.0). Output is abridged (the probe printed full JSON for row
results):

```
sqlite_version 3.54.1
fts5 FAIL no such module: fts5
fts4 OK
fts3 OK

fts4 token demogorgon -> count 1
fts4 prefix demog*    -> count 1
fts4 bm25             -> ERR: no such function: bm25
fts4 matchinfo        -> returned data (works)
fts4 snippet          -> OK
fts4 offsets          -> OK [["1 0 10 6"]]
```

Source: local probe output, this session. [P]

Consequences: on `sql.js` you can do token/prefix matching with FTS4, get match context from
`snippet()` and `offsets()`, and rank with a custom `matchinfo()` scorer — but there is no
`bm25()`, no `highlight()` and no trigram tokenizer. [P]

### 3.2 The official build (probe)

Command run after `npm install --no-save --no-package-lock @sqlite.org/sqlite-wasm`
(installed package version: 3.54.1-build1). This probe did **not** print `libVersion`, so the
library's own version string is not quoted:

```
fts5 OK
fts4 FAIL no such module: fts4
trigram substring count {"c":1}     -- MATCH 'gorgon' found "Demogorgon"
bm25 rank {"rank":-0.000001}        -- bm25 exists and sorts
```

Source: local probe output, this session. [P]

Consequences: the official package gives you FTS5, trigram substring search over resrefs/names,
and bm25 ranking. It does **not** give you FTS4, so a schema written for `sql.js` will not open
unchanged. [P]

### 3.3 What the libraries say about themselves

- **sql.js** — "uses a virtual database file stored in memory, and thus doesn't persist the changes
  made to the database"; can import any SQLite file and export a typed array; has a Web Worker
  build whose API is "more limited", with `open`/`exec` messages and `params`. [R]
- **`@sqlite.org/sqlite-wasm`** — two modes: worker or main thread; **only worker versions allow
  OPFS**; OPFS in a worker requires `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`; the README includes a Vite config with those
  headers and `optimizeDeps.exclude`. [R] Note for this repo: enabling COOP/COEP affects every
  embedded third-party resource, so decide before adding iframes/images from other origins. [N]
- **wa-sqlite** — Wasm SQLite with VFS implementations in JS for IndexedDB and OPFS; sync or
  async builds (Asyncify/JSPI); README calls the VFS classes examples/proofs of concept. [R]
  MIT licensed as of Feb 2023. [R] This is the choice if you need *persistent* SQLite with a
  custom storage strategy; it is more assembly than `sql.js`. [N]
- **FTS5** — external-content and contentless tables; trigram tokenizer for general substring
  matching (and indexed `LIKE`/`GLOB`); `bm25()` returns lower = better and accepts per-column
  weights; `highlight()`/`snippet()`; `rank` hidden column. [R]
- **FTS4** — token and prefix queries, `matchinfo()` for custom ranking, `simple`/`porter`/
  `unicode61` tokenizers, prefix indexes; no trigram and no built-in bm25. [R]
- **MiniSearch** — in-memory JS full-text engine: exact/prefix/fuzzy, field boosting, filter,
  add/remove documents, zero dependencies. [R] Good fit for an
  "instant filter" over the currently loaded page of results without a second SQL engine. [N]
- **Comlink** — 1.1 kB RPC over `postMessage`/Proxies: `wrap`/`expose`, callbacks via
  `Comlink.proxy`, transferables, TypeScript types. [R]

### 3.4 Recommended search architecture (given the evidence)

Two viable shapes; pick one deliberately.

**A. Stay on `sql.js` (least change).** [N]
- Keep the catalog read-only, load a prebuilt `.sqlite` file, export only when the user edits.
- Use FTS4 for token/prefix search and write a small `matchinfo()` scorer (weighted columns).
- Use plain `LIKE '%term%'` for resref substring search, or a separate in-memory index
  (MiniSearch) for fuzzy/typo tolerance.
- You do get match context from `snippet()`/`offsets()`; you do **not** get `bm25()` or
  `highlight()`, so rank from `matchinfo()` and render hit markup in TS. [P]

**B. Move the worker to `@sqlite.org/sqlite-wasm` (best search, slightly more setup).** [N]
- FTS5 with `bm25()` weights per column; a second FTS5 table with `tokenize='trigram'` for
  resref/name substring search; `highlight()` for result snippets.
- Worker + OPFS if you want the database to survive page reloads (browser storage can still be
  evicted, so treat it as a cache, not durable storage); otherwise `new sqlite3.oo1.DB(':memory:', 'ct')`
  and import the catalog bytes. OPFS costs COOP/COEP headers. [R/N]
- Note: the README deprecates the Worker1/Promiser1 APIs as of 2026-04-15 and recommends the
  worker + OO1 API instead. [R]

Schema sketch (FTS5, external content):

```sql
CREATE TABLE source_pack (
  id                TEXT PRIMARY KEY,   -- e.g. "bg2-soa+tob, extractor 0.4.0"
  game              TEXT NOT NULL,      -- bg2 | iwd2
  edition           TEXT NOT NULL,      -- original | ee | modded
  extractor_version TEXT NOT NULL,
  input_hash        TEXT NOT NULL,      -- hash of the extracted inputs
  schema_version    INTEGER NOT NULL,
  imported_at       TEXT NOT NULL
);

CREATE TABLE resource (
  id          INTEGER PRIMARY KEY,
  pack_id     TEXT NOT NULL REFERENCES source_pack(id),
  kind        TEXT NOT NULL,        -- creature | item | spell | effect | animation | sound
  resref      TEXT NOT NULL COLLATE NOCASE,  -- IE identifiers are case-insensitive
  name        TEXT,
  search_text TEXT NOT NULL DEFAULT '',  -- flattened name + description + ids
  data        TEXT NOT NULL,        -- typed JSON payload
  UNIQUE (pack_id, kind, resref)
);

CREATE TABLE ref_edge (
  from_id    INTEGER NOT NULL REFERENCES resource(id),
  to_id      INTEGER REFERENCES resource(id),
  relation   TEXT NOT NULL,         -- equips | knows_spell | applies_effect | uses_animation | plays_sound
  field_path TEXT NOT NULL,         -- where in the record the reference lives
  status     TEXT NOT NULL          -- resolved | missing | ambiguous
);

CREATE VIRTUAL TABLE resource_fts USING fts5(
  name, search_text,
  content='resource', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE resource_tri USING fts5(
  resref, name,
  content='resource', content_rowid='id',
  tokenize='trigram'
);
```

Query with weights and a snippet:

```sql
SELECT r.id, r.kind, r.resref, r.name,
       bm25(resource_fts, 10.0, 1.0) AS score,
       highlight(resource_fts, 0, '[', ']') AS name_hit
FROM resource_fts
JOIN resource r ON r.id = resource_fts.rowid
WHERE resource_fts MATCH ?
ORDER BY score
LIMIT 50;
```

Caveats: `bm25()` weights are positional (one per FTS column); trigram indexes are larger and are
for substring matching, not relevance — keep them as a separate table and only use them when the
word index returns nothing. [R/N] An external-content table reads column values from the base
table, so you remain responsible for keeping the index in sync (triggers or a rebuild). [R/N]

### 3.5 Facets: let SQL do the counting

TanStack Table's faceting API is the right *UI* contract, but its docs are explicit that
`getFacetedRowModel()` applies "all other column filters … excluding its own filter", and
`getFacetedUniqueValues()` returns a `Map` of value → count. [R] If the catalog is in SQL, compute
those maps server-side with `GROUP BY` over the same `WHERE` minus the current facet's predicate;
do not run a second, subtly different filter over only the visible page. [N]

### 3.6 Versioned packs, provenance, and index rebuilds

The stack calls for a *versioned resource graph*; that needs more than a `pack_id` comment. A
minimum viable version line is: one `source_pack` row per import, an immutable hash of the inputs,
the extractor version, and a schema version (table above). [N] Every resource names its pack, and edges
are pack-local: an edge inherits the pack of its `from_id`, and `to_id` must belong to the same
pack. Enforce that at import (or with a trigger); a plain foreign key cannot express it. [N]

Import procedure:

1. Hash the extracted inputs; if the same pack id exists with a different hash, import under a new
   pack id rather than overwriting history. [N]
2. Insert the `source_pack` row, then replace that pack's `resource` rows in one transaction. [N]
3. Re-resolve edges against the new pack; keep `status = missing | ambiguous` rows instead of
   dropping them, so the browser can report broken references. [N]
4. Rebuild the derived FTS indexes (see below), verify row counts, then commit. [N]

FTS5 rebuild commands (verified against `@sqlite.org/sqlite-wasm` in this session):

```sql
INSERT INTO resource_fts(resource_fts) VALUES('rebuild');
INSERT INTO resource_tri(resource_tri) VALUES('rebuild');
```

These work with external-content tables; `delete-all` is the contentless-table analogue. [R/P]

Also verified by probe: `resref TEXT COLLATE NOCASE` plus `UNIQUE` rejects a second row differing
only in case (`DEMOGORG` vs `demogorg`), which matches IE resref semantics. [P] NOCASE is ASCII-only,
which is fine for 8-character IE resrefs; uppercasing at import is an equally good invariant. [N]

Keep **content hash** (what the run was built from) and **rules revision** (which formulas/opcode
tables ran) as separate values in a saved experiment. A replay is only valid when both match the
run it claims to reproduce. [N]

---

## 4. Interactive parts: tables, state, animation, audio

### 4.1 Tables and virtualisation

- TanStack Table faceting: `getFacetedRowModel`, `getFacetedUniqueValues`,
  `getFacetedMinMaxValues`; faceted row models must be registered (v8) or created via
  `tableFeatures` (v9, the current major line). [R] The repo pins `@tanstack/react-table` ^8.20.5, so use the v8
  row-model registration shown in the v8 guide. [N]
- TanStack Virtual is already a dependency; virtualise rows, not the query. [N]
- Deep-linkable state: encode `kind`, filters, sort, and selected record in the URL; keep the
  query worker as the single source of truth for matching IDs. [N]

### 4.2 State and undo/redo

- Zustand: "a small, fast, and scalable bearbones state management solution", hook-based, no
  providers, selector subscriptions. [R] Fit: one store for workspace/selection, one for the
  authoring draft. [N]
- Immer patches: `produceWithPatches` returns `[nextState, patches, inversePatches]`;
  `applyPatches` replays them; docs name undo/redo, traces, and incremental updates as the use
  cases. [R] Fit: Author mode undo/redo and a reviewable change log without snapshotting the whole
  project. [N]

### 4.3 Animation viewer

- PixiJS 8 `Sprite` displays one texture; `AnimatedSprite` takes an array of textures and exposes
  `currentFrame`, `gotoAndPlay`, `onFrameChange`. [S] The `Sprite` guide confirms
  `Assets.load` → `new Sprite(texture)` and texture swapping. [R]
- Or skip PixiJS: BAM frames are small indexed bitmaps; decode to `ImageData` → `createImageBitmap`
  → `drawImage` on a 2D canvas is enough for a viewer and has no dependency. [N]
- BAM decode pipeline: header → frame entries (note bit 31 compression flag) → RLE → palette
  (`BB GG RR AA`) → RGBA buffer. [R] Palette index 0 / the engine's transparent index handling is
  documented per game; do not hard-code alpha = 0 for every palette entry. [R/N]
- Direction/action semantics live in `ANIMATE.IDS` and the animation ID in CRE (offset 0x0028);
  the BAM file itself only gives you cycles. [R] The mapping from cycle index to direction/action
  is game-specific; I did not verify it. [N]

### 4.4 Audio

- `decodeAudioData` is promise-based and decodes complete files only; decoded `AudioBuffer` is
  resampled to the context rate. [R]
- For waveform display, read `AudioBuffer.getChannelData(0)` and downsample to min/max pairs per
  pixel column. [N]
- WAVC/ACM must be converted before the browser sees them; do it in the extraction pipeline, not
  at click time. [N]
- Library choice for playback, read from the projects' own READMEs: **Howler.js** defaults to Web
  Audio and falls back to HTML5 Audio, pools ended sounds, supports audio sprites, spatial/stereo
  panning and fading/rate/seek, is dependency-free and "as light as 7kb gzipped". [R] It is a
  playback layer, not a scheduler; good for many one-shot SFX. **Tone.js** is a Web Audio
  framework for interactive music with a global `Transport` you can start/stop/loop and schedule
  against, plus synths, effects and a `Sampler`; it warns that JS callbacks are not precisely
  timed, so schedule from the time argument passed to the callback. [R] Reach for Tone only if you
  want musical previews or sample-accurate scheduled ambience; a plain `AudioBufferSourceNode`
  covers ordinary SFX. [N] My searches did not surface a BAM-specific player library; the canvas
  path above is the one to build. [N]

---

## 5. Calculators: make the math inspectable

### 5.1 Rules sources

- **BG2 attack roll (AD&D 2e)**: the BG2 manual states you subtract the defender's AC from the
  attacker's THAC0, and the result is the number the attacker must roll on a d20 (roll equal or
  higher to hit). [S — manual PDF excerpt] The Beamdog Adventurer's Guide describes the same three
  components (THAC0, d20, AC) and says the target number is modified by subtracting AC. [S]
- **IWD2 (3e-style)**: a fan compilation states AC is added to 10 instead of subtracted, only the
  highest bonus of each type applies, and touch spells ignore armour bonuses. [S] Treat this as a
  secondary source and encode it as a named ruleset adapter, not as universal truth. [N]
- **Not verified**: natural 1 / natural 20 automatic miss/hit, critical hit confirmation, and the
  exact IWD2 base-attack-bonus table. These are essential to a combat lab; confirm them against
  the manuals or GemRB's implementation before shipping. [N]

### 5.2 Arithmetic choices

- Damage dice and THAC0 are integers; keep them integers all the way through resolution and only
  format at the edge. That makes tests exact and removes float-order questions. [N]
- `decimal.js` is an arbitrary-precision decimal type (MIT, no dependencies) that exists precisely
  because binary floats surprise you: its README shows `new Decimal(0.7 + 0.1)` → `'0.7999999999999999'`
  vs decimal arithmetic. [R] Use it for displayed percentages and cost/weight totals, not for the
  hot loop. [N]
- `mathjs` offers an expression parser with symbolic computation, big numbers, fractions, units and
  matrices. [R] Useful if designers should type formulas (`"1d8+3"`, `"str_bonus(18)"`), but it is
  a large dependency and an evaluation surface; if you use it, restrict scope and read its security
  page. [N]
- `simple-statistics` provides descriptive/regression/inference statistics with no dependencies. [R]
  Use it for p5/p50/p95 and histograms over Monte Carlo runs rather than hand-rolling them. [N]

### 5.3 The explanation tree (the actual product feature)

Path of Building's README lists, as a headline feature, a "detailed calculations breakdown tab
which can show you how the stats were derived" and colours supported modifiers blue and unsupported
ones red. [R] Translate that into a return type:

```ts
type CalcLine = {
  label: string;          // "Weapon base damage"
  value: number | string; // 4.5
  unit?: "hp" | "dmg" | "percent" | "seconds";
  formula?: string;       // "2d4+1, average"
  source?: { kind: "item" | "spell" | "rule"; id: string; fieldPath: string };
  supported: boolean;     // false => show the "unsupported" style
  children?: CalcLine[];
};
```

Every calculator returns `{ value, lines: CalcLine[], assumptions: string[] }`; the UI renders the
tree and a "why?" expansion. Unsupported mechanics are visible, not silently zero. [N] This is also
what makes the calculator testable: assert on the lines, not just the final number. [N]

### 5.4 Closed form vs Monte Carlo

- Single attack: exact enumeration is small (d20 × damage dice). Compute `P(hit)`, `E[damage]`,
  crit contribution directly, and show the distribution. [N]
- Interacting effects (haste + interrupt + resistance + stacking): Monte Carlo, but seeded and
  reproducible, reporting mean and p5/p95, not just a mean. [N]
- SimulationCraft's default is 1,000,000 iterations with a 0.2% target error; it stops early when
  the measured error is low enough. [R] A workbench lab should expose iterations and error, not
  hide them. [N]

---

## 6. The combat lab: determinism that survives contact with features

### 6.1 The rules, as documented by projects that enforce them

**Fixed step.** Gaffer On Games' "Fix Your Timestep!" explains that variable delta time makes
behaviour depend on frame rate, and that exact reproducibility requires a fixed `dt` with an
accumulator: the renderer produces time, the simulation consumes it in discrete steps. [R] It also
shows interpolating between previous/current state for smooth rendering. [R]

**Event queue.** Game Programming Patterns defines the pattern as decoupling *when* a message is
sent from *when* it is processed: senders enqueue and return; a processor drains later; requests can
be handled directly or routed. [R] It warns that the world can change while an event sits in the
queue, and that synchronous feedback loops become invisible with a queue. [R] For a combat lab,
that means: resolve damage → enqueue `Died` → process deaths at a defined point, never mid-loop. [N]

**No ambient inputs.** DriftEngine's determinism page lists four rules: fixed step; seeded
randomness that can be saved/restored; arithmetic every engine agrees on (`+ - * / sqrt` are exact
per spec, but `sin/cos/exp` may differ in the last bit); and nothing from outside (no `Date.now`,
no `performance.now`, no `Math.random`, no direct input reads). [R] It also fingerprints world
state so a replay recorded against different geometry can be refused. [R]

**Seeded RNG with explicit threading.** `deterministic-combat-sim` documents a mulberry32 PRNG
seeded per fight, "no `Math.random()` in the hot path", a fresh `EventBus` per simulation (no global
state), listeners firing in registration order, and a fixed tick rate (default 10 ticks/sec). [R]
It also distinguishes expected-value mode (crit becomes a fractional multiplier, identical every
run) from per-tick Bernoulli rolls (`tickRng: true`) that surface variance bands while staying
reproducible for a seed. [R] That switch is a good model for a design lab: "deterministic average"
for comparison, "roll the dice" for feel. [N]

**Forked streams.** OpenHeroes specifies PCG32 (64-bit state, 32-bit output) and `fork(label)`:
a child stream derived from `hash(parent.inc, label, counter)`, taken at stable boundaries
(`battle:<id>`, `mapgen:terrain`, `day:N`). [R] It bans `Math.random`, requires `reduce` to be
synchronous and side-effect free, keeps `Map`/`Set`/class instances out of serialised state, and
tests with RNG vectors, golden replays, per-step checksums, and a CI "ban gate" that greps for
`Math.random`/`Date`/`setTimeout`/`fetch` in the core package. [R] All of that is directly
applicable here. [N]

**Why a constant seed is not a comparison tool.** SimulationCraft: `seed=0` means a fresh
time-based seed each run; a non-zero seed gives the same sequence across runs; the docs explicitly
warn that swapping gear changes action order, so good rolls get consumed by different actions. [R]
Its `deterministic=1` is just `seed=31459`. [R] In the workbench, label a run "same inputs" or
"same seed, different inputs" — never imply the latter isolates the change. [N]

### 6.2 Timing: rounds, attacks, and casting

Read: IESDP "Understanding Timers": "Time is tracked in ticks; by default there are 15 in a
second. In BG2 there are 100 ticks in a combat round. A BG round lasts 6, IWD 7 and PST 5
seconds." [R] **Those two numbers do not reconcile arithmetically** (6 s × 15 = 90, not 100), so do
not hard-code both; choose one unit and calibrate it against observable behaviour. [N]

Read: the original BG manual (archive PDF, excerpt): each character and monster is on an
"independent personal initiative round, which is six seconds long"; weapon speed factors are 1–10,
from "1/10 of a round" to "10/10ths", and for characters with multiple attacks they determine when
in the round each attack occurs; casting times are "exactly analogous" — 1–10, lower is faster. [S]
A player-facing explanation that casting time 1–9 means tenths of a round is consistent with that. [S]

Attacks per round is a stat with half-step keys: IESDP opcode #1 documents key → APR mappings
including 0.5, 1.5, 2.5 and 3.5. [S] So schedule N attacks at round fractions (0, 1/N, …), not all
at tick 0. [N]

Recommended model for the lab:

- **Time unit: centi-rounds (100 per round).** This matches IESDP's "100 ticks in a combat round",
  makes casting time 1 = 10 units and speed factor 1 = 10 units directly, and keeps the arithmetic
  integer. A BG round is 6 s by definition, so a unit is 60 ms in BG2, 70 ms in IWD. [N]
- Do not also adopt the 15-ticks-per-second figure unless you model IE's AI update cadence; if you
  need engine-exact timing, calibrate against recorded spell/attack events. [N]
- Casting is interruptible by damage (stated in player discussion, not a format spec); model the
  interruption check explicitly and label its ordering as an assumption. [S/N]

### 6.3 A compact design that satisfies all of the above

```ts
// Pure core. No DOM, no clock, no Math.random, no Math.sin.
export type SimState = { tick: number; actors: ActorState[]; effects: EffectState[]; rng: RngState };
export type Command = { tick: number; seq: number; actorId: string; type: "move" | "attack" | "cast"; payload: unknown };  // seq breaks ties deterministically

export function step(state: SimState, commands: Command[]): { state: SimState; events: SimEvent[] } {
  // 1. apply commands whose tick === state.tick, in (tick, actorId, seq) order
  // 2. advance cooldowns/timers by exactly one time unit
  // 3. resolve actions in initiative order, drawing only from state.rng
  // 4. enqueue events; drain in FIFO order at the end of the step
  // 5. state.tick += 1
}
```

- Tick size: centi-rounds per §6.2. (100 ms / 10 per second is the rate `deterministic-combat-sim`
  uses, and is fine as a lab abstraction, but it is not IE's 15-ticks-per-second cadence.) [R/N]
- RTwP pause is loop state — stop draining ticks — not a command; commands issued while paused are
  buffered and applied at the next step boundary. [N]
- RNG in state: `save()`/`restore()` one integer (DriftEngine's `savableMulberry32`) so a snapshot
  resumes exactly. [R]
- Streams: `rootSeed` + `fork("battle:" + battleId)` for combat, `fork("loot:" + encounterId)` for
  drops, so tuning combat does not change loot. [R/N]
- Replay record: `{ seed, commands, rulesRevision, contentHash, engineVersion, resultChecksum }`;
  refuse to replay if the content hash differs (DriftEngine's collider-fingerprint reasoning). [R/N]
- Headless auto-resolve must produce the same result as playing it out with the same commands;
  OpenHeroes documents auto-resolve as running the same battle reducer with the same forked RNG. [R]
  Make that an invariant test. [N]

### 6.4 Tests that actually catch determinism bugs

From OpenHeroes' strategy: RNG reference vectors, table-driven reducer tests, seeded combat
fixtures, golden replays with final-state checksum **and** per-step checksum trail, idempotent
serialise/parse, and a CI ban gate on ambient APIs. [R] `deterministic-combat-sim` adds a Monte
Carlo parity harness: N comps × M seeds → JSON fixtures, replayed by a second engine and asserted
within a tolerance. [R] The parity harness is overkill for one engine, but the fixture shape is
not: it is how you catch "we changed the tick order" six months later. [N]

---

## 7. Open-source projects worth stealing *patterns* from

| Project | Read | Pattern to take | Boundary |
|---|---|---|---|
| [Near Infinity](https://github.com/NearInfinityBrowser/NearInfinity) | README, [wiki](https://github.com/NearInfinityBrowser/NearInfinity/wiki) [R] | Resource-type-first browsing; the wiki documents "searching for resources in various ways" and "checking game resources for inconsistencies or errors" | Java/LGPL; borrow interaction, not code |
| [GemRB](https://gemrb.github.io/Dev-docs.html) | dev docs [R] | Behaviour reference for ambiguous format fields; "reference implementation" stance | GPL; read, don't link |
| [iesh](https://github.com/gemrb/iesh) | README [R] | Declarative `*_desc` field tables; `find_objects` bulk extraction; save/restore parsed data | Python 2-era; port the idea, not the code |
| [Infinitier](https://github.com/ufoscout/infinitier) | README [R] | Format coverage matrix; ACM/BIK/MVE decoder provenance notes | GPL-3.0 |
| [CastleDB](https://github.com/ncannasse/castle) | README [R] | Sheets with a data model, validation, row references; readable newline-delimited JSON for git diffs | Editor is legacy (rewritten into HIDE); take the authoring model |
| [Path of Building](https://github.com/PathOfBuildingCommunity/PathOfBuilding) | README, features [R] | Calculation breakdown tab; supported/unsupported modifier colouring; item/skill planners integrated with the same calc engine | MIT; Lua codebase, but the UX is the lesson |
| [SimulationCraft](https://github.com/simulationcraft/simc/wiki/StatisticalBehaviour) | wiki: statistics [R], [output](https://github.com/simulationcraft/simc/wiki/Output) [R] | Seed/iterations/target-error exposed to the user; explicit warning about constant-seed comparisons; HTML and `json2` reports | C++; semantics only |
| [deterministic-combat-sim](https://github.com/aaronlilla/deterministic-combat-sim) | README [R] | Per-fight mulberry32, per-fight event bus, registration-order dispatch, expected-value vs per-tick RNG switch, parity fixtures | No license shown in the repo metadata I read — do not copy code; reimplement |
| [OpenHeroes determinism doc](https://github.com/topherhunt/openheroes/blob/main/docs/architecture/03-deterministic-core.md) | architecture doc [R] | `reduce(state, command, rng)` purity, forked streams, command preconditions, golden replays, ban gate | Design doc, not a library |
| [DriftEngine determinism](https://driftengine.dev/docs/concepts/determinism) | docs [R] | Savable RNG position, exact-math rule, external-input ban, world fingerprint for replay validity | Engine docs; adopt the rules |

What I did **not** find: an open-source *browser-based* IE data browser, or a combat simulator for
BG2/IWD2 rules specifically. [S/N] The closest are the desktop editors above and generic
deterministic-sim projects. That is an opportunity: the workbench's niche is not "another Near
Infinity"; it is "Near Infinity's navigation + a reproducible design lab". [N]

---

## 8. Skills, MCP servers, and integrations available right now

### 8.1 Project skills (this workspace)

These are configured on the account and visible in this session. I read two in full; the rest are
described from their listing, not executed.

| Skill | What it is | Use here |
|---|---|---|
| `webapp-testing` (read [R]) | Python Playwright toolkit; ships `scripts/with_server.py` to manage dev-server lifecycle, plus examples for element discovery, console logs, static HTML. | Smoke-testing the workbench UI and the combat lab's controls. |
| `frontend-design` (read [R]) | Design-direction guidance: palette/type/layout plan, anti-template tells, copy discipline. | Making the workbench feel like a tool, not a dashboard template. |
| `tdd` | Test-driven development workflow (listing only). | Calculator and simulator core tests. |
| `performance` | Web performance optimisation (listing only). | Large tables, BAM decode cost. |
| `web-design-engineer` | Polished browser-rendered artifacts, dashboards, prototypes (listing only). | Prototyping screens before wiring data. |

Also available but not assessed for this project: `brainstorming`, `canvas-design`,
`improve-codebase-architecture`, `skill-creator`, `find-skills`.

#### External skill catalogs (researched, not installed)

- **skills.sh** — Vercel's public Agent Skills directory; install with `npx skills add <owner/repo>`;
  it describes skills as "procedural knowledge" for agents, ranks by anonymous install telemetry,
  and says it audits routinely but "cannot guarantee the quality or security of every skill". [R]
- **anthropics/skills** — Anthropic's public example repository; each skill is a self-contained
  folder with a `SKILL.md` carrying `name` and `description` frontmatter. Examples span
  creative/design, technical tasks (web-app testing, MCP server generation), enterprise workflows
  and documents; the bundled document skills are Apache-2.0. [R]
- **abagames/agentic-gamedev-skills** — community game-development skills: design-space
  exploration, minimal rulesets, turn-based verification against a pure-function engine contract
  with bot-based measurement, Godot mini-game scaffolding, headless Godot, gameplay invariants. [R]

The closest thing found to combat/design workflow guidance is the gamedev collection; nothing
Infinity-Engine-specific surfaced. [S/N]

### 8.2 MCP servers connected to this machine (verified via tool discovery)

These are local servers on the user's computer (`BoydsComp`), not part of the app:

| Server | Verified capability | Relevance |
|---|---|---|
| `playwright` | Tools include `browser_snapshot` (accessibility tree, "better than screenshot"), `browser_click`, `browser_type`, `browser_take_screenshot`, `browser_console_messages`, `browser_wait_for`, `browser_resize`. [P — tool schemas returned] | Drive the workbench in a real browser during development; catch console errors after a BAM/audio change. |
| `memory` | `search_nodes` over a knowledge-graph memory with observations/relations. [P] | Persist design decisions across sessions; not a product dependency. |
| `craft-anything` | `core_handoff_write` (handoff note between turns). [P] | Session continuity for long build work. |
| `artcraft-command-bridge` | `artcraft_apps`, `artcraft_commands`, `artcraft_run`, `artcraft_cli` for local ArtCraft apps (figcraft, photocraft, vectorcraft…). [P] | Icon/UI mockup generation; tangential to the data workbench. |

No IE-specific MCP server appeared in the discovery results, and I did not find one in searches. [S/N]

### 8.3 Ecosystem MCP servers worth adding

- **Official reference servers** — <https://github.com/modelcontextprotocol/servers>: Filesystem,
  Git, Memory, Sequential Thinking, Fetch, Time, Everything. [R] The README states these are
  educational reference implementations, not production-ready, and points to the MCP Registry
  (`registry.modelcontextprotocol.io`) for published servers. [R] The **SQLite** server is listed
  under "Archived" (now maintained by Zencoder). [R] So: a SQLite MCP server exists, but it is not
  a first-party maintained path; use it to query the *extracted* catalog during development, not as
  an app dependency. [N]
- **Playwright MCP** — Microsoft, `microsoft/playwright-mcp`; reads pages through accessibility
  snapshots rather than pixels; the intro describes cross-browser support and 70+ tools across
  navigation, forms, network, storage, tracing and video. [S] Repo metadata lists Apache-2.0. [S]
  A comparison article states the project "is not a security boundary". [S]
- **Chrome DevTools MCP** — `ChromeDevTools/chrome-devtools-mcp`: performance traces, network
  inspection, screenshots, and console messages with source maps; automates via Puppeteer. [S]
  Use when the question is "why is this slow / why did this network call fail", not "click through
  the flow". [N]

### 8.4 Integrations connected to this account (verified tool schemas)

| Integration | Verified tools | Use for this project |
|---|---|---|
| **Firecrawl** (`firecrawl_hippy-sutra`) | `FIRECRAWL_SCRAPE` (markdown/html/json/screenshot, actions, tags), `FIRECRAWL_BATCH_SCRAPE` (+GET/GET_ERRORS), `FIRECRAWL_EXTRACT`, `FIRECRAWL_SEARCH`, `FIRECRAWL_START_AGENT`. [P] | Archive IESDP pages to Markdown for an offline spec bundle; batch-scrape a set of format pages; extract tables to JSON. |
| **GitHub** (`github_hydra-stract`, user `jasandroidx`) | `GITHUB_SEARCH_REPOSITORIES`, `GITHUB_SEARCH_CODE` (code search across default branches, <384 KB files), `GITHUB_GET_REPOSITORY_CONTENT`, `GITHUB_SEARCH_CODE_ALL_PAGES`, GraphQL search. [P] | Vet candidate libraries (license, maintenance), find real-world usages of FTS5/OPFS patterns, inspect IE parsers before adopting. |
| **Tailscale** (`tailscale_haori-asale`) | Not assessed — I did not query it. | Not assessed. |

Scope: this table covers only apps already connected to the account. I did not assess other
integrations the project might want (an asset/design source, a hosted database, an error tracker);
that would be a separate research pass.

---

## 9. Recommended dependency additions (and what to skip)

| Need | Pick | Why (evidence) | Skip |
|---|---|---|---|
| Worker RPC | **Comlink** | 1.1 kB, `wrap`/`expose`, typed, callbacks/transferables. [R] | Hand-rolled `postMessage` switchboards once they exceed ~5 message types. [N] |
| FTS5 search | **`@sqlite.org/sqlite-wasm`** *or* custom `sql.js` build | FTS5 + trigram + bm25 verified; official build has no FTS4. [P] | Mixing both engines in v1. [N] |
| Persistence | **None for v1**; export/import project archive | `sql.js` does not persist [R]; OPFS in a worker costs COOP/COEP [R] and should be treated as a working copy, not the only copy. [N] | Making browser storage the only copy. [N] |
| Tables | **TanStack Table + Virtual** (already present) | Faceting semantics match the browser; virtualisation is separate from matching. [R] | A second grid library. [N] |
| Client state | **Zustand** | Small, hook-based, selector subscriptions. [R] | Redux ceremony. [N] |
| Undo/redo | **Immer patches** | `produceWithPatches` + `applyPatches`, docs name undo/redo. [R] | Storing full snapshots per keystroke. [N] |
| Exact display math | **decimal.js** | Arbitrary precision, no deps, documents float pitfalls. [R] | Using it in the damage hot loop. [N] |
| Stats | **simple-statistics** | Dependency-free descriptive/inference stats. [R] | Hand-rolled percentiles. [N] |
| User formulas | **mathjs** (optional) | Expression parser, units, big numbers, fractions. [R] | Exposing it to untrusted input without limits. [N] |
| Fuzzy/instant filter | **MiniSearch** (optional) | Prefix/fuzzy/field boost, add/remove, zero deps. [R] | Indexing the whole catalog twice by default. [N] |
| Animation | **Plain canvas** (default) or **PixiJS** | BAM decode is simple; PixiJS adds a scene graph and batching if you animate many sprites. [N] | A 3D engine. [N] |
| Test runner | **Vitest** | Not verified here; it is the runner named in OpenHeroes' determinism strategy. [R/N] | — |

---

## 10. Not verified / open questions (do not treat as settled)

1. **BG2 natural 1 / natural 20 behaviour, critical confirmation, and saving-throw tables.** The
   manual excerpt I saw only gives the THAC0−AC formula. [N]
2. **IWD2 base attack bonus by class, and whether IWD2 uses 3.0 or 3.5 rules.** Only a fan
   compilation was read. [N]
3. **BAM cycle → direction/action mapping.** The BAM spec gives cycles; the semantic mapping is
   engine/`ANIMATE.IDS` territory and I did not read that table. [N]
4. **Exact 2DA encryption/XOR variants and which games use them.** Seen only as a search excerpt. [S]
5. **Performance of FTS5 trigram over a full BG2+IWD2 catalog.** Not benchmarked; index size may be
   the constraint, not query speed. [N]
6. **Whether a maintained JS/TS IE *binary* parser exists.** GitHub code search (this session)
   found BGforge-MLS, a TypeScript IE/WeiDU language server, but it parses text formats and models
   editor lookups, not CRE/ITM/BAM binaries. [R] npm was not exhaustively audited. [N]
7. **Licensing of `deterministic-combat-sim` and OpenHeroes.** No license was shown in the repo
   metadata I read; treat their code as unlicensed and reimplement the patterns. [N]
8. **OPFS eviction behaviour across browsers.** The architecture doc cites DuckDB's warning; I did
   not re-read the primary source here. [N]
9. **ACM decode in the browser.** Infinitier's decoder is Rust; no JS ACM decoder was verified. [N]
10. **IE's tick rate vs round length.** IESDP states 15 ticks/second *and* 100 ticks/combat round,
    which do not multiply to the stated 6-second BG round. Pick one unit, document the choice, and
    calibrate against observed timings. [R/N]
11. **IWD2 SPL v2.0 layout.** Only the Infinitier crate summary was read, not an IESDP page. [S]
12. **Opcode semantics per revision.** Ranges are documented; I did not read individual opcode
    pages, so the calculator's opcode table still needs a per-game source pass. [N]

---

## 11. Source index (reading list; some entries are excerpt-only, as marked above)

**Format specs**
- IESDP index — <https://gibberlings3.github.io/iesdp/file_formats/index.htm>
- IESDP CRE v2.2 (IWD2) — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/cre_v2.2.htm>
- IESDP ITM v2.0 (IWD2) — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/itm_v2.0.htm>
- IESDP SPL v1 — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/spl_v1.htm>
- IESDP EFF v2 — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/eff_v2.htm>
- IESDP opcode index — <https://gibberlings3.github.io/iesdp/opcodes/index.htm>
- IESDP "Understanding Timers" — <https://gibberlings3.github.io/iesdp/appendices/timers.htm>
- IESDP BAM v1 — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/bam_v1.htm>
- IESDP general notes (mirror) — <https://iesdp.bgforge.net/file_formats/general.htm> *(excerpt)*
- IESDP TLK v1 — <https://gibberlings3.github.io/iesdp/file_formats/ie_formats/tlk_v1.htm> *(excerpt)*
- EEex file-format structs — <https://eeex-docs.readthedocs.io/en/latest/EE%20Game%20Structures%20%28x64%29/File%20Formats/index.html> *(excerpt)*

**Tools**
- Near Infinity — <https://github.com/NearInfinityBrowser/NearInfinity> (wiki: <https://github.com/NearInfinityBrowser/NearInfinity/wiki>)
- GemRB dev docs — <https://gemrb.github.io/Dev-docs.html>
- iesh — <https://github.com/gemrb/iesh>
- Infinitier — <https://github.com/ufoscout/infinitier>
- DLTCEP — <https://github.com/TeoTwawki/dltcep> *(excerpt)*
- CastleDB — <https://github.com/ncannasse/castle>
- BGforge-MLS (TypeScript IE/WeiDU language server) — <https://github.com/BGforgeNet/BGforge-MLS>

**Search / storage**
- sql.js — <https://github.com/sql-js/sql.js>
- `@sqlite.org/sqlite-wasm` — <https://github.com/sqlite/sqlite-wasm>
- wa-sqlite — <https://github.com/rhashimoto/wa-sqlite>
- SQLite FTS5 — <https://sqlite.org/fts5.html>
- SQLite FTS3/FTS4 — <https://sqlite.org/fts3.html>
- MiniSearch — <https://github.com/lucaong/minisearch>
- Comlink — <https://github.com/GoogleChromeLabs/comlink>

**UI / state / math**
- TanStack Table v8 faceting guide — <https://tanstack.com/table/v8/docs/guide/column-faceting>
- TanStack Table v8 faceting API — <https://tanstack.com/table/v8/docs/api/features/column-faceting>
- Zustand — <https://zustand.docs.pmnd.rs/>
- Immer patches — <https://immerjs.github.io/immer/patches/>
- mathjs — <https://mathjs.org/docs/index.html>
- decimal.js — <https://github.com/MikeMcl/decimal.js>
- simple-statistics — <https://github.com/simple-statistics/simple-statistics>
- PixiJS Sprite guide — <https://pixijs.com/8.x/guides/components/sprites>
- PixiJS AnimatedSprite API — <https://pixijs.download/dev/docs/scene.AnimatedSprite.html> *(excerpt)*
- MDN `decodeAudioData` — <https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData>
- Howler.js — <https://github.com/goldfire/howler.js>
- Tone.js — <https://github.com/Tonejs/Tone.js>

**Simulation / determinism**
- Gaffer On Games, "Fix Your Timestep!" — <https://gafferongames.com/post/fix_your_timestep/>
- Game Programming Patterns, Event Queue — <https://gameprogrammingpatterns.com/event-queue.html>
- DriftEngine determinism — <https://driftengine.dev/docs/concepts/determinism>
- OpenHeroes deterministic core — <https://github.com/topherhunt/openheroes/blob/main/docs/architecture/03-deterministic-core.md>
- deterministic-combat-sim — <https://github.com/aaronlilla/deterministic-combat-sim>
- SimulationCraft statistical behaviour — <https://github.com/simulationcraft/simc/wiki/StatisticalBehaviour>
- SimulationCraft output/reports — <https://github.com/simulationcraft/simc/wiki/Output>
- Path of Building — <https://github.com/PathOfBuildingCommunity/PathOfBuilding>
- seedrandom — <https://github.com/davidbau/seedrandom>

**MCP / integrations**
- MCP reference servers — <https://github.com/modelcontextprotocol/servers>
- Playwright MCP — <https://github.com/microsoft/playwright-mcp> / <https://playwright.dev/mcp/introduction> *(excerpts)*
- Chrome DevTools MCP — <https://github.com/ChromeDevTools/chrome-devtools-mcp> *(excerpt)*

**Rules (secondary)**
- BG2 manual PDF — <https://mocagh.org/bioware/baldur2-manual.pdf> *(excerpt: THAC0)*
- BG1 manual (archive PDF) — <https://ia600602.us.archive.org/view_archive.php?archive=/0/items/baldurs_gate_the_original_saga_2.0.0.8_mac_gog_20240211/BG_Manuals.zip&file=BG_Manual.pdf> *(excerpt: six-second personal initiative round, speed factors, casting times)*
- Beamdog Adventurer's Guide — <https://files.beamdog.com/files/BGEE-AdventurersGuide_en.pdf> *(excerpt)*
- Sorcerer's Place IWD2 compilation — <https://sorcerers.net/Games/IWD2/info2.php> *(excerpt: ascending AC, touch attacks; the site returned 403 to this client on re-check, so the link may not open for you either)*
