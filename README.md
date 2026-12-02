# Raven Workbench

A design workbench for an original Icewind Dale-like game — an isometric,
real-time-with-pause, party-based tactical combat game with original
world, rules, and content (no D&D IP).

The workbench is a searchable browser, calculator set, and combat lab built
over reference data extracted from Baldur's Gate II and Icewind Dale II.
It exists to help design the new game, not to edit or ship the old ones.

## What it does

Six modes, one shared data model:

- **Browse** — search and filter creatures, items, spells, animations,
  sounds, and rules. Inspect any record and follow its relationships.
- **Connect** — the relationship map. Jump creature → loot table → item →
  ability → effect → spell and back.
- **Compare** — calculators. Attack, spell/effect, survivability,
  equipment, party, loot, sensitivity. Every result shows its math and
  assumptions. No black-box power score.
- **Author** — build original game data with typed forms and bulk editing.
  Your original content stays separate from reference data.
- **Play** — animation viewer, sound viewer, and a small deterministic
  real-time-with-pause combat lab for testing encounters.
- **Collaborate** — optional shared storage later. Local-first always.

## Stack

- React + TypeScript + Vite
- TanStack Virtual for the ledger; sorting and filtering are SQL, not client-side
- SQLite for search and queries: `@sqlite.org/sqlite-wasm` with FTS5 and a trigram index in a
  Web Worker, over an in-memory database built from the CSVs at import time
- Framework-independent TypeScript package for the calculation engine

## Status

Phase 1 (Browse) is built. Creatures are complete end to end — ledger, search, facets,
inspector, keyboard — and items, spells and animations are listable with their own summary.
Not built yet: generated plates, the References and Raw tabs, the animation bench and BAM
playback, the ⌘K palette, persistence across reloads, and every other mode (they say so
rather than showing a fake screen). The acceptance record is in `docs/PHASE-1.md` §10.

## Reference data stays local

This repo holds the tool only. BG2/IWD2 reference data (extracted CSVs,
icons, animation frames, parsed logic) lives on the local machine and is
loaded at runtime. It is never committed here. See `data/` in `.gitignore`.

## Getting started

```sh
npm install
npm run dev
```

Then press **Choose folder** and pick the directory holding `creatures.csv`, `items.csv`,
`spells.csv` and `manifest-cd2.csv` (an `icons/manifest.csv` beside them is recorded, not
ingested). You can pick a folder above the pack instead — `Downloads`, the extraction root, or
the pack itself: the workbench reads the CSV headers inside the pick, finds the folder holding
all four record files, highlights it and imports only those files. If the pick holds a partial
pack, the card shows which roles were found and the columns the missing one needs.

The browser reads those files, builds an in-memory SQLite database in a worker and
shows a digest of exactly what it read. Nothing is uploaded and no database is written to disk;
a reload means picking the folder again.

The **Frame folder** button in the Bench works the same way in reverse: it reports what the pick
contributed — frame sets, frames, PNGs and whether a spell→animation map was found.

### On the tailnet

The dev server is published to the tailnet at `https://boydscomp.tail20a090.ts.net:8443`
(tailnet only) by `tailscale serve --https=8443 http://127.0.0.1:5173`. The mapping survives
reboots; the server does not, so restart it with `npm run dev`. `vite.config.ts` allows that
MagicDNS host and pins port 5173, so a renamed node or a busy port fails loudly instead of
serving something else. Reference data stays local: another device loads the UI, but supplies
its own folder, and Android cannot pick a directory at all.

`npm test` runs the unit tests plus a real-extraction test when `~/Downloads/baldur` exists
(the discovery tests use synthetic header rows only);
`npm run test:bam` runs the read-only BAMC checker's fixtures; `npm run bench:fts` reproduces
the import/query numbers in `docs/PHASE-1.md` §2.

## Docs

- `docs/ARCHITECTURE.md` — the full research report behind this design
  (stack choice, open-source patterns to steal, data model, calculators,
  combat lab, milestones).
- `docs/RESEARCH.md` — sourced research dossier: format specs, SQLite/FTS
  probe results, determinism patterns, and tools, with a link for every claim.
- `docs/PHASE-1.md` — the concrete Phase 1 build: schema, SQLite-WASM/FTS5
  worker, CSV import, first table/inspector slice, acceptance checks, and
  `scripts/check-bam-signatures.mjs` (read-only, run it on the VM).
