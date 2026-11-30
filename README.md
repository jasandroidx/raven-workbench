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
- TanStack Table + TanStack Virtual for large lists
- SQLite (sql.js, in a Web Worker) for search and queries
- Framework-independent TypeScript package for the calculation engine

## Reference data stays local

This repo holds the tool only. BG2/IWD2 reference data (extracted CSVs,
icons, animation frames, parsed logic) lives on the local machine and is
loaded at runtime. It is never committed here. See `data/` in `.gitignore`.

## Getting started

```sh
npm install
npm run dev
```

Then point the workbench at your local reference data directory.

## Docs

- `docs/ARCHITECTURE.md` — the full research report behind this design
  (stack choice, open-source patterns to steal, data model, calculators,
  combat lab, milestones).
