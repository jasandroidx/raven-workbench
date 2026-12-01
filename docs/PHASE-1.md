# Browse — Phase 1 Implementation Plan

**Status:** built 2026-12-01 (see "As built" below). The plan is kept as written so the
deviations are visible, not retro-fitted.
**Design:** [`DESIGN.md`](./DESIGN.md) · **Mockup:** [`design/browse.html`](./design/browse.html)
**Data:** `~/Downloads/baldur/` (local only, never committed).
**Written:** 2026-12-01, against the design as corrected on 2026-11-30.

This plan turns DESIGN.md §12 "Phase 1 — shell + Browse" into work a single developer can
execute without re-deciding architecture. Every number marked **[measured]** comes from a probe
run for this plan; the method and the caveat are in §2. Numbers marked **[registry]** are the
current package versions on npm at the time of writing.

---

## 0. What Phase 1 ships

One screen, one kind finished, three kinds listable:

| Ships | Does not ship (later phase) |
|---|---|
| Runtime import of the four CSVs into an in-memory SQLite database with FTS5 (the icon manifest is recorded in `import_file`, not ingested) | Persistence across reloads (OPFS/IndexedDB) — Phase 4 |
| **Creatures** end-to-end: table, search, facets, inspector summary, states | Generated plates (attribute rose, die plate, school sigil) — Phase 2 |
| **Items and spells** listable, searchable, with a six-field inspector | References tab, Raw tab, full item/spell inspectors — Phase 2 |
| Animation rows imported from `manifest-cd2.csv` and listable (resref, frames, cycles, source label) | The animation bench and BAM playback — Phase 3 |
| — | ⌘K cross-kind palette — Phase 2; search is per-kind in Phase 1 |
| URL state, keyboard navigation, status bar with measured query time, Data notes from real import assertions | Connect/Compare/Author/Play/Collaborate — later milestones |
| A read-only BAMC signature check that the owner runs on the VM | A creature→BAM mapping (does not exist in the extraction) |

**Definition of done:** the acceptance table in §10 passes, `npm run build` and `npm run test`
are green, no fixture data from the mockup survives in `src/`, and every count on screen comes
from a query or from `import_summary` — never a literal.

---

## 1. Decisions locked for Phase 1

Each decision below removes a fork in the road. Reasons are short; the measured or documented
basis is linked.

| # | Decision | Why | Alternative rejected |
|---|---|---|---|
| D1 | **Import at runtime, in the browser**, not a build-time `.sqlite` asset | The data is licensed game content and must never be committed. A build step would still need a runtime loader, and the app could not show a digest of the files the user actually opened. | `scripts/build-db.mjs` emitting `public/catalog/bg2.sqlite` |
| D2 | **In-memory database**, `new sqlite3.oo1.DB(':memory:', 'c')` | No COOP/COEP headers, no OPFS eviction semantics, no stale cache to invalidate. Re-import is one folder pick. The flag is `c`, not `ct`: `t` installs the package's console SQL tracer. | OPFS in a worker (needs cross-origin isolation and a cache-invalidation story) |
| D3 | **`@sqlite.org/sqlite-wasm` 3.54.1-build1** [registry], worker + OO1 API | FTS5, trigram and `bm25()` re-verified for this plan. Its README marks the Worker1/Promiser1 APIs deprecated (recorded in RESEARCH.md §3.4); OO1 is the supported path. | `sql.js` (no FTS5, no `bm25()`), `wa-sqlite` (more assembly, not needed without OPFS) |
| D4 | **One module worker**, a typed switchboard of three requests and six responses, no Comlink | That is the whole protocol; Comlink adds a dependency to save ~40 lines. | Comlink |
| D5 | **`papaparse` 5.7.1** [registry] in the worker only | RFC 4180 quoting/CRLF, streaming, no main-thread parsing. Spell `effects` already contains quoted commas. | Hand-rolled parser (proved on these files, but untested for embedded newlines in a future pack) |
| D6 | **Files are identified by header contract, not filename** | Same principle as the BAM correction: a label is not evidence. A renamed file still imports; a wrong file is rejected by name. | Match on `creatures.csv` etc. |
| D7 | **Tailwind 4.3 + shadcn 4.23** [registry], `@tailwindcss/vite`, `@/*` alias | Current shadcn installation path for Vite; the CLI copies components in, so the token layer stays ours. | A component library dependency; hand-written Radix primitives |
| D8 | **TanStack Table + Virtual** (already dependencies) for the ledger | Sorting is server-side SQL; the table model is display-only. Virtualisation is independent of matching. | Client-side sorting over a page |
| D9 | **No router.** URL state via `history.replaceState` | One screen; adding a router is a dependency and a state duplication. | React Router |
| D10 | **No Zustand in Phase 1.** One `useReducer` in `BrowseScreen` | Two stores for one screen is premature. | Global store |
| D11 | **FTS index eager. Trigram was planned lazy; built eagerly after measurement** | Eager FTS costs 87–177 ms; trigram adds 275–669 ms. Built lazily, the first substring search stalled **238 ms in the browser** — a user-visible cost larger than the import saving, so both indexes now build inside the import (still far inside the 4 s budget). The lazy retry stays as a safety net. | Build both at import (what shipped) |
| D12 | **No fixture records.** The mockup's `EMBRWARD`, `CHIPFANG`, `ASHHALO` are invented | Verified against the CSVs: none of the three exists. Only `MDGU1SAE` is a real manifest row. | Carrying mockup rows into the app |

### As built — deviations from this plan

Three decisions changed during the build; each is recorded here rather than edited out of the
tables above:

1. **No shadcn CLI.** Primitives are hand-written with the same token layer (`src/lib/utils.ts`,
   buttons/inputs/checks inline). The CLI is interactive and network-bound, and nothing in §10
   checks for generated components. Visual result is the same token system; the difference is
   fewer copied files.
2. **No TanStack Table model.** The ledger is a data-driven column list (`columns.ts`) over
   TanStack Virtual, with sorting delegated to SQL. The plan called for the table model as a
   display-only layer; it added no behaviour the column list lacks.
3. **Trigram is eager, not lazy** (D11 above), after the lazy build was measured at 238 ms of
   first-search stall in the browser.

Also measured during the build: the list query originally shipped every creature column and
cost 33 ms p50; trimming it to the drawn columns (the inspector fetches one full record) took
it to 9.9 ms p50.

---

## 2. Measured basis

Probe: this machine, Node 26.13.1, `@sqlite.org/sqlite-wasm` 3.54.1, in-memory DB, the real
`creatures.csv`, `items.csv`, `spells.csv`, `manifest-cd2.csv` (6,993 resources). Reproduce with
`node scripts/bench-fts.mjs`, which reads the DDL out of this file (§4), so the benchmark cannot
drift from the schema. It applies the plan's normalization rules; it skips display-label
materialization and uses a small CSV reader instead of papaparse.

Seven runs of the committed script on this machine; the table reports the observed minimum and
maximum, not one flattering run. The spread is large — this box is noisy — so a later run can fall
a few ms outside these cells; **the script's output is the number that counts**, not this table.

| Step | Observed (7 runs) | Notes |
|---|---:|---|
| Parse 4 CSVs | 89–217 ms | 6,993 rows, quoted fields intact |
| Insert rows (resource + child, incl. `raw_json`) | 937–1,710 ms | prepared statements, one transaction; 46 binds per creature |
| FTS5 index rebuild | 87–177 ms | external-content table |
| Trigram index rebuild | 275–669 ms | deferred in Phase 1 |
| **Total, eager path** | **1,164–2,047 ms** | median 1,341 ms; add the trigram time if it is built |
| Database | 6,397,952 bytes (6.10 MiB) | 8 KiB pages; `raw_json` is the largest single contributor |

| Query | p50 | p95 |
|---|---:|---:|
| Mixed search (names, resref prefixes, 2-char LIKE, `B1-10`) | 0.73–1.17 ms | 4.12–7.86 ms |
| Result count | — | 1.71–4.84 ms |
| Facet top-9 `GROUP BY` | — | 5.35–15.01 ms |
| Sort by HP, 200 rows | — | 5.78–16.47 ms |
| Trigram substring (`ragon`) | — | 1.28–14.08 ms |

The design's 50 ms p95 budget held in every run (worst observed 16.5 ms), with the same
Node-not-browser caveat.

Correctness from the same run: `B1-10` returns `B1-10` and `B1-10M2` (hyphen kept, not stripped);
`Dragon` returns 12 creatures — 6 by name and 6 more because their race is `DRAGON`, with both
rows named exactly `Dragon` (`HDRAGRED`, `HDRAGSIL`) among the name matches; duplicate-name rows
2,219; over-cap fire `125` on 36 rows; `DRAGBLAC` THAC0 raw 253 normalizes to −3.

**Caveat, stated plainly:** the table above is Node and WASM on this machine. The browser figures
are below and are the ones to quote.

**Measured in the browser** (2026-12-01, Chromium via the dev server, the real extraction):
import **3,203.5 ms** total — parse 389.1, insert 2,506.8, index 216.0 — inside the 4,000 ms
budget, with 0 rejected rows and the icon manifest recorded (3,792 read, 0 ingested). Search over
60 fixed queries: **p50 9.9 ms, p95 37.5 ms, max 68.6 ms**; all 20 queries returned their
expected non-zero counts. Insert dominates both measurements, and the first version of the list
query shipped every creature column (33 ms p50) before it was trimmed to the drawn columns.

A second probe confirmed the bundling path: a Vite 5.4 build of a module worker importing the
package with `optimizeDeps.exclude: ['@sqlite.org/sqlite-wasm']` emitted
`assets/sqlite3-<hash>.wasm` (879 KB) and a worker chunk referencing it. Dev-server serving of
that asset is a step-1 gate, not an assumption.

---

## 3. Data flow

```text
folder picker / <input webkitdirectory>
        │  File[] (Chromium: FileSystemFileHandle → getFile())
        ▼
main thread: read each .csv as ArrayBuffer (≤ 8 MB), transfer to worker
        ▼
catalog.worker.ts
  ├─ identify by header contract (D6)
  ├─ papaparse → rows
  ├─ validate + normalize (signed bytes, sentinels, labels, dice, effects)
  ├─ SHA-256 each file; pack digest = sha256(sorted "name\0hash")
  ├─ one transaction: source_pack, import_file, resource, creature/item/spell/animation, import_summary
  ├─ rebuild resource_fts
  └─ lazily rebuild resource_tri on the first zero-result text search
        ▼
query messages ──► rows + total + facets + measured ms
record message ─► one record, inspector fields only
```

The main thread never parses CSV and never runs SQL. The worker never touches the DOM. The
database handle is a module-local variable in the worker; there is exactly one.

---

## 4. Schema (schema_version = 1)

Names are chosen to avoid SQLite keywords (`int_`, `cast_range`, `spell_type`). Column names in
`resource` are the ones FTS5 reads through `content=`.

```sql
PRAGMA journal_mode = OFF;      -- in-memory; no journal to write
PRAGMA synchronous = OFF;
PRAGMA temp_store = MEMORY;

CREATE TABLE source_pack (
  id               TEXT PRIMARY KEY,          -- 'bg2-full' (game + edition, not a path)
  game             TEXT NOT NULL,             -- 'bg2'
  label            TEXT NOT NULL,             -- 'BG2 · full extraction'
  extractor_version TEXT,                     -- NULL until the owner supplies it
  schema_version   INTEGER NOT NULL,
  input_digest     TEXT NOT NULL,             -- sha256 of the input set, computed at import
  imported_at      TEXT NOT NULL              -- ISO 8601
);

CREATE TABLE import_file (
  pack_id      TEXT NOT NULL REFERENCES source_pack(id),
  role         TEXT NOT NULL,                 -- creature|item|spell|animation|icon
  file_name    TEXT NOT NULL,                 -- what the user's file was called
  sha256       TEXT NOT NULL,
  rows_read    INTEGER NOT NULL,
  rows_imported INTEGER NOT NULL,
  rows_rejected INTEGER NOT NULL,
  PRIMARY KEY (pack_id, role)
);

CREATE TABLE resource (
  id          INTEGER PRIMARY KEY,
  pack_id     TEXT NOT NULL REFERENCES source_pack(id),
  kind        TEXT NOT NULL CHECK (kind IN ('creature','item','spell','animation')),
  resref      TEXT NOT NULL COLLATE NOCASE,   -- uppercased at import
  name        TEXT,                           -- NULL = unnamed, never ''
  search_text TEXT NOT NULL DEFAULT '',       -- name + taxonomy labels, weights below
  UNIQUE (pack_id, kind, resref)
);

CREATE TABLE creature (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  xp INTEGER, gold INTEGER,
  hp INTEGER, ac INTEGER, ac_nat INTEGER,
  thac0 INTEGER,                              -- signed-normalized
  attacks INTEGER, attacks_raw INTEGER,       -- attacks NULL when raw = 255
  save_death INTEGER, save_wand INTEGER, save_poly INTEGER,
  save_breath INTEGER, save_spell INTEGER,
  res_fire INTEGER, res_cold INTEGER, res_elec INTEGER, res_acid INTEGER, res_magic INTEGER,
  res_slash INTEGER, res_crush INTEGER, res_pierce INTEGER, res_missile INTEGER,
  level1 INTEGER, level2 INTEGER, level3 INTEGER,
  str INTEGER, dex INTEGER, con INTEGER, int_ INTEGER, wis INTEGER, cha INTEGER,
  morale INTEGER,
  ea TEXT, general TEXT, race TEXT, class TEXT, specific TEXT, gender TEXT,
  alignment TEXT, class_label TEXT, race_label TEXT, alignment_label TEXT,
  kit TEXT, deathvar TEXT, dialog TEXT, script TEXT,
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE item (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  type_code INTEGER, type_label TEXT,         -- label from the ITEMTYPE map, 'Type 24' fallback
  price INTEGER, stack INTEGER, weight INTEGER, enchant INTEGER,
  damage TEXT,                                -- raw packed string, NULL when absent
  damage_dice TEXT,                           -- '1d8+2'
  damage_type INTEGER, damage_thac0 INTEGER, damage_speed INTEGER,
  damage_range INTEGER, damage_attacks INTEGER,
  min_level INTEGER,                          -- always 0 in this extraction; see import_summary
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE spell (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  spell_type INTEGER, type_label TEXT,
  school INTEGER, school_label TEXT,
  spell_level INTEGER, cast_time INTEGER, cast_range INTEGER,
  effect_count INTEGER NOT NULL,
  effects_json TEXT NOT NULL,                 -- [{opcode,p1,p2,dur}]
  has_name INTEGER NOT NULL,
  raw_json TEXT NOT NULL
);

CREATE TABLE animation (
  id INTEGER PRIMARY KEY REFERENCES resource(id),
  frames INTEGER NOT NULL,
  cycles INTEGER NOT NULL,
  source_label TEXT,                          -- exactly what the manifest says, e.g. 'MSNKG1.tis'
  extension_label TEXT,                       -- '.tis'; preserved, never used as a type
  signature TEXT,                             -- NULL until the VM check JSON is attached
  signature_checked_at TEXT
);

CREATE TABLE import_summary (
  pack_id TEXT PRIMARY KEY REFERENCES source_pack(id),
  json TEXT NOT NULL                          -- ImportSummary, §5.4
);

CREATE VIRTUAL TABLE resource_fts USING fts5(
  name, resref, search_text,
  content='resource', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE resource_tri USING fts5(
  resref, name,
  content='resource', content_rowid='id',
  tokenize='trigram'
);

CREATE INDEX resource_kind_name ON resource(kind, name, resref);
CREATE INDEX creature_class ON creature(class);
CREATE INDEX creature_race ON creature(race);
CREATE INDEX creature_hp ON creature(hp);
CREATE INDEX item_type ON item(type_code);
CREATE INDEX item_enchant ON item(enchant);
CREATE INDEX spell_school ON spell(school, spell_level);
CREATE INDEX animation_frames ON animation(frames);

```

Deliberate omissions: no `ref_edge` (Phase 2), no `icon` table (Phase 2, the manifest is only
recorded in `import_file`), no `fts` triggers (the database is built once, in one transaction,
then indexed with `rebuild`; nothing mutates it), and **no `creature_list` view** — the per-kind
SELECT strings in §7.1 are the single list definition, and a view would be a second, staler copy
of the same column list.

---

## 5. Import algorithm

### 5.1 Identify

Parse the first row of every candidate file and match against these contracts, in this order:

| Role | Required columns (subset; extra columns allowed) | Header size on this pack |
|---|---|---:|
| creature | `file,name,hp,ac,ac_nat,thac0,attacks,class,race,alignment,kit` | 44 |
| item | `file,name,type,min_level,price,stack,weight,enchant,damage` | 9 |
| spell | `file,name,type,school,level,cast_time,range,effects` | 8 |
| animation | `resref,source_file,frames,cycles` | 4 |
| icon | `png,resref,kind,source,name,frames,size` | 7 (optional) |

Matching is by **required subset**, not exact header equality: an extractor that adds a column
must not brick the import, and the actual header size is recorded in `import_file` and shown in
Data notes. The five required sets do not overlap, so a real file still matches exactly one role.

- A file matching zero contracts → `not-a-pack` error, listing the header it saw.
- A file matching two contracts, or **two files claiming the same role** → `ambiguous-file` /
  `ambiguous-role` error naming both. `import_file`'s `(pack_id, role)` primary key enforces the
  same rule at the database.
- Missing creature/item/spell/animation → `incomplete-pack` error naming what is missing.
- Icons are recorded in `import_file` but not ingested in Phase 1.
- **Pack identity is not guessed.** When the creature header contains the BG2 required subset
  **including `thac0`** (IWD2 is 3e and has no THAC0), the pack defaults to `bg2-full` / `bg2` /
  `BG2 · full extraction`; otherwise the id is a slug of the picked folder, `game` is `unknown`,
  and that is what the UI shows. A future IWD2 pack cannot inherit the BG2 label by accident, and
  a BG2 extraction that adds a column keeps it.

### 5.2 Read and validate

`papaparse` with `{ header: true, skipEmptyLines: 'greedy', transformHeader: h => h.trim() }`,
no `dynamicTyping` (numbers are converted explicitly so an empty cell stays `null`, not `0`).

Per row: strip the extension from `file`/`resref`, uppercase, require `^[A-Z0-9_-]{1,8}$`.
The hyphen is not optional: **54 item resrefs use it** (`B1-10`, `B1-12M3`), so a stricter
`[A-Z0-9_]` class would drop 54 of 1,990 items and A4 would fail with 1,936. A row failing the
relaxed class is rejected with `{role, line, reason}`; the first 20 are kept for the error panel,
the rest counted. If more than 1% of a role's rows are rejected, the import fails with
`row-rejected` rather than importing a partial pack.

### 5.3 Normalize (`src/catalog/worker/normalize.ts`)

| Rule | Implementation | Evidence |
|---|---|---|
| Signed bytes | `v > 127 ? v - 256 : v` for `thac0` and all nine `res_*` | 10 THAC0 rows; fire: 74×231→−25 and 7×206→−50 (81 true negatives) |
| Over-cap positives | values 101–127 survive normalization; store them, clamp only the bar, label `above cap` | 36 fire rows and 12 electric rows at 125 — **not** signed artifacts |
| Sentinel | `attacks === 255 → NULL`, keep `attacks_raw = 255` | `CHARBASE.CRE` |
| Missing ≠ 0 | empty string → `NULL` for every numeric column | `min_level` is the counter-example, handled by summary |
| Names | empty → `NULL`; `has_name` computed from it | 32/132/250 unnamed |
| Resrefs | uppercase, extension stripped | `AATAQAH.cre` → `AATAQAH` |
| Damage string | regex `^(\d+d\d+(?:[+-]\d+)?)\s+type(\d+)\s+thac0([+-]\d+)\s+spd(\d+)\s+rng(\d+)\s+atk(\d+)` → six columns, raw kept | 737 items have none |
| Effects | split top-level `\d+(...)` blocks → `{opcode,p1,p2,dur}`; count kept even when 0 | 16 spells have none |
| Labels | **Materialized at import** into `type_label`, `school_label`, `class_label`, `race_label`, `alignment_label`; raw IDS values kept beside them. ITEMTYPE 0–12/35/37 and MSCHOOL 0–9 are explicit maps; class/race/alignment use sentinel overrides (`NO_CLASS` → `No class`) plus segment join for multiclass (`FIGHTER_MAGE_THIEF` → `Fighter / Mage / Thief`); anything unmatched shows the raw value. Facet queries return `{value: raw, label, count}` so the filter panel never re-implements this | 110 classes, 64 races, 10 alignments; **564 items (28%) use codes outside the verified ITEMTYPE map** and render `Type 24` |

`min_level` is stored as read (0). It is not converted to NULL, because that would hide a real
zero; `import_summary` records `min_level_all_zero: true` and the UI says "not extracted".

### 5.4 Summarize (one query pass at import, stored in `import_summary`)

```ts
type ImportSummary = {
  pack: { id: string; game: string; label: string; schemaVersion: number;
          inputDigest: string; importedAt: string; extractorVersion: string | null };
  files: { role: string; fileName: string; sha256: string;
           rowsRead: number; rowsImported: number; rowsRejected: number }[];
  counts: Record<'creature' | 'item' | 'spell' | 'animation', number>;
  unnamed: Record<'creature' | 'item' | 'spell', number>;
  duplicateNames: Record<'creature' | 'item' | 'spell', { rows: number; distinct: number }>;
  normalization: { signedThac0Rows: number; signedResistanceRows: number;
                   sentinelAttacksRows: number; acVsNatDifferingRows: number };
  animationTotals: { frames: number; cycles: number };   // 308,319 / 42,119 on this pack
  gaps: { minLevelAllZero: boolean; itemsWithoutDamage: number;
          spellsWithoutEffects: number; animationsWithoutSignature: number;
          itemsWithoutTypeLabel: number };
  timings: { parseMs: number; insertMs: number; indexMs: number; totalMs: number };
};
```

The Data notes panel renders this object. It has no prose counts of its own, so the panel cannot
drift from the data. `inputDigest` is labelled **"input digest (computed in this browser)"**, not
"verified hash" — it identifies the files, it does not confirm the owner's hash claim.

### 5.5 Transaction and index

One transaction for every insert, then `rebuild` for `resource_fts` **and** `resource_tri`, both
inside the measured index phase (see D11 for why the trigram build stopped being lazy). `triReady`
is set once the rebuild returns. The zero-result trigram retry remains as a safety net for a
database built by an older path. Re-import closes the DB and builds a new one; there is no partial
update path to get wrong.

---

## 6. Worker API (`src/catalog/protocol.ts`)

```ts
export type Kind = 'creature' | 'item' | 'spell' | 'animation';

export type QueryRequest = {
  queryId: number;
  kind: Kind;
  text: string;
  filters: { classes?: string[]; races?: string[]; alignments?: string[];
             named?: 'any' | 'named' | 'unnamed';
             itemTypes?: number[]; enchants?: number[];
             spellTypes?: number[]; schools?: number[]; spellLevels?: number[] };
  sort: { key: string; dir: 'asc' | 'desc' };
  offset: number;
  limit: number;
};

export type QueryResponse = {
  queryId: number;
  rows: Record<string, string | number | null>[];
  total: number;
  facets: Record<string, { value: string | number; label: string; count: number }[]>;
  ms: number;                       // worker-side SQL time, performance.now()
};

export type WorkerRequest =
  | { type: 'import'; files: { name: string; bytes: ArrayBuffer }[] }
  | { type: 'query'; request: QueryRequest }
  | { type: 'record'; kind: Kind; resref: string };

export type WorkerResponse =
  | { type: 'progress'; phase: 'parsing' | 'indexing'; done: number; total: number }
  | { type: 'imported'; summary: ImportSummary }
  | { type: 'failed'; error: WorkerError }
  | { type: 'rows'; response: QueryResponse }
  | { type: 'record'; record: {
      resource: Record<string, unknown>;  // only the fields the inspector draws
      nameCount: number;                  // rows of this kind sharing this name (1 when unique)
    } }
  | { type: 'error'; queryId?: number; error: WorkerError };

export type WorkerError = {
  code: 'not-a-pack' | 'ambiguous-file' | 'ambiguous-role' | 'incomplete-pack'
      | 'row-rejected' | 'sqlite' | 'not-imported' | 'bad-request';
  message: string;          // user-facing, no stack
  detail?: string;          // console only
};
```

Contract notes:

- `queryId` is monotonic in the UI; the hook drops any response whose id is not the latest. There
  is no cancel message: every query is single-digit ms [measured], so cancelling would add
  protocol surface for nothing.
- `limit` is clamped to 500 in the worker; `offset` to ≥ 0. Nothing from the UI reaches SQL as
  text except bind parameters.
- The worker refuses `query` before `import` with `not-imported`; the UI cannot show a fake zero.

---

## 7. Query layer

### 7.1 Predicate builder (`src/catalog/worker/query.ts`)

One function builds the `WHERE` and its binds for a kind, with an `omit` parameter for facet
queries:

```ts
buildPredicate(kind, filters, text, { omit?: keyof QueryRequest['filters'] })
  → { where: string; binds: SqlValue[] }
```

- Free text becomes an FTS subquery, not a `LIKE` over rows (§7.2).
- Facet counts exclude that facet's own predicate and keep every other predicate — the same rule
  TanStack documents for faceted row models, implemented once in SQL.
- Sort keys come from an allowlist per kind, e.g. creature: `name`, `resref`, `hp`, `ac`,
  `thac0`, `xp`, `level1`, `attacks`. Values outside the list are replaced by `name`.
- Name sort is `COALESCE(r.name, r.resref) COLLATE NOCASE`, so the 32 unnamed creatures sort
  under their resref (DESIGN.md §7.2) instead of forming a `NULL` pile. Other sorts use
  `ORDER BY <expr> IS NULL, <expr> <dir>`, so a missing value sorts last in both directions.
- Every sort gets a deterministic tiebreak on `resref`.
- `SELECT` lists are fixed strings per kind. No `SELECT *` in the list path. The creature list
  carries both raw and label columns (`c.class AS class_value, c.class_label AS class_label`, same
  for race and alignment), so the table renders labels without re-mapping and filters still bind
  the raw value.

For creatures, facet queries are four `GROUP BY`s in one transaction (class, race, alignment,
named state); items and spells use the same builder with their own facet keys.
Each returns `LIMIT 9` so the UI can show eight and *know* whether "Show all" has anything behind
it; the full list is a second query when expanded. Returning eight would make "Show all" either a
lie or a silent extra round trip.

### 7.2 Search strategy (`src/catalog/worker/search.ts`)

1. Normalize the input: trim, collapse whitespace, strip only `"` and control characters, and
   strip a trailing `.cre/.itm/.spl` so a pasted filename works. **Hyphens stay**: 54 item resrefs
   contain one, and FTS5 treats `-` as a separator only outside quotes.
2. Tokens of ≥ 3 characters are quoted and given a prefix `*`: `"drag"*`, `"B1-10"*`. Quoting
   makes `* ( ) : ^` literal instead of operators; the only character removed is the quote itself,
   which cannot occur in a term we index.
3. Tokens shorter than 3 characters cannot use trigram or prefix meaningfully; they add a
   `LIKE '%x%'` predicate on `name`/`resref` alongside the FTS predicate (measured at 5 ms p95
   for the mixed set).
4. Rank with `bm25(resource_fts, 10.0, 8.0, 1.0)` (name, resref, taxonomy), then pin an exact
   resref first: bind `normalizeResref(text)` when the input is a single token and `''` otherwise,
   and order by `CASE WHEN r.resref = ? THEN 0 ELSE 1 END`. Without that normalization,
   `AATAQAH.CRE` never pins because the bind still carries the extension.
5. If the FTS predicate returns zero rows and the text is ≥ 3 characters, build the trigram index
   (once) and retry with `resource_tri MATCH ?`, binding the **longest token** quoted (`'"ragon"'`).
   The trigram tokenizer matches substrings inside a term, so a multi-token phrase is not the unit.
   No match after that is a real empty state.

Highlighting: Phase 1 returns the matched term positions only if they are free; the design's
brass `<mark>` styling is Phase 2. Do not fake a highlight in Phase 1.

---

## 8. File-by-file changes

### 8.1 Tooling and configuration

| Path | Action | Responsibility | Done when |
|---|---|---|---|
| `package.json` | modify | Remove `sql.js` + `@types/sql.js`; add `@sqlite.org/sqlite-wasm@3.54.1-build1`, `papaparse@5.7.1`, `@types/papaparse`, `tailwindcss@4.3`, `@tailwindcss/vite`, `@fontsource/{archivo,marcellus,ibm-plex-mono}@5.3`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `vitest@5.1`; scripts `test`, `test:bam`, `bench:fts`, `typecheck` | `npm ls` clean; no `sql.js` anywhere |
| `vite.config.ts` | modify | `react()` + `tailwindcss()`; `resolve.alias['@'] = /src`; `optimizeDeps.exclude: ['@sqlite.org/sqlite-wasm']`; `worker.format = 'es'`; `build.target = 'es2022'`; keep port 5173 | dev + build both resolve the wasm |
| `tsconfig.json` | modify | `baseUrl: "."`, `paths: { "@/*": ["./src/*"] }`, `types: ["vite/client"]` | editor resolves `@/…`; `tsc` passes |
| `vitest.config.ts` | add | `environment: 'node'`, include `src/**/*.test.ts` | `npm run test` runs |
| `index.html` | modify | `lang="en"`, title `Raven Workbench`, `meta name="color-scheme" content="dark"`, `theme-color #14110D` | page has no white flash |
| `src/main.tsx` | unchanged | Already imports `./index.css` and mounts `App` | — |
| `src/index.css` | replace | `@import "tailwindcss"; @import "./styles/tokens.css";` plus base layer (background, text, focus ring, scrollbar) | shell renders on ink, not the old `#141414` |
| `src/styles/tokens.css` | add | Palette and type tokens from DESIGN.md §3.1/§3.3; the Tailwind v4 bridge (`@theme inline` mapping `--color-*`, `--font-*`) | one source of colour truth |
| `.gitignore` | unchanged | already ignores `*.db`, `*.sqlite`, `data/`, `*.bam`, `*.tis` | no change needed |
| `README.md` | modify | Phase 1 status, how to load a pack (folder picker), pointer to this plan | run instructions match the app |

**Token bridge note (Tailwind v4).** DESIGN.md §3.2 lists HSL triplets in the shadcn v3 form.
Tailwind 4/shadcn 4 expect complete colour values and an `@theme inline` mapping. The triplets
stay the source of truth; they are wrapped, not re-picked:

```css
:root {
  --background: hsl(34 21% 6%);        /* #14110D */
  --foreground: hsl(42 41% 86%);       /* #E9E0CB */
  --primary: hsl(42 52% 54%);          /* #C6A24C */
  --muted-foreground: hsl(39 15% 55%); /* #9E927C */
  --border: hsl(36 22% 17%);
  --radius: 2px;
}
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  /* …one line per token; no new colours invented here */
}
```

### 8.2 Catalog (data layer)

| Path | Action | Responsibility | Done when |
|---|---|---|---|
| `src/catalog/protocol.ts` | add | §6 types only; imported by both worker and UI | `tsc` sees one contract |
| `src/catalog/client.ts` | add | Worker transport: create/terminate, request ids, response switch, typed errors | one module owns `postMessage` |
| `src/catalog/worker/catalog.worker.ts` | add | Worker entry: init sqlite, message switch, DB lifecycle, `triReady`, error mapping | answers `import` then `query` |
| `src/catalog/worker/schema.ts` | add | `SCHEMA_VERSION`, DDL string from §4, one `createSchema(db)` | unit test asserts every table exists |
| `src/catalog/worker/parse.ts` | add | Header contracts, papaparse, per-row validation; returns `{role, rows, rejected}` | a renamed file still imports; a wrong header is named |
| `src/catalog/worker/import.ts` | add | Transaction only: ids, inserts, FTS rebuild, commit | four roles imported; rejects reported |
| `src/catalog/worker/hash.ts` | add | SHA-256 per file (Web Crypto) and the pack digest over sorted `name\0hash` | digest matches `import_summary` |
| `src/catalog/worker/summary.ts` | add | Builds `ImportSummary`: counts, duplicate names, signed-row counts, gaps, animation totals | Data notes renders it with no literals |
| `src/catalog/worker/normalize.ts` | add | Pure functions: `signedByte`, `optionalInt`, `parseDamage`, `parseEffects`, `normalizeResref` | unit-tested against the trap rows |
| `src/catalog/worker/labels.ts` | add | ITEMTYPE, MSCHOOL, class/race/alignment display maps + unknown fallback | a code with no label renders `Type 24`, never a guess |
| `src/catalog/worker/query.ts` | add | Predicate builder, sort allowlist, list/count/facet SQL | unit-tested SQL + binds |
| `src/catalog/worker/search.ts` | add | Tokenizer, FTS/trigram/LIKE strategy, exact-resref pinning | `drag` and `ragon` behave as measured |
| `src/catalog/perf.ts` | add | Dev-only `window.__catalogPerf.run(n)` over the real query path, guarded by `import.meta.env.DEV` | A6 can run; production bundle has none of it |
| `src/catalog/worker/__fixtures__/mini/` | add | Four tiny CSVs (3 creatures, 2 items, 2 spells, 2 animations) with the exact headers | import test needs no game data |

### 8.3 Browse UI

| Path | Action | Responsibility | Done when |
|---|---|---|---|
| `src/App.tsx` | replace | Top bar + mode tabs (Browse active; other modes render an honest "later milestone" line, no fake screens) + `<BrowseScreen />` | shell at 1440 has no page scroll |
| `src/features/browse/BrowseScreen.tsx` | add | Layout grid, reducer for kind/query/filters/sort/selection, URL sync, query effects; below 1280px the selected record opens as a sheet over the ledger | one owner of screen state; a selection is never fetched without somewhere to show it |
| `src/features/browse/useCatalog.ts` | add | Screen state over `catalog.client`: folder pick, import progress, query with `queryId` guard, timings, error state | no stale response can commit |
| `src/features/browse/TopBar.tsx` | add | Wordmark, tabs, search field (`/`, Esc), pack button → Data notes; ⌘K is not rendered until the palette ships in Phase 2 | search is the only always-visible input |
| `src/features/browse/LibraryRail.tsx` | add | Kinds + real counts from `import_summary`, animations as secondary library | counts are 0 before import |
| `src/features/browse/FilterPanel.tsx` | add | Facet groups from SQL; checkbox rows; top 8 + Show all; Clear | selecting Mage updates other counts, not its own |
| `src/features/browse/ResultTable.tsx` | add | TanStack Table model + Virtual rows, 38/30 px, sticky header, `role="grid"`, `aria-rowcount`, keyboard | 3,195 rows scroll without rendering all |
| `src/features/browse/columns.ts` | add | Column defs per kind from DESIGN.md §7.1, display formatters, width rules; animation columns are resref, frames, cycles, source label | hides Race/XP first at 1180–1439 |
| `src/features/browse/Inspector.tsx` | add | Header, duplicate-name count, creature combat/attributes/saves/resistances; item/spell six-field summary; animation four-field summary (resref, frames, cycles, source label); copy resref | shows `Unnamed` + resref, never a blank; every kind is selectable |
| `src/features/browse/StatusBar.tsx` | add | `N rows · measured ms · FTS5 · pack · Data notes`; `searching…` while in flight | shows `— ms` until a real measurement |
| `src/features/browse/DataNotes.tsx` | add | Popover rendering `ImportSummary`: coverage, input digest, normalization, gaps | every number traces to the import |
| `src/features/browse/EmptyPack.tsx` | add | `No pack loaded`, folder picker, `<input webkitdirectory>` fallback, import errors | a wrong folder produces a named error |
| `src/features/browse/url-state.ts` | add | Round-trip kind, text, facet arrays, sort, selection through `URLSearchParams`; no router | reload restores kind/filters/sort/selection |
| `src/features/browse/format.ts` | add | `—` rules, thousands separators, label casing, duplicate-count copy | 0 renders as 0; absent renders as — |
| `src/components/ui/*` | add (generated) | shadcn `button input tabs checkbox select popover dialog sheet tooltip separator scroll-area slider badge sonner command`, plus the generated `components.json`; if the CLI emits `shadcn/tailwind.css` and `@custom-variant dark`, keep them and put our tokens after | only these are copied in |
| `src/lib/utils.ts` | add (generated) | `cn()` | — |

**Inspector scope, stated to avoid a half-built plate:** Phase 1 has no plate, no tabs, no Raw
tab. The header, duplicate count and sections are real; Phase 2 inserts the plate and tabs above
them. No "coming soon" placeholder is rendered.

### 8.4 Tests

| Path | Action | Covers |
|---|---|---|
| `src/catalog/worker/__tests__/normalize.test.ts` | add | `253 → −3`, `231 → −25`, `125 → 125` (not clamped), `255 attacks → null`, empty → null, `B1-10` survives the resref rule, damage parse, effect parse |
| `src/catalog/worker/__tests__/import.test.ts` | add | header identification (renamed file still imports), ambiguous contract and duplicate role rejected, >1% rejects fails, mini fixture counts, `min_level_all_zero` |
| `src/catalog/worker/__tests__/query.test.ts` | add | predicate binds, facet omit rule, facet rows carry `{value,label,count}`, name sort uses `COALESCE(name,resref)`, sort allowlist fallback, limit clamp |
| `src/features/browse/__tests__/url-state.test.ts` | add | round-trip with repeated params, unknown values dropped |
| `scripts/check-bam-signatures.mjs` | add (done) | read-only BAMC check, §11 |
| `scripts/check-bam-signatures.test.mjs` | add (done) | 9 tests: classification, manifest-label lie, bare-resref no-lie, symlinked file, missing, `--require-bamc`, write-protected tree, non-manifest, `--help` |
| `scripts/bench-fts.mjs` | add (done) | Reproducible ingestion/query benchmark; reads the DDL out of §4 | `node scripts/bench-fts.mjs` reproduces §2 |

No committed end-to-end suite in Phase 1: the design's Playwright smoke becomes a manual pass
through the browser (step 8) and a committed suite in Phase 4. The bench step in DESIGN.md §12's
acceptance is moved to Phase 3, because the bench is Phase 3.

---

## 9. Step order and gates

Each step ends with a gate. Do not start the next step on a red gate.

| Step | Work | Gate |
|---|---|---|
| 0 | Branch `phase-1-browse`; dependencies; Tailwind + shadcn init; tokens; shell only | `npm run build` green; shell renders at 1440 with no page scroll |
| 1 | Worker skeleton: init sqlite, version + FTS5 probe, error mapping | `npm run dev`: worker returns `3.54.1` and `fts5 ok`; `npm run build` emits `sqlite3-*.wasm`; wasm loads in **dev** and in `vite preview` |
| 2 | Schema + normalizers + unit tests | `npm run test` green; every §5.3 rule covered |
| 3 | Import pipeline + folder picker + progress | real pack: 3,195 / 1,990 / 981 / 827 rows, 0 rejected (the 54 hyphenated item resrefs included); timings and digest in `import_summary` |
| 4 | Query layer: predicate, facets, search, sort | `drag` → 12; `ragon` → trigram rows; `B1-10` → 2 items; `AATAQAH.CRE` pins first; p95 measured |
| 5 | Rail + filters + table + status + URL state | select Mage → count changes, other facets keep their counts; reload restores state |
| 6 | Inspector summary + copy + duplicate count | −3 THAC0, −25 fire, `—` attacks, `Unnamed` rows |
| 7 | States + Data notes + keyboard | empty pack, no results, in-flight, error; `/`, ↑/↓, Enter, Esc |
| 8 | Acceptance pass + measurement + screenshots | §10 all green; 1440 and 1024 screenshots for the owner |

Steps 2 and 4 are pure modules and can be written in parallel with 0–1 if the schema is fixed
first. Everything else is sequential.

---

## 10. Acceptance checks

| # | Check | How | Pass condition |
|---|---|---|---|
| A1 | Build | `npm run build` | `tsc` + Vite exit 0; `dist/assets/sqlite3-*.wasm` exists |
| A2 | Unit tests | `npm run test` | all green, including signed-byte, over-cap, sentinel and hyphen-resref rules |
| A3 | BAM check self-test | `npm run test:bam` | 9/9 pass |
| A4 | Import completeness | load `~/Downloads/baldur` | 3,195 creatures, 1,990 items, 981 spells, 827 animations; 0 rejected |
| A5 | Import speed | `import_summary.timings` in Data notes, plus the dev console line from `perf.ts` | total ≤ 4,000 ms in the browser (Node observed 1,164–2,047 ms over seven runs); if higher, record it and batch inserts, do not hide it |
| A6 | Search p95 | dev-only `window.__catalogPerf.run(20)` (`src/catalog/perf.ts`): 8 name tokens, 4 resref prefixes, 4 two-char substrings, 2 full resrefs with extension, 2 hyphen searches — fixed list, not repeated warm calls | each query returns >0 where the fixture says it should; p95 < 50 ms; the displayed value is that measurement, never an estimate |
| A7 | Exact resref | type `AATAQAH.CRE` | AATAQAH is row 1 |
| A8 | Substring fallback | type `ragon` | Dragon rows appear via trigram, one-time index build logged |
| A9 | Facets exclude self | select `MAGE` | Mage count stays the unfiltered Mage count; Class list still shows other classes |
| A10 | Duplicate names | search `Dragon`, select `HDRAGRED` | inspector shows `2 with this name`; `HDRAGSIL` is the other, both appear in the results and are distinguishable by resref |
| A11 | Signed bytes and over-cap | open `DRAGBLAC`, `ELEKUO01`, `EFREETSU` | THAC0 −3 (not 253); fire −25 (not 231); fire 125 stays 125 with the bar clamped and an `above cap` label |
| A12 | Sentinel | open `CHARBASE` | attacks `—` with `invalid sentinel (255)` tooltip; row selectable |
| A13 | Unnamed | filter `Missing name` | 32 creature rows; name cell `Unnamed`, resref primary |
| A14 | No fixtures | `rg -i "EMBRWARD|CHIPFANG|ASHHALO" src/` | no matches |
| A15 | No hard-coded counts | `rg "3,?195|2,?219|308,?319" src/` | no matches; values come from SQL or `import_summary` |
| A16 | Wrong pack | pick a folder without the four CSVs | named error (`not-a-pack` / `incomplete-pack`), no partial import |
| A17 | Layout stability | query while rows are visible; sum `layout-shift` entries (Layout Instability API) | ≈ 0 CLS; previous rows stay at 55% opacity; no full-panel spinner |
| A18 | Keyboard + a11y | `/`, ↑/↓, Home/End, PageUp/PageDown, Esc, Tab | grid is one tab stop; `aria-rowcount` = total; focus ring visible; click or arrows move the pin (rows are not individually focusable, so Enter has no target — see §10.1) |
| A19 | Animations listable | select `Animations`, then a row | 827 rows with resref/frames/cycles/source, sortable by frames; the inspector shows those four fields; no playback or bench |
| A20 | Hyphen resref | type `B1-10` | two items: `B1-10` and `B1-10M2` |
| A21 | Inspector below 1280px | narrow the window under 1280px, then select a row | the record opens in a 400px sheet over the ledger; at 1280px and wider the same record opens in the inline column and no sheet appears |
| A22 | Sheet dismissal | with the sheet open: `Esc`, its × button, a click outside, and `Esc` while the search field has focus | the first three each clear the pin and drop `?sel=` from the URL; the fourth clears the search and leaves the record open |
| A23 | A record that fails to load | open `/?kind=animation&sel=AATAQAH`, then pick the pack | the sheet reads `This record did not load.` above the worker's reason (`No animation named AATAQAH in this pack.`); it never claims that no row is selected |

### 10.1 Running this pass yourself

A1–A3 need no browser:

```sh
npm run typecheck && npm run build   # A1, plus dist/assets/sqlite3-*.wasm
npm test                             # A2, 45 tests (the real-extraction test runs when ~/Downloads/baldur exists)
npm run test:bam                     # A3, 9/9 on fixtures
```

A14 and A15 are greps over `src/`; both come back empty:

```sh
rg -i "EMBRWARD|CHIPFANG|ASHHALO" src/
rg "3,?195|2,?219|308,?319" src/
```

Everything else is in the app. One pass, in this order:

1. `npm run dev`, open <http://127.0.0.1:5173/>.
2. **Choose folder** and pick the directory holding `creatures.csv`, `items.csv`, `spells.csv` and
   `manifest-cd2.csv` (`~/Downloads/baldur` on this machine). About 3 s, then `3,195 creatures`
   in the toolbar and `3,195 rows · <n> ms · FTS5 · BG2 · full extraction` in the status bar. The
   rail abbreviates (`3.2k`, `2k`); the toolbar, status bar and Data notes carry the exact counts.
   A4 is the exact set: 3,195 / 1,990 / 981 / 827, and 0 rejected under Files in Data notes.
3. **Data notes** is A5: Timings shows parse / insert / index / total measured in this browser —
   the budget is 4,000 ms total and the build measured 3,203.5 ms. The digest is labelled
   *computed in this browser*: it identifies the files, it is not the extractor's hash claim.
4. A7 — type `AATAQAH.CRE`. One row: `Aataqah` over `AATAQAH`.
5. A8 — type `ragon`. Six rows whose name or resref contains it (`Dragon` HDRAGRED and HDRAGSIL,
   `Fairy Dragon` FAMFAIR). A prefix match cannot find these; the trigram path does.
6. A9 — clear the search, tick **Mage** under Class. The header reads 332 and the Class facet
   still reads `Innocent 607 · Fighter 574 · Mage 332 · Thief 200 · Cleric 151 …`: a facet
   excludes only its own predicate. Untick it.
7. A10 — search `Dragon` and select `HDRAGRED`. The panel shows `2 with this name`; `HDRAGSIL` is
   the other row and both are told apart by resref.
8. A11 — `DRAGBLAC` → THAC0 `-3` (byte 253); `ELEKUO01` → Fire `-25` (byte 231); `EFREETSU` →
   Fire `+125` with the bar clamped and `ABOVE CAP` beside it. 125 is over cap, not a signed
   artifact.
9. A12 — `CHARBASE` → Attacks `—` and the note `invalid sentinel (255)`.
10. A13 — clear the search, tick **Missing name** under Name. 32 rows, name cell `Unnamed` in
    italic, resref underneath.
11. A18 — press `/` (search takes focus), `Esc` (clears it), select a row, then `↑`/`↓`,
    `Home`/`End`, `PageUp`/`PageDown`: the pin moves and the panel follows. `Tab` reaches the grid
    once and `aria-rowcount` equals the header count.
12. A19 — clear the search, select **Animations**. 827 rows; `MSNKG1 945 54 MSNKG1.tis` with the
    table's `Manifest row — signature unverified`. Its panel shows Frames / Cycles / Source /
    Extension and `Not verified` under Signature.
13. A20 — select **Items**, type `B1-10`. Exactly two rows: `B1-10` and `B1-10M2`.
14. A21 — below 1280px wide, select a row. The panel is a 400px sheet over the ledger and fills
    in within about half a second; at 1280px and wider the same record is a third column and no
    sheet appears.
15. A22 — with the sheet open: `Esc`; reopen and use the ×; reopen and click outside. Each clears
    the pin and `?sel=` from the URL. With focus in the search field, `Esc` clears the search and
    leaves the record open.
16. A23 — the failure path. Open `/?kind=animation&sel=AATAQAH` (a creature resref under the
    animation kind) and pick the pack. The sheet reads `This record did not load.` and
    `No animation named AATAQAH in this pack.`
17. A16 — **Reload pack** and pick a folder with none of the four CSVs (an empty directory is
    simplest). The import is refused with a named error (`not-a-pack` / `incomplete-pack`) and no
    partial pack is shown.

Two traps for a tester. Switching kinds keeps the search text, so an animation query inheriting
`EFREETSU` legitimately shows 0 rows — clear the field first. And a new search that happens to
return the same number of rows leaves the previous rows on screen for a moment; wait for the row
text itself to change, not just the count.

**Last run.** 2026-12-01, Chromium, 780×942 and 1024×768, against the real extraction, after the
inspector sheet and the record-failure state landed: steps 4–16 (A4, A7–A13, A19–A22) measured
directly, A1–A3 green the same day, A14/A15 clean, A5/A6 from the build measurement in §2. A16 and
A17 were not re-run in this pass — A16 was last exercised while the importer was built and A17 was
last measured in the browser at build time.

**What Phase 1 does not prove:** the BAMC signatures until the owner runs §11 (and the animation
inspector says `Not verified` until that result exists); anything about
IWD2 (no pack); persistence (reload requires re-picking the folder); item/spell inspector depth
and plates (Phase 2). A5 and A6 were measured in the browser — the numbers are in §2, from one
machine, and the trigram index is now built during import because the lazy version stalled search.

---

## 11. Read-only VM check for the BAMC signatures

### 11.1 Why

DESIGN.md §0 says the 827 manifest rows are BAMs and that the extractor's `.tis` label is wrong.
That conclusion currently rests on the manifest's shape (frames + cycles) and the owner's
correction, not on a byte. The BAM/frame files are on the VM, not in this folder. The check reads
12 bytes per file and reports what the signatures say.

### 11.2 What exists

`scripts/check-bam-signatures.mjs` — Node, no dependencies, no install:

- walks `--root` following file and directory symlinks (with a visited-realpath guard), indexes
  files by uppercased basename **stem**, so `MSNKG1.tis` matches the real file whatever its name;
- opens each matched file and reads **12 bytes only**: `BAMC` + `V1  ` + u32 uncompressed length,
  or `BAM ` + `V1  `; anything else is `other` with a printable preview;
- compares **two different labels**: the manifest's `source_file` extension (`manifestLabelLies`)
  and the disk extension (`diskExtensionMismatches`). On a correctly named `MSNKG1.BAM` with a
  manifest that says `.tis`, the disk count is 0 and the manifest count is 1 — which is the bug;
- reports: manifest rows, files scanned, symlinks followed, resolved/missing, BAMC/BAM/other,
  manifest-label lies, disk mismatches, version mismatches, implausible headers, duplicate stems;
- `--json` for a machine report, `--require-bamc` to fail on an uncompressed `BAM `;
- exit 0 only when every row resolved to a valid BAM/BAMC; 1 on failures; 2 on bad input.

Read-only is structural, not a promise: the filesystem calls are `readFileSync` (the manifest),
`readdirSync` and `lstatSync`/`statSync`/`realpathSync` (the walk), and `openSync`/`readSync`
(12 bytes at offset 0)/`closeSync` (the headers). No write, rename, unlink or temp file.

`scripts/check-bam-signatures.test.mjs` proves it on fixtures: a `.tis` file containing `BAMC`, a
plain `BAM `, a fake, a **disk `.BAM` with a manifest `.tis`** (the label-lie case), a symlinked
file, a missing manifest row, `--require-bamc` rejection, a non-manifest header, `--help`, and a
run over a `chmod 555` tree whose file listing is compared before and after.
**Result: 9/9 pass.**

### 11.3 How the owner runs it

From the repo (if the pack is reachable from this machine):

```bash
node scripts/check-bam-signatures.mjs \
  --manifest ~/Downloads/baldur/manifest-cd2.csv \
  --root /path/to/bams \
  --json > /tmp/bam-signatures.json
```

On the VM, without copying anything to disk there:

```bash
ssh ravenserve 'node --input-type=module - --manifest /path/manifest-cd2.csv --root /path/bams --json' \
  < scripts/check-bam-signatures.mjs
```

(Verified locally that `node --input-type=module - --manifest …` receives its arguments correctly
with the script on stdin.)

If the VM has no Node, a spot check of one file is enough to falsify the `.tis` label:

```bash
head -c 4 /path/bams/MSNKG1.tis | od -An -c
```

### 11.4 Reading the result

| Outcome | Meaning for the design |
|---|---|
| `BAMC 827, manifest labels disagree 827` | The correction is proven at file level: every entry is a compressed BAM and every manifest label is wrong. §0 stands unchanged. (Disk extensions may read `.bam`, `.tis` or nothing; that column is reported separately.) |
| `BAMC n, BAM m` (n + m = 827) | Still BAMs, mixed compression. Keep both signatures in the bench; do not claim all are compressed. |
| `other k > 0` or `missing k > 0` | The manifest and the file set disagree. Stop before the bench; report the k rows. |
| all `BAM ` | The owner's "BAMC" wording is wrong but the BAM conclusion holds; correct DESIGN.md §0 again. |

The JSON can later be attached to `animation.signature` (Phase 3) so the bench can label each row
with its real header. Phase 1 stores `signature = NULL` and `animationsWithoutSignature = 827`;
that is the honest state until this check runs.

### 11.5 Limitations

I could not run it against the VM from here: the tailnet lists `ravenserve` as reachable, but SSH
refused `sirboydimus`, `root` and `jason` with `Permission denied (publickey,password)`. No key is
configured for this machine. The script and its tests are verified locally; the 827-file result is
**not verified** and this plan does not claim it. If the owner prefers, paste the 12-byte hex of
one file and the conclusion can be checked from that alone.

---

## 12. Risks and rollbacks

| Risk | Likelihood | Mitigation | Rollback |
|---|---|---|---|
| Dev server serves `sqlite3.wasm` with the wrong MIME or path | Medium | Step 1 gate checks dev **and** preview; if it fails, copy `sqlite3.wasm` to `public/` and pass `locateFile: () => '/sqlite3.wasm'` | Same branch, config-only change |
| shadcn 4 CLI scaffolds for React 19 / breaks React 18 | Low | Init on a clean branch; `npm run build` immediately after init, before any Browse code | Pin CLI to the last 3.x, or hand-copy the 10 primitives |
| Browser import slower than 4 s | Medium | Node observed 1,164–2,047 ms with 46 binds per creature; `resource_tri` already lazy; batch inserts into multi-row `VALUES` if the gate is missed; show real progress, never a fake bar | None needed; it is a measured, visible state |
| A future pack changes a header | Low | Header contract fails loudly with the header it saw; `import_summary` is derived, not asserted against literals | Add a contract version; do not loosen the check |
| CSV parser disagreement on quoted fields | Low | A4 asserts exact row counts and 0 rejects; unit test with a quoted comma | Swap in the 25-line parser already proved on these files |
| The VM check contradicts §0 | Low but important | §11.4 defines what to change before the bench is built | Correct the brief; do not rationalize |
| File System Access API unavailable (Firefox/Safari) | Medium | `<input type="file" webkitdirectory multiple>` fallback; same worker path | — |
| Package logs SQL traces in dev | Low | Cosmetic; do not add a console filter that hides real errors | — |

---

## 13. Open questions for Phase 1

1. **BAMC signatures.** Run §11; the answer changes wording in DESIGN.md §0 and the bench's
   labelling, not the Phase 1 code.
2. **Spell school 9.** Phase 1 labels it `Generalist` per MSCHOOL order and notes the assumption
   in Data notes; 10 spells are affected.
3. **Extractor version.** `source_pack.extractor_version` stays `NULL` unless the owner supplies
   it; the column exists so the field does not have to be invented later.
4. **Item type 0x24–0x26.** No label is invented; those rows render `Type 36` etc. until the
   ITEMTYPE table version is confirmed.
5. **Persistence.** Phase 1 re-imports per session. If that is unacceptable for daily use, move
   the OPFS work from Phase 4 into Phase 1.5 (it costs COOP/COEP headers and a cache-invalidation
   story; the design already flags this).

---

## Appendix A — what changed in DESIGN.md because of this plan

- §0 row 2 now links to the checker; the claim remains owner-supplied until §11 runs.
- §0 numeric traps now separate the 81 true signed negatives from the 36 over-cap `125` values.
- Hyphenated item resrefs (`B1-10`, 54 rows) are explicitly in the plan's identifier rule and tests.
- The BAMC check now compares the manifest's `source_file` label to the signature, not just the
  disk extension, so the `.tis` claim is actually testable.
- §0 adds that the mockup's three record resrefs are invented fixtures.
- §3.2 gains the Tailwind v4 token-bridge note (values unchanged).
- §12 Phase 1 now points here, and its acceptance line no longer includes the bench.
