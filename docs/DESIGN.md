# Browse Mode — Design Brief

**Status:** design only. No application code. Build after Jason approves.
**Mockup:** [`docs/design/browse.html`](./design/browse.html) — static prototype; record rows are fixtures; the animation table is an 8-row sample of real manifest counts with placeholder frames. Its filter is client-side JS and the status says `FTS5 planned`; FTS5 is the production engine specified here, not something the mockup runs. The three record resrefs are **invented**: `EMBRWARD.CRE`, `CHIPFANG.ITM` and `ASHHALO.SPL` do not exist in the CSVs (checked 2026-12-01). Only `MDGU1SAE` is a real manifest row. Do not carry any of them into the app.
**Plan:** [`PHASE-1.md`](./PHASE-1.md) — file-by-file Phase 1 build, schema, worker protocol, acceptance checks, and the read-only BAMC check.

**Screens (1440×900):** [records](./design/browse-desktop.png) · [items](./design/browse-items.png) · [spells](./design/browse-spells.png) · [animation bench](./design/browse-bench.png).
**Spec:** [`ARCHITECTURE.md`](./ARCHITECTURE.md) · **Research:** [`RESEARCH.md`](./RESEARCH.md)
**Data:** `~/Downloads/baldur/` (local only, never committed).

---

## 0. Corrections and data audit (read this first)

Two facts in the original brief were wrong. Jason corrected them on 2026-11-30; this brief uses
the corrections everywhere, and the mockup does not repeat the stale labels.

| # | Correction | What I verified |
|---|---|---|
| 1 | **Coverage is complete BG2**, not "CD1 + CD2 partial". CD1, CD2, CD3, CD4 and Throne of Bhaal are done and hash-verified. | The README's "Coverage so far" / "Still to come" section is stale by Jason's account, so I removed every coverage claim that came from it. The CSV row counts are consistent with a full extraction: 3,195 creatures, 1,990 items, 981 spells. **No hash or coverage manifest exists in `~/Downloads/baldur/`**, so "hash-verified" is owner-supplied, not re-checked here. The UI therefore shows the pack as `BG2 · full extraction` and the source hash as *not supplied* rather than inventing a digest. |
| 2 | **The 827 manifest entries are BAMs**, not `.tis`. The extractor's type map mislabels the extension; signatures are ground truth. | The manifest's shape is BAM-shaped: every row has `frames` and `cycles`, and cycles range 1–80 (top values 54 and 63). A TIS tileset has no cycle count. The README calls them "827 BAMs". **I could not read a `BAMC` signature here**: the BAM/frame files are on the VM, not in this folder, and no manifest row's `source_file` exists locally. [`scripts/check-bam-signatures.mjs`](../scripts/check-bam-signatures.mjs) reads 12 bytes per file, matches by resref regardless of extension, and reports `BAMC` / `BAM ` / other; it is read-only and its fixture tests pass, but **it has not been run against the 827 files** (SSH to the VM refused this machine). So the BAM conclusion still rests on the manifest's shape and Jason's correction, and the UI never uses `.tis` as a type label; the Data notes mention the extension only to explain the extractor bug. |

**Other README claims re-checked, not trusted:**

- **Frame total.** README says 291,051 PNG frames. The manifest's `frames` column sums to
  **308,319** (827 rows, 9–945 frames per entry). The UI uses the manifest sum and calls it a
  manifest count.
- **Icons.** README says 3,891 PNGs. Disk has **3,891 PNGs**; the icon manifest has **3,792 data
  rows**. README says icons include "creature stills"; the manifest has **no `creature` kind** —
  only 2,096 item-inventory, 1,357 item-description, 335 spell and 4 spellbook rows. Creature
  plates therefore cannot assume a portrait.
- **"CD1" labels.** The icon folder and `manifest-cd2.csv` names are historical. With a complete
  extraction, folder names are not coverage evidence, and the design does not surface them.
- **Extensions.** `manifest-cd2.csv` proves an extension can lie. The import pipeline must sniff
  signatures (BAMC, ITM, SPL, CRE, PNG) and store the sniffed type; the UI never branches on a
  filename suffix.

### What the files actually contain

| Dataset | Rows | Fields | What is missing or misleading |
|---|---:|---|---|
| `creatures.csv` | 3,195 | 44 columns: file, name, XP/gold, HP/AC/THAC0/attacks, five saves, nine resistances, three levels, six attributes, morale, IDS taxonomy, kit, deathvar, dialog, script | 32 unnamed; **2,219 rows share a non-empty name** (1,415 distinct non-empty names; 1,416 values including empty); no game column; no animation ID; no inventory links; `kit` is a hex bitfield, not a kit name |
| `items.csv` | 1,990 | file, name, type, min_level, price, stack, weight, enchant, damage | 132 unnamed; 763 rows share a non-empty name (1,262 distinct non-empty); **`min_level` is 0 for every row** (not extracted); 737 rows have no damage string; `type` is a numeric code (ITEMTYPE.IDS) |
| `spells.csv` | 981 | file, name, type, school, level, cast_time, range, effects | 250 unnamed; 414 rows share a non-empty name (450 distinct non-empty); 16 rows have no effects; 4,504 effect blocks total; opcode names are not in the CSV |
| `manifest-cd2.csv` | 827 | resref, source_file, frames, cycles | 308,319 frames, 42,119 cycles; extension label wrong (BAM); no fps, no direction/action semantics, no palette; frames live on the VM |
| `icons/manifest.csv` | 3,792 | png, resref, kind, source, name, frames, size | Item icons cover 1,112 of 1,990 items; spell icons 332 of 981; no creature stills |

**Numeric traps found in the CSV (test these in the importer):**

- **Signed bytes read as unsigned.** THAC0 > 127 on 10 rows (253 = −3). Fire resistance > 100 on
  117 rows, but that total hides two populations: **81 are true int8 negatives** (74 at 231 = −25,
  7 at 206 = −50) and **36 are 125** — a positive over-cap value, not an artifact. Cold 3 rows at
  156 (= −100); electric 5 at 156/128, missile 3 at 156/208/127. A naive table would sort a
  fire-vulnerable creature as "231% resistant" and an over-cap one as "125%". Normalize only
  `> 127` at import, keep the raw byte for the Raw tab, and treat a surviving 101–127 as over-cap:
  clamp the bar to ±100, print the number, and label it.
- **Sentinel values.** One creature has `attacks = 255`; render it as `—`, not 255. Saves are
  0–20; do not treat 0 as missing without evidence.
- **AC vs natural AC** differ on 67 rows. Show AC, with natural AC as secondary when different.
- **Item `type`** needs the ITEMTYPE.IDS table (verified: 0 books/misc, 1 amulets, 2 armor,
  3 belts, 4 boots, 5 arrows, 6 bracers, 7 helms, 8 keys, 9 potions, 10 rings, 11 scrolls,
  12 shields, … 35 wands, 37 broken). Label mapping belongs in the import, not the component.
- **Spell `school`** maps by MSCHOOL.2DA row order: 0 None, 1 Abjuration, 2 Conjuration,
  3 Divination, 4 Enchantment, 5 Illusion, 6 Invocation, 7 Necromancy, 8 Alteration,
  9 Generalist. Spell `type`: 0 special, 1 wizard, 2 priest, 3 psionic, 4 innate (matches the
  README's counts).
- **Names are not identifiers.** **2,219 of 3,195 creature rows (69%)** share a non-empty name with
  another row; only 1,415 non-empty names exist. Every table row shows the resref; every inspector
  header shows it; search matches it.

---

## 1. Design read

| Dial | Value | Why |
|---|---:|---|
| Visual variance | 6 | One strong idea (the specimen plate), everything else quiet. |
| Motion | 3 | State changes only; no entrance animations, no ambient motion. |
| Information density | 8 | A designer's tool: 38px rows, three panes, keyboard-first. |
| Asset dependence | 2 | Almost no art. Plates are generated from data. |
| Brand fidelity | 2 | New product; no existing identity to preserve. |

**Artifact:** desktop data workbench (1440×900 primary), one Browse screen plus the animation
bench and responsive states.
**Audience:** Jason and collaborators designing an original IE-like game; long sessions, repeated
lookups, stat comparison.
**Job:** find a record in seconds, understand it without opening another tool, and see what the
extraction does and does not know.
**Temperature:** quiet, exact, a little arcane. A scholar's instrument, not a game menu.

---

## 2. Concept: The Cabinet

Browse is a **specimen cabinet**: three drawers of records on the left, a ledger of results in the
middle, a pinned specimen plate on the right, and an animation bench for the 827 BAMs. The visual
language comes from the material — 8-character resrefs, IDS taxonomies, THAC0, saves, opcodes —
not from faux parchment or game chrome.

**What makes it not a template:**

1. **The plate is generated from the record.** A creature gets a six-spoke attribute rose; a spell
   gets a deterministic sigil from its school and level; an item gets its damage die (or enchantment)
   set as a display numeral. No stock art, no portrait slot pretending to be filled. The plate is
   information, not decoration.
2. **Resrefs are first-class.** The extraction has 2,219 creature rows that share a non-empty name
   with another row; a name-only UI lies. The ledger always shows the resref beneath the name, in
   mono, and the inspector leads with it.
3. **Absence is visible.** "Not extracted", "unnamed", and "no icon" are designed states, not
   blanks. A Data notes panel lists the extraction's known gaps.
4. **Hairlines, not cards.** Panels are separated by 1px rules; only overlays get a shadow. No
   rounded-card kit, no gradient washes, no glow.
5. **One brass accent.** Brass marks selection, focus and the active plate. Verdigris is reserved
   for positive/arcane data; ember only for hostile/destructive values.

**Not this:** parchment texture, gold bevels, fantasy display fonts, glowing runes, a masonry
background, or a "Baldur's Gate UI" recreation. The subject is the data, not nostalgia.

---

## 3. Tokens

### 3.1 Color

Warm ink and brass, derived from the material's own palette rather than a neutral gray dark theme.

| Token | Hex | Role | Contrast |
|---|---|---|---:|
| `--ink` | `#14110D` | page background | — |
| `--cabinet` | `#1C1710` | panels, rail, inspector | — |
| `--raised` | `#241E15` | hover, selected row, inputs | — |
| `--bone` | `#E9E0CB` | primary text | 14.33:1 on ink |
| `--muted` | `#9E927C` | secondary text, labels | 6.15:1 on ink |
| `--brass` | `#C6A24C` | selection, focus, active mark | 7.77:1 on ink |
| `--verdigris` | `#5F9A8B` | positive, arcane, resolved | 5.81:1 on ink |
| `--ember` | `#CC6644` | hostile, destructive, negative | 4.98:1 on ink |
| `--line` | `#352D22` | hairlines | decorative |
| `--line-strong` | `#6A5A42` | input borders, resize handles | non-text |

Rules: brass is never a large fill; it is a 2px rule, a 1px ring, a numeral, or a dot. Ember text
only at ≥13px or bold; bar fills may use the darker `#B5563C` with a bone label. Color never
carries meaning alone — every resistance bar has its number, every state has a label.

Contrast is checked on the surface each token actually lands on: `--muted` is 6.15:1 on ink,
5.81:1 on cabinet and **5.39:1 on raised**, where selected-row resrefs sit. Resrefs and 9px
status text use `--muted`; there is no dimmer gray for data text. Ember is not used for text
below 13px.

### 3.2 shadcn/ui mapping

shadcn/ui is not installed in this repo yet. Add it on a branch and override its default zinc dark
theme with these HSL variables in `src/index.css`; do not edit generated component internals.

```css
:root {
  --background: 34 21% 6%;        /* #14110D */
  --foreground: 42 41% 86%;       /* #E9E0CB */
  --card: 35 27% 9%;              /* #1C1710 */
  --card-foreground: 42 41% 86%;
  --popover: 35 27% 10%;
  --popover-foreground: 42 41% 86%;
  --primary: 42 52% 54%;          /* #C6A24C */
  --primary-foreground: 34 30% 7%;
  --secondary: 165 24% 49%;       /* #5F9A8B */
  --secondary-foreground: 34 30% 7%;
  --muted: 36 22% 17%;            /* #352D22 */
  --muted-foreground: 39 15% 55%; /* #9E927C */
  --accent: 36 26% 11%;           /* #241E15 */
  --accent-foreground: 42 41% 86%;
  --destructive: 15 57% 53%;      /* #CC6644 */
  --destructive-foreground: 34 30% 7%;
  --border: 36 22% 17%;
  --input: 36 18% 24%;
  --ring: 42 52% 54%;
  --radius: 2px;
}
```

**Tailwind 4 bridge (added 2026-12-01).** The triplets above are shadcn v3 syntax. The current install path (Tailwind 4.3 + shadcn 4.23) wants complete values, so they are wrapped — `--background: hsl(34 21% 6%)` — and exposed through `@theme inline` (`--color-background: var(--background)`). The values do not change; see `PHASE-1.md` §8.1.

Use `rounded-sm` (2px) for inputs/buttons, no radius on panels, rows or table cells, and
`rounded-md` (4px) only for dialogs/popovers. Do not add shadows to cards; use `border-border`.
The table is custom (TanStack), not shadcn `Table`, because it is virtualized.

### 3.3 Type

| Role | Face | Sizes / weights | Use |
|---|---|---|---|
| Display | **Marcellus** 400 | 26/1.15, 40/1.0 | record names, plate numerals. A lapidary Roman serif; not a fantasy face. |
| UI | **Archivo** 400/500/600 | 13/1.45 body, 12 table, 11 labels, 20 section | navigation, labels, buttons, table headers. A grotesque with tight apertures. Not Inter. |
| Data | **IBM Plex Mono** 400/500 | 10 status, 11 resref, 12 numeric | resrefs, numbers, opcodes, raw rows. |

Load locally with `@fontsource/archivo`, `@fontsource/marcellus`, `@fontsource/ibm-plex-mono`
(no runtime CDN). Numerics use `font-variant-numeric: tabular-nums`. Sentence case for headlines
and row copy. Uppercase is reserved for 8–10px instrument labels (field names, `PLATE`, `LIBRARY`)
and data tokens (resrefs, IDS values); there is no 11px+ tracked eyebrow above a headline. Line
length in the inspector is capped at 62ch.

### 3.4 Space, shape, motion

- 4px base. Rail 232px; inspector 400px (resizable 360–520); top bar 56px; table header 32px;
  row 38px (comfortable), 30px compact; status 28px; animation bench stage flexible.
- Borders 1px. Focus: 1px brass ring plus 2px offset; selection: 2px brass inset rule at the row's
  left edge (functional, not a decorative card accent).
- Motion: 120ms `cubic-bezier(.2,.7,.3,1)` for drawers/popovers; 160ms plate stroke draw when the
  selection changes. Respect `prefers-reduced-motion` (no draw, instant swap). No page-load
  choreography, no row entrance animations.
- Icons: Lucide at 14–16px, 1.5px stroke. No emoji.

---

## 4. Layout

### 4.1 Desktop (≥1180px)

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐ 56
│ Raven Workbench   Browse Connect Compare Author Play   [ / search…            ]  BG2 ▾ │
├──────────────┬───────────────────────────────────────────────────┬───────────────────┤
│ LIBRARY      │ 3,195 creatures · — ms               Sort ▾  ▤     │ CREATURE          │
│ Creatures 3k │ ┌───────────────────────────────────────────────┐ │ Ember Warden      │
│ Items    2k  │ │ Name            Class   Race  Lvl  HP  AC …   │ │ EMBRWARD.CRE  ⧉   │
│ Spells   981 │ │ ───────────────────────────────────────────── │ │ ┌─ plate ───────┐ │
│ Animations827│ │ Ember Warden    Fighter Human   9  88   2 …   │ │ │ attribute rose│ │
│ ─────────────│ │ EMBRWARD.CRE                                  │ │ └───────────────┘ │
│ FILTERS      │ │ Saltbound …     Fighter Human   4  32   8 …   │ │ Summary Refs Raw  │
│ Class        │ │ …                                             │ │ Combat            │
│  Fighter 574 │ │                                               │ │ HP 88  AC 2       │
│  Mage    332 │ │                                               │ │ THAC0 11  Atk 2   │
│ Race         │ │                                               │ │ Resistances       │
│  Human 1546  │ │                                               │ │ Fire ▓▓▓▒▒ -25    │
│ …            │ └───────────────────────────────────────────────┘ │ …                 │
├──────────────┴───────────────────────────────────────────────────┴───────────────────┤
│ 3,195 rows · FTS5 · BG2 full extraction                          Data notes          │ 28
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Search** lives in the top bar, immediately right of the mode tabs, 380–480px wide. It is the
  only always-visible input. `/` focuses it; `Esc` clears and blurs; `⌘K` opens the global palette.
- **Library** is the first rail block: three primary kinds with counts, then a hairline and
  `Animations 827` as a secondary, manifest-only library. IWD2 is not a kind; it is a source-pack
  option and is disabled until a pack is imported.
- **Filters** follow, scoped to the active kind. Facet counts come from SQL, not from the visible
  page.
- **Ledger** occupies the center. The toolbar above it carries the result count, active filter
  chips, sort, density and column controls. The table scrolls; the toolbar and header do not.
- **Inspector** is fixed at the right, 400px, independently scrollable. It updates on selection,
  never on hover. It can be resized by a 4px handle; the width persists per session.
- **Status** is the provenance line: row count, last query time, engine, source pack, and a
  `Data notes` button. It is not decorative.

Scroll ownership: the page itself never scrolls at ≥1180px. The ledger body and the inspector body
are the only scroll containers. The rail scrolls only if filters exceed its height.

### 4.2 Responsive

| Width | Behavior |
|---|---|
| 1180–1439 | Inspector 360px; rail 216px; search 320px; table hides `Race` and `XP` first. |
| 1024–1179 | Inspector becomes an overlay `Sheet` (400px) opened by selecting a row; rail collapses to a 56px icon rail with counts on hover; search 280px. |
| 768–1023 | Single column: mode tabs scroll horizontally; search full-width under the bar; kind strip becomes a horizontal segmented control; filters open in a `Sheet`; the table shows Name, HP, AC, THAC0 only; inspector is a full-height `Sheet`. |
| <768 | Table becomes a two-line list (name + resref, then four key stats); inspector is a `Sheet`; animation bench stacks stage over controls; frame strip scrolls horizontally. |

**Prototype scope.** The static file implements the ≥1440 desktop, the 1180–1439 column trim, the
1024–1179 five-column creature table with 280px search, the <1024 four-column creature table, and
the ≤1179 sheet path (kind strip, filters sheet, inspector sheet, stacked bench). The 1024–1179
icon rail, full-width mobile search, <768 two-line list, the extra v1 filter groups, sort/column
menus, background toggle and virtualized 945-frame strip are specified for the build, not
simulated. Also specified but not simulated: facet top-8/Show all and collapse, the Clear all chip,
the explicit Back to records action, frame keyboard transport (arrows/Home/End) and drag-scrub,
and the 8× zoom option, the resizable inspector, table keyboard
Home/End/PageUp/PageDown/Enter/⌘C, URL sort state, the query-in-flight/`searching…` state, and
preview-fps persistence. The animation bench is desktop-first; below 1180 it stacks the stage over
the controls in the sheet path.

---

## 5. Browse screen anatomy

### 5.1 Top bar

Height 56px, `--ink`, 1px bottom rule. Left: wordmark `Raven` in Marcellus 18px + `Workbench` in
Archivo 12px muted, separated by 8px. Mode tabs in Archivo 12px, 28px tall, 12px gap; active
`Browse` gets a 2px brass underline inset 8px from each side. Right: search field, then source-pack
button (`BG2 · full`) with a 6px verdigris dot, then a 28px icon button for Data notes. The pack
button opens the Data notes popover at Coverage, which lists `BG2 full extraction · CD1–4 + ToB`,
`Source hash: not supplied`, `Rows: 3,195 / 1,990 / 981`, and the disabled `IWD2` pack.

### 5.2 Search field

34px tall, `--cabinet` fill, 1px `--line-strong`, 2px radius, 14px magnifier at 12px inset.
Placeholder: `Search creatures by name or resref`. Right side: `/` and a clickable `⌘K` keycap. On
focus, border brass and a 1px ring at 2px offset. When a query is active, a 14px clear button
replaces `/`; `⌘K` stays available.

### 5.3 Library rail

Section label `Library` in Archivo 11px muted, 8px top padding. Rows 40px:
icon 16px, label Archivo 13px, count IBM Plex Mono 11px muted right-aligned. Active row:
`--raised` fill, bone label, brass 4px square at the right edge (not a left border). The
`Animations` row sits below a 1px rule and carries a small `BAM` tag in mono 9px (title:
`manifest-only`), because its rows come from `manifest-cd2.csv`, not from a full animation table.

Kind icons are original 16px geometric marks: creature = hexagon with a center dot; item = diamond;
spell = four-point star; animation = play triangle inside a bracket.

### 5.4 Filters

Header `Filters` with a `Clear` text button on the right (only when active). Each facet group:
label 11px muted, 8px gap, rows 30px. Row: 14px checkbox (2px radius), label 12px, count mono 10px
muted. Multi-select. Selected rows get a brass checkbox fill and bone label. Groups collapse with
a 12px chevron; state persists per kind.

Filter sets (v1):

- **Creatures:** Class (top 8 by count + Show all), Race (top 8), Alignment (9), Has name /
  Missing name, Source pack.
- **Items:** Type (ITEMTYPE labels), Enchant (0, +1, +2, +3+), Has damage / No damage,
  Missing name, Source pack.
- **Spells:** Type (wizard/priest/innate/special/psionic), Level (0–9), School (10 labels),
  Has effects, Missing name, Source pack.
- **Animations:** Cycles (1–8, 9–24, 25–54, 55+), Frames (<100, 100–500, 500+).

Counts are computed with the same `WHERE` as the result query, minus that facet's own predicate,
so selecting "Mage" updates the other counts without making the Mage count collapse to the
filtered set. This mirrors TanStack's faceted-row-model rule, but in SQL.

### 5.5 Ledger toolbar

44px, 16px horizontal padding. Left: `3,195 creatures` in Archivo 12px (count in mono, bone) and
the active chips; each chip is 24px tall, `--raised`, 1px rule, 11px label, 12px ×. `Clear all`
appears after two chips. Right: sort menu (28px), density toggle (compact/comfortable), column
menu. No pagination; virtualization only.

### 5.6 Table

See §7. Sticky header, 32px, Archivo 11px muted, sentence case. Sort indicator is a 6px triangle
in brass. Selected row: `--raised` plus a 2px brass inset rule at the left. Hover: `--raised` at
60%. Focus-visible row: 1px brass outline inset. No zebra striping.

### 5.7 Inspector

See §8. 400px, `--cabinet`, 1px left rule, 20px padding. Sticky header inside the panel: kind +
source pack, then name and resref; content scrolls beneath it.

### 5.8 Status bar

28px, `--ink`, 1px top rule, mono 10px muted. Left: `3,195 rows · — ms · FTS5` (the measured query time replaces `—`; never an estimate). Right:
`BG2 full extraction` · `Data notes` (button). While a query is in flight, the time is replaced by
`searching…` in brass; never a full-panel spinner.

### 5.9 States

| State | Treatment |
|---|---|
| First load | 6 skeleton rows at 38px, no shimmer; the rail and toolbar are already real. |
| Query in flight | Previous rows stay at 55% opacity with a 1px brass progress rule under the toolbar; no layout shift. |
| No results | Centered 240px block: `No creatures match “gloam”.` plus `Clear filters` and the three nearest resrefs if the query looks like a partial resref. |
| Empty pack | The rail counts show `0`; the ledger says `No pack loaded` with a `Choose folder` button (File System Access API) and a link to the import guide. |
| Missing name | Row name is `Unnamed` in italic muted, resref is the primary identifier. The name cell is never blank. |
| Duplicate name | Name as usual; resref subline is always visible, so duplicates are distinguishable. |

---

## 6. Search

Two paths, deliberately different:

1. **Inline `/` search** filters the active kind. Fast, scoped, facet-aware.
2. **`⌘K` palette** searches all kinds plus animations. Results grouped by kind, 5 per group,
   keyboard-first. Selecting a result switches kind, clears incompatible filters, selects the row,
   and opens the inspector. This is the "I know the name, not the kind" path.

### 6.1 Query contract

- Input is debounced 70ms. A monotonically increasing `queryId` is sent to the worker; responses
  with an older id are dropped. The previous result set remains visible until the new one commits.
- Empty query returns the current kind sorted by name, limited to the virtualized window plus
  overscan; the count query runs separately.
- Free text is tokenized on whitespace. Each token becomes a quoted FTS5 prefix term
  (`"gloam"*`), ANDed. FTS5 special characters are stripped. A token shorter than 3 characters
  falls back to `LIKE '%x%'` on `name`/`resref` because trigram indexes need 3.
- Two indexes: `resource_fts` (unicode61, weights name 10, resref 8, taxonomy 1) and
  `resource_tri` (trigram) for substring. Use `bm25(resource_fts, 10, 8, 1)` for rank; use the
  trigram table when the query is a substring or the prefix search returns nothing.
- The current repo still declares `sql.js`; the Browse import replaces it with
  `@sqlite.org/sqlite-wasm` and FTS5. The static mockup filters fixtures in JS and labels FTS5 as
  planned.
- The result query returns `id, kind, resref, name, …display columns`; facets are separate
  `GROUP BY` queries sharing the same predicate builder. One SQL builder, parameterized, no string
  concatenation of user input.
- Highlighting uses FTS5 `snippet()`/`highlight()` where available; render `<mark>` with a 1px
  brass underline, not a yellow background.
- Target: p95 < 50ms for 3k rows on the reference machine; measure before claiming. The status bar
  shows the measured time, not an estimate.

### 6.2 Chips and syntax

v1 does not expose a query language. Active facets become chips. Free text stays free text.
`is:unnamed` and `has:icon` are available as chips from the filter panel, not typed syntax. If a
power syntax is added later, it must be parsed into the same predicate builder, never into raw SQL.

### 6.3 Search result ranking

Name matches rank above resref matches; exact resref matches pin first (`AATAQAH.CRE` typed in
full should be the first row, regardless of bm25). Unnamed records remain findable by resref.
Ties break by kind order (creature, item, spell), then name, then resref — deterministic ordering,
so the same query always returns the same list.

---

## 7. Table

### 7.1 Columns

| Kind | Columns (default) |
|---|---|
| Creature | Name + resref (sticky), Class, Race, Lvl, HP, AC, THAC0, Atk, XP. At 1180–1439, hide Race and XP before compressing Name. |
| Item | Name + resref (sticky), Type, Ench, Damage, Weight, Price |
| Spell | Name + resref (sticky), Type, School, Level, Cast, Range, Effects |
| Animation | Resref, Frames, Cycles, Frame range (derived), Manifest note |

Class/race/alignment are IDS strings with underscores (`LAWFUL_NEUTRAL`). Display them as
`Lawful neutral` via a label map; keep the raw IDS value in the Raw tab. Do not title-case blindly
(`TANARI` is a race, `NO_CLASS` is not a class). Ship an explicit map with an "unknown" fallback
that shows the raw value.

### 7.2 Formatting rules

- **Name cell:** 13px Archivo 500; resref beneath in 10px mono muted. Row height 38px. Long names
  truncate with ellipsis at the cell edge and reveal the full name in a 400ms tooltip; max observed
  item name is 108 characters.
- **Numbers:** mono 12px, right-aligned, tabular. `0` is a value. Missing is `—` with a tooltip
  (`Not extracted` or `Invalid sentinel`). Never render an empty cell.
- **Signed bytes:** THAC0 and resistances are normalized at import (`v > 127 ? v - 256 : v`).
  Display the signed value; the Raw tab shows the raw byte and a note. Normalization is not
  clamping: 125 is a real over-cap positive and must survive as 125. If import normalization is
  not ready, the UI must apply the same rule at read time — it must not display 231% fire
  resistance.
- **Attacks 255:** display `—` and mark the row's Raw tab `invalid sentinel (255)`.
- **AC:** display `ac`; when `ac_nat` differs, show `AC 2 (nat 0)` in the inspector, not the table.
- **Damage:** the string is packed (`1d8+2 type3 thac0+0 spd7 rng0 atk1`). The table shows the
  dice part (`1d8+2`) and a damage-type dot; the inspector parses the rest into rows. 737 items
  have no damage string: show `—`, not `0`.
- **Prices:** integer gold pieces with thousands separators (`1,500`). No coin icon.
- **Weight:** one decimal only when the source has it (it does not; integer).
- **Missing name:** `Unnamed` italic, resref primary. Sort unnamed rows under `U`? No — sort by
  resref, and provide the `Missing name` filter. The name column must not create a giant `U` pile.
- **Duplicate names:** no badge; the resref is the disambiguator. A `12 with this name` count
  appears in the inspector header when the name occurs more than once.

### 7.3 Virtualization and interaction

TanStack Table for the model, TanStack Virtual for rows. Fixed row height (38/30px), overscan 12,
memoized cell renderers, no per-row `useEffect`. The table body is a focusable `role="grid"` with
`aria-rowcount` set to the SQL count, `aria-rowindex` on each rendered row, and a polite live
region announcing `N results`.

Keyboard: `↑/↓` move selection and update the inspector; `Home/End`; `PageUp/PageDown`; `Enter`
pins the record (visual pin, not a new tab); `Space` opens the plate/bench when applicable;
`⌘C` copies the resref; `Alt+↑/↓` reorders columns? No — column reorder is out of scope.

Sorting is server-side (SQL `ORDER BY`), not client-side over the visible page. The sort menu lists
only columns valid for the kind. Sort state is in the URL (`?kind=creature&sort=hp&dir=desc`).

Density: compact 30px hides the resref line; comfortable 38px shows it; the choice persists.
Do not offer "tall" in v1.

---

## 8. Inspector

### 8.1 Anatomy

```text
┌────────────────────────────────────────────┐
│ CREATURE · BG2 FULL               ⧉  ⋯     │
│ Ember Warden                               │  Marcellus 26
│ EMBRWARD.CRE  [copy]   9 with this name    │  mono 11
│ ┌────────────────────────────────────────┐ │
│ │  PLATE 01                    DERIVED   │ │  158px
│ │        attribute rose                  │ │
│ └────────────────────────────────────────┘ │
│ Summary   References   Raw                 │  32px tabs
│ Combat                                     │
│ HP 88      AC 2 (nat 0)                    │
│ THAC0 11   Attacks 2     XP 4,000          │
│ Attributes                                 │
│ STR 18  DEX 16  CON 17                     │
│ INT 10  WIS 12  CHA 9                      │
│ Saves                                      │
│ Death 8  Wand 9  Poly 10  Breath 9  Spell 11│
│ Resistances                                │
│ Fire   ▓▓▓▒▒▒▒▒  -25   Cold  ▓▓▓▓▓▓ 0      │
│ …                                          │
└────────────────────────────────────────────┘
```

- Header: kind + pack in Archivo 10px muted (sentence case), actions right (copy resref, overflow).
  Name Marcellus 26px, 1.15, wraps to two lines max; resref chip 24px tall, mono 11px, copy on
  click with a 1.2s `Copied` toast. Duplicate-name count in muted 10px.
- Plate: 158px tall, `--ink`, 1px `--line`, corner ticks (4 L-shaped 1px marks 6px long), caption
  `PLATE` top-left mono 9px and state top-right (`DERIVED`, `ICON`, `MISSING`). The plate content
  is generated from the record (below).
- Tabs: `Summary`, `References`, `Raw`, 32px, Archivo 12px; active brass underline 2px. Tab state
  persists per kind; `Raw` shows the CSV row in a `<pre>` with horizontal scroll and a copy button.
- Sections: 11px muted label, 8px gap, rows 28px with 12px label and mono value; two columns where
  the data is paired. No card borders inside the inspector; use 16px section gaps and a hairline
  only between major blocks.

### 8.2 Plate system (the signature element)

| Kind | Plate | Content | Fallback |
|---|---|---|---|
| Creature | **Attribute rose** | Hexagon, six axes (STR/DEX/CON/INT/WIS/CHA), brass polygon, verdigris 14% fill, 1px grid rings at 8/16/24, axis labels at the vertices and values in the flanking columns. Normalize 3–25 to radius, clamp for 28/30. | Always available; this is why no portrait is needed. |
| Item | **Die plate** | The damage dice set in IBM Plex Mono 34px (`1d8+2`; mono keeps zero legible), a thin rule, damage type and speed in mono; if no damage, the enchantment (`+3`) or weight. A small item icon at 4× if the icon manifest has one. | No damage and no enchant: resref-derived diamond mark and `No combat data`. |
| Spell | **School sigil** | Deterministic SVG: nine radial ticks filled to the spell level, one emphasized arc for the school's ordinal, center numeral = level. Brass stroke on ink, verdigris accent for the school arc. | If school/level are null (none observed), a single ring and `—`. |
| Animation | **Frame plate** | The current BAM frame on the grid, with registration marks, frame index and zoom. | Placeholder frame set, labelled as such. |

The rose/sigil draws once on selection (160ms stroke), then stays static. No idle animation.

### 8.3 Summary content per kind

**Creature**
- Combat: HP, AC (natural in parentheses when different), THAC0, attacks, XP, gold.
- Attributes: six values + rose.
- Saves: death, wand, poly, breath, spell.
- Resistances: nine signed bars from −100 to +100, center zero, brass positive, ember negative,
  number at the end. 100% shows a solid bar and `100`; negative shows a leftward bar; a positive
  above the cap (125 after normalization) fills the bar and prints `125` with an `above cap` tag —
  the number is never clamped to match the bar.
- Identity: alignment, race, class, specific, gender, EA, general, kit. `kit` is rendered as
  `0x40000000` with a `bitfield` tag and a note that kit names are not extracted; do not show
  "Berserker".
- Named links: dialog, script, deathvar. Each is a mono value and a resolution dot: verdigris if a
  record with that resref exists in the current pack, hollow if the name is present but the target
  is not in the CSVs, muted if empty. Since dialog/script resources are not in these CSVs, the dot
  will usually be hollow — the legend says `named, not in this pack`. This is honest, not broken.
- Animation: if no mapping exists (it does not in `creatures.csv`), show `Animation not mapped in
  this extraction` with a button `Open animation bench` that switches kind. Do not guess a BAM.

**Item**
- Combat: parsed damage dice, damage type, THAC0 bonus, speed, range, attacks; if none, `No combat
  data`.
- Value: price, weight, stack, enchantment.
- Requirements: `Minimum level: not extracted` (the column is 0 for every row — show that, not
  "0"). Other requirements are not in the CSV; do not invent them.
- Icon: 4× nearest-neighbor inventory icon if the icon manifest maps this resref; otherwise the
  plate fallback.

**Spell**
- Casting: type, school, level, cast time, range.
- Effects: count, then rows `Opcode 12 · HP: Damage · p1 5 · p2 4194304 · dur 0`. Opcode names come
  from a versioned lookup table (BG2:ToB); if an opcode is unknown, show `Opcode 999` and an
  `unmapped` tag. Do not hide unknown effects.
- No description, icon art, or secondary-spell links are in the CSV; the inspector says so once,
  in the Data notes panel, rather than repeating "not extracted" on every field.

### 8.4 References tab

A vertical thread, not a graph. Each row: a 6px state dot, relation label 11px muted, value mono
12px, and a 12px arrow only when the target is openable.

- Creature: dialog, script, deathvar, kit bitfield; then "Derived" rows: `Same script (N)`,
  `Same class (N)`, `Same race (N)` computed by SQL counts. Clicking a count applies that filter;
  it does not pretend to be a graph traversal.
- Item: `No extracted references` (the CSV has no links), then derived `Same type (N)`,
  `Same enchantment (N)`.
- Spell: effect opcodes, then derived `Same school (N)`, `Same level (N)`.
- Animation: manifest file, frame count, cycle count, note `no direction/action semantics in the
  manifest`.

If the relationship index from ARCHITECTURE.md lands later, this tab becomes the place to show
incoming "used by" links. The layout reserves space for them; it does not fake them now.

### 8.5 Data notes panel

A popover from the status bar and the inspector overflow, with five sections: `Coverage`,
`Animation manifest`, `Known gaps`, `Normalization`, `Provenance`. It is the one place that explains:
complete BG2 per owner, no hash supplied, 827 BAMs/308,319 frames, unnamed counts, duplicate
names, signed-byte normalization, min_level not extracted, no creature→animation mapping, icon
coverage. Link to `docs/RESEARCH.md` and the import log. This panel is a product feature, not a
debug screen.

---

## 9. BAM animation bench

### 9.1 Where it lives

Animations are a **secondary library** (`Animations 827`) because the manifest is real but the
records are not joined to creatures. Selecting it replaces the three-pane Browse with a two-part
bench:

```text
┌──────────────┬───────────────────────────────────────────────────────────────────────┐
│ LIBRARY      │ ANIMATIONS · 827 BAMs · manifest-cd2.csv              [filter] [sort] │
│ Creatures    │ ┌───────────────────────────────────────────────────────────────────┐ │
│ Items        │ │ Resref      Frames  Cycles   Note                                 │ │
│ Spells       │ │ MDGU1SAE     12      8      manifest row                           │ │
│ Animations ● │ │ MSNKG1      945     54      manifest row                           │ │
│              │ └───────────────────────────────────────────────────────────────────┘ │
│ FILTERS      │ ┌─ SPECIMEN PLATE · MDGU1SAE ─────────────────────── 03 / 12 ─────┐ │
│ Cycles       │ │   ┌──────────────────────────────┐  ┌ controls ──────────────┐ │ │
│ 1–8          │ │   │                              │  │ ▶  ◀  ▶  fps 12       │ │ │
│ 9–24         │ │   │      frame on 8px grid       │  │ loop  onion  bounds   │ │ │
│ 25–54        │ │   │      integer 4×              │  │ zoom 1× 2× 4× 8×      │ │ │
│ 55+          │ │   └──────────────────────────────┘  │ palette unavailable   │ │ │
│              │ │   ▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯▯▯▯▯▯▯  frame strip │                       │ │ │
│              │ └───────────────────────────────────────────────────────────────────┘ │
└──────────────┴───────────────────────────────────────────────────────────────────────┘
```

- The manifest table is 220–300px tall, virtualized, sortable by resref/frames/cycles. It is the
  index; the stage is the specimen.
- The stage body takes the remaining height (min 320px). At 1440×900: rail 232 wide, main 1208
  wide; the bench table is 270 tall, the bench header 42, the stage body ~438, the frame strip 42,
  and the note 24.
- There is no inspector in this bench. The stage *is* the inspector. A `Back to records` action
  restores the previous kind and selection.

### 9.2 The plate, as a canvas-design object

**Philosophy — "Specimen in Motion":** the animation is treated as a pinned specimen, not a video.
The frame sits on a measured grid with registration marks, a frame index, and a scale note. The
palette is the record's own BAM palette; the chrome is ink and hairline. Motion is the subject;
everything around it is still. Nothing glows, nothing bounces, no rounded media-player chrome.

- Stage background `--ink`; 8px grid at `rgba(233,224,203,.045)`; 1px center cross at 4%;
  corner ticks 12px; a 1px `--line` frame.
- Canvas: `imageSmoothingEnabled = false`, integer scale only (1×, 2×, 4×; 8× only for small
  frames when the stage has room), centered. Default fit is the largest integer scale that fits
  80% of the stage.
- Stage footer bottom-left in mono 10px: `FRAME 03 / 12 · 2×`; scale and `PLACEHOLDER` bottom-right.
- Onion skin: previous frame at 18% opacity in verdigris, never the next frame (avoids reading as
  motion blur).
- Bounds overlay: 1px ember rectangle around the frame's non-transparent bounds; anchor cross in
  brass if anchor metadata exists (it does not in the manifest; hide the control then).

### 9.3 Controls

- Transport: play/pause (Space), previous/next frame (←/→, Shift = 10), first/last (Home/End).
- Rate: segmented 6 / 12 / 15 / 30 fps. This is a **preview rate**, not extracted data; label it
  `preview fps` and persist per session.
- Loop toggle (default on), onion-skin toggle, bounds toggle, background toggle (ink / black /
  checker).
- Cycle selector: `Cycle 1 … Cycle N` from the manifest. **Do not label cycles "attack", "walk" or
  a direction**: the manifest has counts, not semantics. The selector restarts the preview at
  frame 1; it does not claim a frame range it cannot derive.
- Palette strip: the BAM palette if the frame cache supplies it; otherwise a neutral strip labelled
  `palette unavailable`. Clicking a swatch copies its hex, nothing more.
- Frame strip: a scrollable 42px-tall band of 8px ticks, one per frame; current frame brass,
  every 10th tick taller. For 945-frame BAMs, virtualize the strip and show `1 … 945` endpoints.
  Click/drag scrubs.

### 9.4 Data path and the empty state

The 827 BAMs and their PNG frames are on the VM, not in `~/Downloads/baldur/`. The manifest is the
only local index. The bench therefore has three states:

1. **Manifest only (default in this repo):** rows and counts are real; the stage shows a labelled
   placeholder frame set and the note `Frames live on the VM · point the bench at the frame cache`.
   The placeholder is clearly marked; it is not passed off as extracted art.
2. **Frame cache connected:** the user picks the frame root with the File System Access API (or
   drops a folder). The bench resolves `<resref>/<frame>.png`, sniffs PNG signatures, and enables
   playback. The exact folder convention is an open question (see §14); the adapter isolates it.
3. **Entry missing/failed:** stage shows `No frames for this BAM` with the resref and the manifest
   counts; the row stays selectable so the metadata is still inspectable.

`FrameSource` contract: `{ resref, frames: ImageBitmap[], width, height, fps?, palette? }`. The
renderer never knows whether frames came from a BAM decoder, a PNG cache, or the placeholder. This
keeps the viewer testable before the asset pipeline is final.

---

## 10. Accessibility and performance

- Contrast on ink: bone 14.33:1, muted 6.15:1, brass 7.77:1, verdigris 5.81:1, ember 4.98:1.
  Muted is also 5.81:1 on cabinet and 5.39:1 on raised, where resrefs and status text sit.
  Hairlines are decorative; input borders use `--line-strong` and focus uses brass, so state is
  never conveyed by the hairline alone.
- Focus: visible 1px brass ring at 2px offset on every interactive element; row focus is inset so
  it is not clipped by the scroll container.
- Keyboard: `/`, `⌘K`, `↑/↓`, `Home/End`, `PageUp/PageDown`, `Enter`, `Space`, `Esc`, `Tab`.
  The table is a single tab stop; cells are not individually tabbable.
- Screen readers: `role="grid"`, `aria-rowcount`, `aria-rowindex`, `aria-selected`; the inspector is
  a complementary region with `aria-live="polite"` on the record name only (not the whole panel).
  The result count is announced once per query, not per keystroke.
- Motion: `prefers-reduced-motion` disables plate draw, drawer slide and canvas autoplay; the
  viewer starts paused.
- Performance budgets (measure, do not assume): query p95 < 50ms at 3,195/1,990/981; first
  meaningful paint < 1.5s on the reference machine; table scroll 60fps with 38px rows and overscan
  12; inspector selection commit < 16ms; BAM canvas draw < 4ms/frame at 256×256.
- Avoid: decoding every animation at startup, rendering all rows, running facet queries on the main
  thread, computing derived stats during render.

---

## 11. Data honesty in the UI

The extraction is good but not self-describing. The UI must not launder uncertainty into
confidence. These are product states, not edge cases:

| Reality | UI behavior |
|---|---|
| Complete BG2 per owner; no hash file local | Pack label `BG2 · full extraction`; hash row `Not supplied`; never show a fake digest. |
| 827 BAMs, 308,319 frames; README says 291,051 | Use the manifest sum; label it `manifest count`; Data notes explains the discrepancy. |
| 2,219 creature rows share a non-empty name (1,415 distinct) | Resref always visible; inspector shows `N with this name`. |
| 32/132/250 unnamed | `Unnamed` + resref; `Missing name` filter; no blank cells. |
| THAC0/resistance unsigned artifacts | Normalize signed at import; Raw shows raw byte; Data notes lists the rule. |
| `min_level` always 0 | `Not extracted`, never `0`. |
| `kit` is a hex bitfield | Show hex + `bitfield`; no invented kit names. |
| 737 items with no damage | `—`, filter `No damage`; no `0d0`. |
| 16 spells with no effects | `No effects extracted`; still selectable. |
| No creature→BAM mapping | Bench is a separate library; creature inspector says `not mapped`; no guessed link. |
| No creature stills | Generated attribute rose; no empty portrait frame pretending art is missing. |
| Item icons 1,112/1,990; spell 332/981 | Use when present; plate fallback otherwise; no broken-image icon. |

---

## 12. Build plan (after approval)

**Phase 0 — import rules, before UI.** Fix the schema and the normalization rules: `source_pack`,
`resource`, `creature`/`item`/`spell`/`animation`, `import_summary`, `resource_fts`, `resource_tri`;
signed bytes; ITEMTYPE/MSCHOOL labels; damage and effect parsing; raw rows kept. Never trust
extensions — files are identified by header, assets by signature. There is **no build-time
`.sqlite` artifact**: the data is licensed and is never committed, so Phase 1 imports at runtime in
the worker. The input digest is computed in the browser and labelled as such.

**Phase 1 — shell + Browse.** Detailed in [`PHASE-1.md`](./PHASE-1.md): shadcn/ui init on a branch;
tokens from §3.2; top bar, rail, ledger, inspector, status; `@sqlite.org/sqlite-wasm` worker with
FTS5; runtime CSV import; TanStack Table/Virtual; URL state. Acceptance: the 18 checks in
`PHASE-1.md` §10 — measured search p95, consistent facets, 2,219 shared-name rows distinguishable,
signed values correct, no layout shift, no fixture or literal counts in `src/`.

**Phase 2 — plates + references.** Attribute rose, die plate, school sigil; References tab with
derived counts; Raw tab; Data notes.

**Phase 3 — animation bench.** Manifest table; canvas stage; frame-source adapter; placeholder
state; connect frame cache; cycle/fps/onion/bounds controls; keyboard.

**Phase 4 — hardening.** Virtualized 945-frame strip; reduced motion; screen-reader pass; query
budgets measured on the reference machine; empty/error states; import re-run check.

**Components to add:** Phase 1 installs `button`, `input`, `tabs`, `checkbox`, `select`,
`popover`, `sheet`, `tooltip`, `separator`, `scroll-area`, `badge` (sparingly) and `sonner` (copy
toast); `dialog`, `slider` (frame scrub) and `command` (⌘K) arrive with the screens that use them.
Install only these; do not import the full shadcn catalog.

**Files:** [`PHASE-1.md`](./PHASE-1.md) §8 is the file-by-file list for Phase 1 (`src/catalog/*`,
`src/features/browse/*`, `src/styles/tokens.css`, `scripts/check-bam-signatures.mjs`). Phase 2/3 add
`Plate`, References and `AnimationBench` beside them.

**Acceptance, whole build (Phases 1–4):** the 12 rows in §11 are demonstrable; `npm run build` and
the unit tests pass; a Playwright smoke test searches, filters, selects, switches tabs, opens the
bench, and screenshots 1440/1024; no console errors; no fake stats or hashes in the UI. Phase 1's
own gate is the 20 checks in `PHASE-1.md` §10 — the bench step belongs to Phase 3, not Phase 1.

---

## 13. Open questions for Jason

1. **Frame cache layout.** What path convention do the 827 BAM frame sets use on the VM? The
   adapter needs one example (`<resref>/f0001.png` vs `<resref>_f1.png`).
2. **Animation mapping.** Is a creature→animation ID extraction planned? Without it, the bench
   cannot open "this creature's" animation, only the library.
3. **BAM palette.** Do the extracted PNGs preserve indexed palettes, or are they already RGBA? This
   decides whether the viewer can show a real palette strip.
4. **Source hash.** Where does the hash-verified manifest live? The app should display the real
   digest, not `Not supplied`.
5. **IWD2 pack.** When it lands, does it share the same CSV schema? The design assumes a source
   pack facet, not merged rows.
6. **Item type labels.** Confirm the ITEMTYPE.IDS table version used by the extractor; 0x24–0x26
   are ambiguous ("container/eye/broken armor").
7. **Spell school 9.** Treat `9` as Generalist (MSCHOOL order) or as a BG2 engine sentinel? The
   label affects 10 spells.
8. **Kit bitfield.** Is there a kit table to map `0x40000000` etc., or should the UI show hex only?
9. **Descriptions.** Are TLK descriptions available but omitted from the CSV? The inspector has a
   natural place for them.
10. **Sound.** Browse's sibling `Sounds` library is in the product brief but has no extraction in
    this folder; confirm it is out of scope for this pass.

---

## 14. Sources read for this brief

- `docs/ARCHITECTURE.md` — three-pane workspace, mode separation, SQLite worker, TanStack,
  inspector tabs, provenance, deterministic constraints.
- `docs/RESEARCH.md` §3 — FTS5/trigram/bm25 probe results, schema sketch, OPFS caution.
- `~/Downloads/baldur/README.md` — counts and format notes; **coverage and frame totals treated as
  stale** per §0.
- `~/Downloads/baldur/creatures.csv`, `items.csv`, `spells.csv`, `manifest-cd2.csv`,
  `icons/manifest.csv` — row counts, nulls, duplicates, ranges, signed-byte traps, manifest shape.
- `~/Downloads/baldur/fight-logic.md` — THAC0/AC/saves/damage order, used for label wording only.
- `package.json`, `src/App.tsx` — current dependencies and six-mode shell.
- IESDP ITM v1 (item type table) — <https://argent77.github.io/iesdp/file_formats/ie_formats/itm_v1.htm>
- MSCHOOL.2DA — <https://argent77.github.io/iesdp/files/2da/2da_tob/mschool.htm>
- BG2 opcodes — <https://gibberlings3.github.io/iesdp/opcodes/bg2tob.htm>
