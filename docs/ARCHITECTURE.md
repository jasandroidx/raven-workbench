# Workbench Build — Parallel Deep Research Report

Run: trun_656f23a73c1143039c949caf394da37f (pro, $0.10) — 2026-11-30

## Executive Summary

- **Build A Workbench, Not An Engine**: Your CSVs, icons, animation frames, and parsed logic are already the starting material. Build a **React + TypeScript web app**, with a query worker and a separate simulation module, rather than porting an Infinity Engine editor or recreating the games.
- **Prefer Relational Search**: Near Infinity supports structured filters across resources and nested abilities/effects, including AND, OR, and XOR combinations. -> Borrow that field-aware organization, then add saved queries, comparisons, and design experiments. [executive_summary[0]] [11]
- **Use SQLite First, DuckDB When Needed**: My recommendation is SQLite for the operational catalog and editable project data. DuckDB-Wasm is an alternative for analytical scans over Parquet, but its documented browser constraints include a **4 GB WebAssembly memory limit**, potentially lower browser limits, and experimental multithreading. -> Do not introduce both databases into the first version. [executive_summary[1]] [3]
- **Separate Reference From Original Design**: Keep imported BG2/IWD2 material immutable and separate from your original game's entities, rules, text, and assets. -> Make reference links useful inside the workbench without allowing reference content to leak into shipping exports.
- **Borrow Schema-Driven Editing**: CastleDB combines spreadsheet editing with a data model, validation, and references to other rows. -> Build typed forms and linked selectors over your catalog instead of treating CSV cells as the permanent authoring interface. [executive_summary[2]] [8]
- **Make Validation Explainable**: DLTCEP combines editing, resource finding, and consistency checking, but documents false reports and incomplete IWD2 creature support. -> Classify warnings, preserve uncertainty, and never silently treat an interpretation as engine truth. [executive_summary[3]] [5]
- **Start With Calculators, Then Add Playback**: Implement comparisons, damage calculations, effect timelines, and small encounter experiments before attempting full combat emulation. -> Every result should reveal its ruleset, assumptions, and contributing records.
- **Treat Browser Storage As A Working Copy**: OPFS can be evicted or cleared. -> Require explicit project export, import, and versioned backups rather than relying on browser persistence alone. [executive_summary[4]] [10]

## 1 React Typescript And A Query Worker Are The Best Fit

**My default recommendation is a local-first single-page application: React, TypeScript, Vite, TanStack Table, TanStack Virtual, SQLite-WASM, and a separate combat-calculation package.** This is an architectural recommendation for your extracted-data workflow, not a claim that one framework wins every benchmark.

The important separation is between interface rendering, database queries, and simulation. A table should not become sluggish because an encounter experiment is running, and a sprite preview should not control the timing of combat rules.

| Layer | Recommended choice | Responsibility |
|---|---|---|
| Application | React + TypeScript + Vite | Browser shell, navigation, inspectors, editors |
| Resource lists | TanStack Table + TanStack Virtual | Sorting, column visibility, selection, virtualized rows |
| Query execution | SQLite-WASM in a Web Worker | Joins, typed filters, indexed lookup, search |
| Import pipeline | Build-time script using your existing extraction tooling | CSV normalization, validation, database generation |
| Original project format | Versioned JSON plus asset manifests | Portable, reviewable source of truth |
| Asset viewer | Canvas initially; a sprite renderer if needed later | Frame playback, overlays, isometric sandbox |
| Audio | Browser audio playback; Web Audio for richer inspection | Auditioning and event-linked sound previews |
| Calculation engine | Framework-independent TypeScript package | Formulas, effect evaluation, simulation, tests |
| Optional shared service | Small API plus a server database | Collaboration, permissions, shared revisions |

The decisive choice is not React versus another competent UI framework. It is **keeping query and simulation work out of the component rendering path** and maintaining a clear boundary between persistent data and derived views.

### Case study: TanStack faceting versus analytical SQL

TanStack's documentation distinguishes filtering from faceting: filtering determines matching rows; faceting supplies values, counts, and ranges for building the interface. Its faceted row model excludes the current column's own filter while respecting other applicable filters. [1_react_typescript_and_a_query_worker_are_the_best_fit[0]] [7] That distinction matters when a designer selects a damage type and expects the remaining category counts to update sensibly.

For your workbench, let one query layer own the matching resource IDs, result count, sort order, and facet counts. Avoid applying a second, inconsistent filter to only the visible page. Virtualization reduces rendered interface work; it should not change which records a query considers.

DuckDB-Wasm becomes attractive if the workload shifts toward large analytical scans and Parquet datasets: it can skip Parquet row groups and fetch required byte ranges through its JavaScript filesystem path. [1_react_typescript_and_a_query_worker_are_the_best_fit[1]] [3] However, that does not make it necessary for an ordinary resource browser. Start with one database, profile real queries, and add an analytics engine only when a demonstrated workload justifies it.

**Decision:** Ship a static web application with local data loading first. Introduce a backend for collaboration, not merely because the application runs in a browser.

## 2 Turn Near Infinity S Organization Into A Search Workspace

Borrow Near Infinity's **resource-oriented organization and navigable relationships**, not its desktop implementation or exact screen layout. Its advanced search already demonstrates a valuable pattern: select a resource type, construct filters, inspect results, and jump to the relevant resource field. [2_turn_near_infinity_s_organization_into_a_search_workspace[0]] [11]

A practical workspace layout is:

```text
Top:    Global search | source pack | ruleset | workspace | history
Left:   Resource categories, collections, tags, saved searches
Center: Filterable result table or asset gallery
Right:  Selected resource inspector and relationship tabs
Bottom: Comparison tray, validation results, calculator, playback log
```

Keep separate primary modes: **Browse**, **Compare**, **Design**, and **Test**. They should share selection and navigation state rather than feeling like unrelated applications.

### Case study: finding the right effect, not merely the right spell

Near Infinity allows filters to target nested structures such as an item ability containing an effect. Its grouping option can require matching conditions to occur in the same substructure instance. [2_turn_near_infinity_s_organization_into_a_search_workspace[0]] [11] This solves a subtle search problem that a generic spreadsheet filter often misses.

Suppose a designer asks for spells with a damaging effect that also has a particular resistance interaction. A naive flattened query may match damage on one effect and the resistance condition on another. Your filter builder should make the intended scope explicit:

```text
Resource: Spell
Match all:
  resource has tag "area"
  EXISTS effect WHERE:
    effect.category = "damage"
    AND effect.damageType = selectedType
```

The exact field names above are a proposed schema, not BG2/IWD2 format names. Translate this expression into parameterized queries, preserving its nested meaning.

Provide three search paths:

| Search path | Designer question | Expected behavior |
|---|---|---|
| Exact identity | "Open this resource ID" | Deterministic lookup within a source pack |
| Text search | "Find names or descriptions containing this concept" | Searchable text fields with visible matching terms |
| Structured query | "Find creatures using items that apply this effect" | Typed predicates and relationship traversal |

These paths should cooperate rather than compete. Exact IDs should remain usable even when display names are duplicated or translated.

For each selected record, offer **Summary**, **Mechanics**, **Relationships**, **Assets**, **Raw Source**, and **Notes** tabs. Relationships should include outgoing links and incoming "used by" links, each opening the precise field or nested effect responsible for the relationship.

**Decision:** Make saved queries, pinned comparisons, deep links, back/forward history, keyboard navigation, and shareable workspace definitions first-class features. A sprawling graph visualization can wait; relationship lists are the more important starting point.

## 3 Reuse Four Open Source Patterns Not Four Applications

The most useful precedents solve different parts of your problem. None should become the entire architecture.

| Project | Pattern worth borrowing | Application to your workbench | Important boundary |
|---|---|---|---|
| **Near Infinity** | Structured resource search and nested filters | Resource explorer, field-aware queries, direct navigation to matches [3_reuse_four_open_source_patterns_not_four_applications[0]] [11] | Borrow organization, not an exact interface clone |
| **DLTCEP** | Editor + checker + resource finder | Validation panel, missing-link diagnostics, batch checks [3_reuse_four_open_source_patterns_not_four_applications[1]] [5] | Its documentation notes false reports and incomplete IWD2 creature support [3_reuse_four_open_source_patterns_not_four_applications[1]] [5] |
| **CastleDB** | Typed spreadsheet with row references | Bulk editing, linked selectors, schema-driven authoring [3_reuse_four_open_source_patterns_not_four_applications[2]] [8] | Use the pattern without making a spreadsheet the only interface |
| **Godot** | Reusable, nested resource objects edited through an Inspector | Typed asset/resource inspectors and eventual engine integration [3_reuse_four_open_source_patterns_not_four_applications[3]] [12] | Do not commit the browser's canonical data model to an engine-specific format prematurely |

Together, these suggest a hybrid: **Near Infinity navigation + CastleDB authoring + Godot-style inspection + DLTCEP-style diagnostics**.

### Case study: CastleDB makes authoring more than cell editing

CastleDB's sheets have explicit data models. Those models support validation, and columns referencing another sheet allow users to select the referenced row directly. Its model and records are stored in readable JSON, with a format designed to support version-control diffs and merges. [3_reuse_four_open_source_patterns_not_four_applications[2]] [8]

Apply that decision to your original game: an item's attack should reference a typed attack definition, not contain an unvalidated spell name or an opaque copied CSV fragment. The outcome you want is a designer changing a mechanic through a form or bulk table while the tool can still explain every dependent entity.

### Case study: Godot separates reusable data from presentation

Godot's Resources act as data containers and can contain nested Resources. The Inspector can render and edit them, while custom editor controls can supply richer visualizations. [3_reuse_four_open_source_patterns_not_four_applications[3]] [12] This is a useful precedent for keeping your rules and definitions independent of a particular screen.

Adopt that separation in the browser: a damage-effect definition should be inspectable in a spell editor, an item editor, a comparison panel, or a simulation trace without implementing its meaning four times. If the eventual game uses Godot, add an exporter later rather than making Godot serialization your only authoring format.

Also distinguish software licensing from content permissions. For example, the Near Infinity repository lists LGPL-2.1, while CastleDB lists ISC. [3_reuse_four_open_source_patterns_not_four_applications[4]] [2][3_reuse_four_open_source_patterns_not_four_applications[2]] [8] Review the actual license obligations before incorporating implementation code; copying an interaction idea and incorporating source code are different decisions.

**Decision:** Implement your own small domain-specific interface around proven patterns. Do not fork a desktop editor merely to obtain its layout.

## 4 Organize Data As A Versioned Resource Graph

Use **typed relational tables plus an explicit reference-edge index**. A graph database is not required: most needs are joins, lookups, incoming references, and bounded traversals.

The following is a proposed logical model, not a requirement to reproduce the original binary formats:

```text
SourcePack(id, game, edition, build, modSet, extractorVersion, hash)
Resource(id, sourcePackId, kind, sourceKey, displayName, rawRecord)
ReferenceEdge(fromId, toId, relationType, fieldPath, resolutionStatus)

Creature, Item, Spell, Ability, Effect
AnimationSet, AnimationClip, AnimationFrame
Sound, SoundEvent
RuleDefinition, AIScript, AICondition, AIAction, LootTable, LootEntry

Project, OriginalEntity, DesignNote, Scenario, Experiment, Result
```

Use stable internal IDs. Store original resource identifiers separately and resolve them in the context of their source pack. Preserve edition, installation/mod context, importer version, and input hashes so a later import does not silently redefine an existing reference.

| Domain | Preserve explicitly | Important links |
|---|---|---|
| Creatures | Base statistics, equipment slots, abilities, scripts, source overrides | Items, spells, animation sets, sound sets, AI, loot |
| Items | Passive effects, activated abilities, restrictions, charges, costs | Abilities, effects, projectiles, icons, sounds |
| Spells | Targeting, timing, range, area, abilities, effect ordering | Effects, secondary spells, visuals, sounds |
| Animations | Clip/action, direction, ordered frames, timing, frame bounds, anchors | Creature appearances and event markers |
| Sounds | Asset identity, format, duration when known, event role | Cast, impact, attack, death, ambience |
| Rules, AI, loot | Conditions, actions, weights, priorities, timing, provenance | Resources read, produced, selected, or modified |

This structure lets one resource appear in several useful views without duplicating its definition. Treat calculated statistics and summaries as derived data that can be rebuilt.

### Case study: DLTCEP's warnings argue against destructive normalization

DLTCEP's consistency-checking documentation distinguishes potential crashes, visual problems, unnoticed issues, and deliberate tweaks; it also acknowledges false reports. [4_organize_data_as_a_versioned_resource_graph[0]] [5] The lesson is not that validation is unreliable. It is that validation needs context and severity.

For your imports, retain both the raw source value and its interpreted meaning. Flag unsupported opcodes, unresolved links, suspicious ranges, and uncertain parsed logic without replacing them with guessed defaults. A missing field, an unknown value, and an actual zero must remain distinguishable.

Build separate **BG2 reference**, **IWD2 reference**, and **original-game** rules adapters. Do not force unlike attack, defense, resistance, timing, or effect semantics into one unlabeled numeric column. Cross-game comparisons should state whether they compare raw fields or derived outcomes under a named model.

For the existing CSVs, specify field types explicitly. Preserve string identifiers, distinguish null from empty values, normalize units, and report rejected rows. Split repeated inventories, abilities, effects, and loot entries into child records rather than storing them permanently as comma-separated strings inside cells.

**Decision:** Make every displayed conclusion traceable through a field path to its imported record or original definition. Provenance is a product feature, not just import metadata.

## 5 Make Calculators And Comparisons The Center Of Design

The workbench becomes valuable when it answers **"What happens if I change this?"**, not merely "What value is stored here?"

Build a calculation library independent of React and the database. It should accept explicit definitions and scenario assumptions and return both results and an explanation tree. Cached results should be keyed by the relevant data, rules, and scenario revisions.

| Workbench | Inputs | Useful outputs |
|---|---|---|
| Attack calculator | Attack profile, target defenses, cadence, mitigation | Hit probability, expected damage, damage per time |
| Spell/effect calculator | Targets, area, resistance, duration, stacking policy | Expected damage, control duration, affected-target sensitivity |
| Survivability comparison | Incoming attack profiles, defenses, healing | Survival estimates and defense sensitivity |
| Equipment comparison | Complete loadouts and encounter assumptions | Tradeoffs rather than isolated item rankings |
| Party comparison | Roles, abilities, resource pools, recovery rules | Coverage gaps, resource pressure, encounter outcomes |
| Loot calculator | Weights, conditions, nested tables, duplicate policy | Expected yield, rarity distribution, acquisition estimates |
| Sensitivity explorer | A parameter range and a fixed scenario | Curves, breakpoints, dominance regions |

A single universal "power score" would hide too much. Keep distinct axes such as burst damage, sustained damage, control, mobility, durability, resource consumption, and execution complexity.

### Worked case: a faster weapon can change rank with the target

For an explicitly hypothetical original-game model, start with:

```text
Expected damage per attempt
  = P(normal hit) * E(normal damage after mitigation)
  + P(critical hit) * E(critical damage after mitigation)

Sustained damage per second
  = Expected damage per attempt * attempts per second
```

Here, normal-hit probability excludes critical hits. Accuracy rules, critical behavior, armor, resistance, and timing are inputs to the model, not implicit assumptions imported from either reference game.

Create two original weapon candidates and compare them against the same target profiles. A fast weapon may respond differently to flat per-hit reduction than a slower heavy weapon; a different mitigation model may reverse that result. That is a design hypothesis to test, not a conclusion to hard-code.

Show damage distributions as well as averages. Compute nonlinear mitigation and rounding at the appropriate stage rather than assuming that applying them to average damage is equivalent. For simple cases, enumerate outcomes exactly; use **Monte Carlo simulation** when interacting systems make exact calculation impractical.

### Worked case: a control spell changes the encounter, not just a statistic

Create an original control ability and compare it with a direct-damage alternative. Hold the encounter, party policy, and resource budget fixed. Measure not only damage dealt but incoming damage prevented, enemy actions delayed, interruption, ally exposure, and resource depletion.

Store the experiment with its assumptions and result. If the control ability succeeds only under perfect targeting or cooperative enemy movement, the workbench should make that dependency visible rather than declaring it universally stronger.

Add **baseline versus candidate** comparisons with field-level diffs, derived-stat deltas, charts, and a written design note. Every number should offer a "why?" expansion showing formulas, contributing effects, and unsupported mechanics.

**Decision:** Build attack calculations, side-by-side comparisons, and sensitivity plots before a large visual combat sandbox. They provide earlier answers with fewer hidden assumptions.

## 6 Build A Deterministic Rtwp Lab Not A Full Emulator

Separate three meanings of "player":

- **Asset player:** animation and audio inspection.
- **Rules player:** effect sequences and combat-event playback.
- **Encounter player:** a small isometric tactical test environment.

The first can be useful immediately. The third should remain a deliberately limited laboratory until the rules kernel is trustworthy.

Use the named **Event Queue** pattern to separate event production from processing, and a **fixed-step game loop** or carefully specified discrete-event scheduler for simulation. Do not let rendering frame rate determine attack timing, status expiration, or AI decisions.

| Layer | Initial scope | Useful controls |
|---|---|---|
| Animation viewer | Existing extracted frames | Action, direction, speed, frame step, anchor and bounds overlays |
| Sound viewer | Available audio assets | Audition, loop, event association, missing-asset indication |
| Effect timeline | Supported effect subset | Application order, duration, stacking, expiration, causality |
| Tactical arena | Simple original geometry and party/enemy templates | Pause, issue orders, resume, step, speed, reset |
| Experiment runner | Headless encounter execution | Seed, repetitions, scenario revision, result export |

The tactical arena should support questions about positioning and timing rather than demand a finished game's content pipeline.

### Case study: separate the visual attack from its mechanical event

Godot's reusable-resource approach demonstrates why data definitions need not belong to their visual presentation. [6_build_a_deterministic_rtwp_lab_not_a_full_emulator[0]] [12] Apply that separation to an original attack: windup, mechanical hit, recovery, animation frames, and sound cues should be related but separately inspectable.

The animation viewer can display a frame sequence, while the simulation schedules the hit according to the selected rules. A proposed design change can then test whether a longer windup improves readability without accidentally altering damage cadence. Make the relationship explicit through event markers instead of assuming each animation loop equals one attack.

For reproducibility, store a seeded random generator state, stable event ordering, scenario revision, rules revision, and command log. Resolve equal-time events consistently. Rendering should consume snapshots; it should not mutate authoritative combat state.

The encounter model should eventually cover movement, collision, range, line of sight, projectile travel, friendly fire, target selection, interruption, cooldowns, recovery, status stacking, death, and resource use. Implement a supported subset first and label omitted mechanics in each result.

Parsed AI and loot logic deserve their own inspectors. Show conditions, action priorities, selected branches, and resource references. Run only a deliberately implemented, bounded subset of instructions; imported scripts should not become arbitrary executable code in the application.

**Decision:** Treat simulation output as evidence under a specified model, not proof of original-game fidelity or final-game balance. Automated tests should cover isolated mechanics, reference resolution, deterministic replay, and explicitly chosen invariants.

## 7 Protect Original Content And Ship A Vertical Slice

Use two content zones: **reference packs** and **original projects**. The reference side preserves imported records and assets. The original side contains your own entities, terminology, descriptions, rules, art, audio, and encounter definitions.

A reference link should mean "this informed the design," not "copy this into the game." Renaming imported content is not an adequate original-content workflow. Keep source-pack pointers and design commentary internal, and make shipping exports traverse only approved original dependencies.

| Milestone | Deliverable | Acceptance gate |
|---|---|---|
| Browse | Import your existing CSVs and asset manifests | Search, filters, inspectors, broken-reference report |
| Connect | Relationship index and saved queries | Navigate creature -> item -> ability -> effect and back |
| Compare | Original candidates and calculators | Explainable baseline/candidate results |
| Author | Typed forms, bulk edits, undo/redo, project export | Original data survives export/import and revision review |
| Play | Asset previews and limited combat lab | Reproducible runs with visible unsupported mechanics |
| Collaborate | Optional shared storage and permissions | No loss of local export and recovery capability |

These are sequencing recommendations, not delivery-time estimates. Let each milestone prove a useful workflow before broadening scope.

### Case study: a CastleDB-style experiment needs a portable project

CastleDB explicitly supports local changes, readable JSON, version-control diffs, and committing or reverting experiments. [7_protect_original_content_and_ship_a_vertical_slice[0]] [8] Borrow that workflow for original-game authoring: branch a candidate, edit it, compare results, record the decision, then merge or discard it.

Browser persistence should accelerate that workflow, not replace its durable record. DuckDB's OPFS guidance explicitly warns that storage can be evicted or cleared and should not be the only copy of irreplaceable data. [7_protect_original_content_and_ship_a_vertical_slice[1]] [10] Provide a portable project archive containing definitions, schema version, asset manifest, notes, and experiments, with explicit save/export status.

For deployment, prefer user-local loading of reference packs rather than bundling commercial game assets into the public application. Review applicable game terms, extraction/reverse-engineering restrictions, jurisdiction, and third-party software licenses before redistribution. This is risk-management guidance, not legal clearance.

For performance, prebuild the searchable catalog where practical, index frequent predicates and relationships, lazy-load previews, and avoid decoding every animation at startup. Add measured performance targets after testing representative data and hardware; do not choose a search server on an assumed resource count.

**Decision:** The first complete vertical slice should let you find a reference creature, follow its dependencies, create an original candidate, change a mechanic, inspect the comparison, and export only original content.

## Synthesis

The strongest solution combines several tools' ideas while refusing their unnecessary coupling.

| Approach | Main mechanism | Best scope | Tradeoff and role |
|---|---|---|---|
| Near Infinity-style explorer | Structured resources and nested predicates | Understanding imported content | Excellent navigation model; extend it with design experiments [synthesis[0]] [11] |
| CastleDB-style authoring | Typed sheets and row references | Original data editing | Efficient bulk authoring; supplement with inspectors and calculators [synthesis[1]] [8] |
| Godot-style resources | Reusable nested data objects | Definitions and eventual engine integration | Strong separation of data and presentation; keep export adapters replaceable [synthesis[2]] [12] |
| DLTCEP-style diagnostics | Resource checks and consistency reports | Import quality and dependency repair | Useful warnings require context and severity [synthesis[3]] [5] |
| Analytical SQL | Joins, aggregation, derived views | Search, distributions, comparisons | Choose the engine for measured workloads; browser constraints remain relevant [synthesis[4]] [3] |
| Deterministic combat lab | Explicit rules, schedules, seeds, command history | Tactical hypothesis testing | More actionable than static statistics, but only within declared model coverage |

Three tensions should shape the architecture.

**Faithful reference versus original design:** preserve source meaning on the reference side, but give the original game an independent model. A universal schema that erases differences is less useful than explicit adapters and comparable derived outcomes.

**Spreadsheet speed versus semantic safety:** designers need bulk editing, but effects, AI, and loot are structured relationships. Share one typed model between tables, forms, inspectors, and calculators rather than letting each screen invent its own interpretation.

**Simulation depth versus decision speed:** a faithful emulator is a large project. A small, explainable lab can answer useful questions sooner, provided it reports assumptions and unsupported behavior honestly.

**Bottom line:** build **a local-first React/TypeScript workbench with SQLite-backed search, a versioned resource graph, schema-driven original-data editing, explainable calculators, and a bounded RTwP test lab**. The product is not a prettier archive of BG2 and IWD2. It is a repeatable loop: **discover -> understand -> design -> compare -> test -> export original content**.
