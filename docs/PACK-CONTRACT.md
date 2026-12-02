# Pack contract (v1, frozen)

The pack is the only interface between the Python pipeline and the app. The app never
reads BAM, TIS, WED, BIF or PLT. The pipeline never imports app code.

This document is owned by the orchestrator. Lanes implement against it; a change here is a
version bump, not an edit.

## Rules

- **Record text only in CSVs.** Image bytes stay as files in the pack and in the user's
  own folder. Nothing here is committed to git, stored in a SQLite BLOB, or uploaded.
- **Roles are identified by columns, not filenames.** `src/catalog/worker/parse.ts` holds
  the authoritative column sets and must not be rewritten for the pack's convenience.
  Extra columns are allowed and are recorded in the import summary.
- **Generated, not typed.** Every count in a manifest is produced by the pipeline.
  A wrong number must be able to be wrong, never invented.
- **Explicit references only.** A record's art is named by the manifest. Missing art is
  `null`/absent with a reason, and the UI shows `—`.
- **Deterministic output.** Two runs over the same inputs produce byte-identical CSVs and
  the same hashes (sorted keys, fixed float formatting, no timestamps inside hashed files).

## Directory layout

```
pack/
  creatures.csv
  items.csv
  spells.csv
  animations.csv
  icons/
    manifest.csv
    items/*.png
    spells/*.png
  atlases/
    <page>.webp
    <page>.json
  art/
    animations.json
  manifest.json
```

Icons are PNG in v1 (`Plate` reads the manifest's `png` column). WebP is used only for
creature/spell atlas pages.

## CSV roles (unchanged from `parse.ts`)

| Role | File | Required columns | Header size |
|---|---|---|---|
| creature | `creatures.csv` | `file, name, hp, ac, ac_nat, thac0, attacks, class, race, alignment, kit` | 44 |
| item | `items.csv` | `file, name, type, min_level, price, stack, weight, enchant, damage` | 9 |
| spell | `spells.csv` | `file, name, type, school, level, cast_time, range, effects` | 8 |
| animation | `animations.csv` | `resref, source_file, frames, cycles` | 4 |
| icon | `icons/manifest.csv` | `png, resref, kind, source, name, frames, size` | 7 |

`headerSize` is the full column count the pipeline emits; importing a file with fewer
columns than the header size but all required columns is still valid and is reported.

- `animations.csv` is a **summary** of what the pipeline rendered: one row per BAM it
  emitted frames for. It is not the art manifest and carries no rects.
- `icons/manifest.csv` joins to a record through `source` (the `.itm`/`.spl` it draws),
  never through `resref` (the BAM name).
- Spell → BAM links are carried by a separate map accepted on its own headers
  (`spell_resref`, `bam_resref`, optional `animation_resref`, `source_type`). The map is
  not part of this pack contract in v1; the art manifest supersedes it.

## `art/animations.json`

The art manifest. One entry per playable set; one `missing` entry per record the pipeline
could not render.

```json
{
  "schemaVersion": 1,
  "sets": [
    {
      "id": "creature:ANKHEG:walk:4",
      "sourceResref": "ANKHEG",
      "kind": "creature",
      "action": "walk",
      "direction": 4,
      "cycles": 8,
      "loop": true,
      "blended": null,
      "provenance": "bam:ANKHEG1.BAM",
      "frames": [
        {
          "atlas": "atlases/creatures-0001.webp",
          "rect": { "x": 0, "y": 0, "w": 64, "h": 96 },
          "center": { "x": 32, "y": 88 },
          "durationMs": 100
        }
      ]
    }
  ],
  "missing": [
    {
      "kind": "spell",
      "resref": "SPWI304",
      "reason": "no PRO/VVC resolved for the spell",
      "source": "spells.csv"
    }
  ]
}
```

- `id` is stable across runs and unique. `sourceResref` is the record resref
  (`.cre`/`.spl` stem), uppercase.
- `kind` is `creature` or `spell`. Paperdolls and area art are out of v1.
- `rect` is in pixels inside the atlas page. `center` is the BAM frame's logical anchor in
  page pixels, or `null` when the frame carries no centre; a consumer must not guess one.
- `direction` is the BAM direction index, or `null` when the set is not directional.
- `durationMs` is `null` when the source gives no per-frame duration; the Bench's fps
  control then decides.
- `missing` entries are required for every record the pipeline attempted and could not
  render. Silence is not an allowed way to report a gap.

## Atlas sidecar (`atlases/<page>.json`)

```json
{
  "schemaVersion": 1,
  "page": "atlases/creatures-0001.webp",
  "size": { "width": 2048, "height": 2048 },
  "frames": {
    "creature:ANKHEG:walk:4#0": { "x": 0, "y": 0, "w": 64, "h": 96 }
  }
}
```

The sidecar is a lookup aid for verification and for tools that need a page's frame table
without loading `art/animations.json`. The art manifest remains authoritative.

## `manifest.json`

```json
{
  "schemaVersion": 1,
  "packId": "<sha256 of the sorted file digest list>",
  "game": "bg2",
  "extractorVersion": "0.1.0",
  "createdAt": "2026-12-02T00:00:00Z",
  "counts": {
    "creatures": 0, "items": 0, "spells": 0, "animations": 0,
    "icons": 0, "animationSets": 0, "frames": 0
  },
  "files": [
    { "role": "creature", "path": "creatures.csv", "sha256": "…", "bytes": 0, "rows": 0 }
  ]
}
```

- `packId` follows from `files`, not from `createdAt`; changing `createdAt` must not change
  the id.
- `files` lists every non-atlas file the app may read, with its hash and row count.
- `counts` are copied from the pipeline's own tallies, and `--verify` re-checks them.

## `--verify`

The pipeline must provide a verify mode that fails non-zero on any of:

1. a manifest reference that does not resolve to a file in the pack;
2. an atlas rect outside its page's `size`;
3. a duplicate set `id` or a duplicate `sourceResref`+`action`+`direction` triple;
4. an `animations.csv` row with no matching set, or a set with no `animations.csv` row;
5. a record in `sets` or `missing` with no row in the four record CSVs;
6. a hash mismatch against `manifest.json`.

## App side

`src/platform/types.ts` is the frozen consumer interface (`AssetSource`,
`AnimationSet`, `PackManifest`). `loadPack()` returns `File[]` whose `name` is the
pack-relative path so the unchanged CSV worker import keeps working; each `File` is read
lazily from the pack root in the Tauri path. Art URLs come from `url(ref)`; in the Tauri
build that is `ravenpack://` served by one protocol handler that resolves under the pack
root and rejects traversal.

Import order and the app's expectations:

1. `loadPack()` → `File[]` → worker `{ type: 'import', files }` (unchanged path).
2. `manifest()` → counts, `packId`, `extractorVersion` for the coverage panel.
3. `animations(record)` → sets for the Bench; `url(frame.atlas)` → page for `drawImage`.
4. DB bytes exported to the app-data dir keyed by `packId` + `extractorVersion`.
