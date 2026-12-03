# Infinity Engine mods, builds, and what to borrow

Research pass for the Raven Workbench. Focus: product/UX/data intelligence — what the
community already solved, what players actually care about, and what a workbench can export
that modders and players would use. No game assets or third-party code are copied here.

## 1. The frameworks that endure

| Project | Era / game | What it does | Why it lasted | Idea to borrow | Source |
|---|---|---|---|---|---|
| **WeiDU** | 2002 → now, all IE games | Compiler/installer for DLG/BCS/2DA/CRE/ITM/SPL edits; the `.tp2` module language, TRA translation files, component flags, `WeiDU.log` | It is the only tool that can *packaging + install + uninstall + translate* a mod across classic and EE. Everything else builds on it. | A workbench export should be a **tp2-shaped action list** (COPY / WRITE_ / PATCH_…) rather than a black-box binary, so a modder can audit and re-run it. | weidu.org README |
| **Ascension** | 2001 →, BG2 ToB | Rewrites the ToB finale, tougher set-piece battles, restored Bhaalspawn powers, epilogues | David Gaider's cut content plus DavidW's encounter work; a *content + tactics* bundle with named, individual components | Offer **named, independently selectable components** in any export, not one monolithic blob | gibberlings3.net/mods/quests/ascension |
| **Sword Coast Stratagems (SCS)** | 2007 →, BG1/BG2 | Systematic AI rewrite: spell/proficiency choices, kits, HLAs, enemy scripting; five difficulty tiers; hundreds of targeted encounter components | It changes *behaviour*, not stat inflation, and is explicit about difficulty; highly modular | A **difficulty/behaviour layer** in a spell editor: show "what the AI will do with this spell" (targeting, contingency, pre-buff), with tiers | readme-stratagems |
| **Tweaks Anthology (cdtweaks)** | 2004 →, all IE | Hundreds of small quality-of-life and rules tweaks (grandmastery tables, stacking, gradual drow item decay) | Small, self-describing components; the readme has **comparison tables** of before/after rules | Exportable **rules-diff tables** (current vs proposed values) are documentation modders already expect | readme-cdtweaks_tables |
| **Spell Revisions** | 2010 →, BG2/Tutu/BGT/EE | Rebalances every arcane/divine spell; adds scaling, distinct schools/spheres; documents every change | Design thesis: make all spells viable, keep low-level spells relevant; publishes *full spell lists* and per-spell diffs | A **spell diff view** (vanilla vs edited) + printable spell lists is the artifact players bookmark | gibberlings3.net/mods/spells/spell_rev, gibberlings3.github.io/SpellRevisions |
| **Item Revisions** | 2010 →, BG2 | Fixes/nerfs/buffs items, rewrites descriptions, adds optional rule components (lore-to-identify, encumbrance) | Treats descriptions as part of balance; optional rules as separate components | Item editor should edit **description + stats together** and preview the resulting description text | readme-item_rev |
| **IWD2EE** | 2018 → 2023, IWD2 | "Semi-overhaul": 300+ spells, 1,000+ items revised, 110 new spells, feats, joinable NPCs, QoL (quickloot, load times) | Proves a mod can behave like a remaster: data + UI + QoL in one installable, componentised package | A workbench can be the **authoring half** of such an overhaul: bulk edit, diff, export as components | github.com/RedChimera/IWD2EE |
| **BG1NPC Project** | 2004 →, BG1/Tutu/BGT/EE | Banters, interjections, personal quests, romances for BG1 NPCs; optional music pack | Content depth where the base game had little; separate optional downloads (voices/music) | Keep **heavy media optional** and separate from data exports | github.com/Gibberlings3/BG1NPC |
| **Unfinished Business (BG1/BG2/IWD)** | 2005 → | Restores cut items, quests, encounters, dialogue; documents provenance (design notes, ex-devs) | Restoration with receipts: each component explains what was cut and why | Show **provenance** on restored/edited records ("from design notes", "community restoration") | pocket-plane-group bg1ub, readme-ub_iwd |
| **Divine Remix** | 2007 →, BG2 | Reworks cleric/druid kits and sphere access | Deep rules data, not cosmetics | Kit/sphere editing needs a **rules-aware model**, not free text | (G3 mod index) |

## 2. UI / UX and total conversions

| Project | What it does well | Borrow |
|---|---|---|
| **Lefreut's Enhanced UI (LeUI)** | Unified skin across BG1/SoD/BG2/EET; spellbook redesigned with right-click description on the facing page; item description scroll; inventory/record screens | Two-pane **list + detail** with the description always visible; consistent skin across data types | forums.beamdog.com/discussion/61571, github.com/r-e-d/LeUI |
| **Dragonspear UI++ / Infinity UI++** | HD assets, 4 skins, 16:9 layout, searchable/level-grouped spell menu, improved portrait picker, auto-roller, cheat menu with spell list | **All spells at once, grouped by level, searchable**; a picker that previews portraits at real size | forums.beamdog.com/discussion/87209 |
| **Bubb's Spell Menu Extended** | Searchable spell list by level, mage/cleric filter, monolithic display mode | Spell browser ergonomics: type-to-filter, caster-type facets, no pagination | github.com/Bubb13/Bubbs-Spell-Menu-Extended |
| **EET** | Merges BG1/SoD/BG2/ToB into one game, unified journal, cross-game mod variables | Treat **cross-game identity** as data (stable IDs, preserved variables), not filenames | github.com/Gibberlings3/EET, k4thos EET compatibility list |
| **IWD-in-BG2 / IWDification** | Ports IWD content into the BG2 engine; later became the backbone of IWDEE | Conversions need a **content map + conflict report**, not blind copying | readme-iwdification |
| **Baldur's Gate Reloaded** (NWN2 TC) | Rebuilds BG1 in a different engine: areas, NPCs, quests | Total conversions re-author *data* against a new schema — the same shape our exports should take | (community project docs) |
| **Infinity Mod Forge** | Web install-order builder: 800+ mods, component tags (REC/ADV/COS/CAUTION), conflict rules, WeiDU.log import/export, presets | A **plan/conflict view** and a shareable install list is a proven web-app pattern in this community | gibberlings3.net forums topic 41107 |

## 3. "Builds" — what players actually optimize

Community guides converge on a small set of numbers and constraints:

- **THAC0 / AC** (lower is better), **APR** breakpoints (extra ½ attack at specialisation,
  full attacks at grandmastery, level 7/13 dual-class breakpoints), **saves** by class/level,
  **HP per level**, **weapon proficiency pips**, **kit restrictions**, **HLAs** and their
  prerequisites, **spell slots by level**, **dual vs multi-class timing** (level 9 vs 13),
  **stat requirements** for dual-classing (e.g. 15 STR / 17 INT for Fighter→Mage).
- Party composition advice is role-based: tank, arcane, divine, thief, ranged/DPS, flex.
- Solo runs and no-reload runs care about **early-game power spikes**, **item availability by
  chapter**, and **save-or-die protection**.
- Players want: effective THAC0/AC/APR with gear and buffs, not base values; "what do I gain
  at each level"; kit/dual legality checks; a shareable build string.

Sources: Steam "Game Concepts and Party Building Guide" (id=406868818), Beamdog "Of Blades and
Skalds" class guide (discussion/82414), Beamdog party-guide threads (discussion/41945),
IWDEE party-creation guides (gameplay.tips, Steam 321800), GameFAQs BGEE party guide (faqs/65403).

**Planner implication:** a build sheet is a *derived* view over class tables + kit rules + item
stats. The workbench already indexes items/spells; adding 2DA-derived class/kit tables would
let it compute THAC0/APR/saves/slots and export a build card (JSON + printable table).

## 4. Packaging and metadata conventions

- Distribution is `Setup-MyMod.exe` + `MyMod.tp2` + data, zipped; WeiDU renamed to
  `Setup-<mod>.exe` auto-loads the tp2 and logs to `<mod>.DEBUG`.
- `BEGIN @n DESIGNATED <num>`; components can `REQUIRE_COMPONENT`, `REQUIRE_PREDICATE`
  (`GAME_IS`, `FILE_EXISTS_IN_GAME`), and `MOD_IS_INSTALLED`/`INSTALL_ORDER` gate behaviour.
- Translations live in `.tra` files (`@1 = ~text~`), referenced by number, so the same tp2
  installs in any language.
- `WeiDU.log` is the installed-state ledger (`~TP2~ #lang #component // Name`); installers
  (Project Infinity, mod_installer) read and write it. Dynamic Install Order metadata
  (`AFTER = ...`) is expressed in the tp2.
- Unique resource prefixes (e.g. `W#`, `dw#`) are reserved community-wide to avoid collisions.

Sources: weidu.org README (§7.8 TRA, §10/13 distribution, MOD_IS_INSTALLED), G3 WeiDU course
chapters 3–4, dark0dave/mod_installer README.

## 5. What an export from this workbench should look like

Two artifacts, both plain text, both diffable:

1. **`raven-pack.json`** (authoring/portable):
   ```json
   {
     "schema": 1,
     "generator": "Raven Workbench",
     "game": "bg2",
     "spells": [{
       "resref": "RVEN01", "name": "Emberlance Prime", "level": 7, "school": "Evocation",
       "castTime": 3, "range": 60,
       "effects": "2d6 fire damage ...",
       "animation": { "source": "emberlance.bam", "sequence": "Charge", "fps": 12 },
       "sound": { "source": "cue-arcane.wav", "durationMs": 1400 },
       "provenance": { "editedAt": "…", "base": "demo" }
     }]
   }
   ```
2. **`setup-raven.tp2` snippet** (modder-consumable), generated from the same model:
   ```weidu
   BACKUP ~raven/backup~
   AUTHOR ~you~
   BEGIN @100 DESIGNATED 0
   COPY ~raven/spells/rven01.spl~ ~override/rven01.spl~
     SAY NAME1 @101
     SAY DESC  @102
   ```
   A BAM export pairs with `COPY ~raven/bam/emberlance.bam~ ~override/emberlance.bam~`.
   The JSON is the source of truth; the tp2 is a projection. That keeps the workbench honest:
   it never claims to install anything itself.

## 6. Ten feature ideas, ranked

| # | Idea | Impact for a modder | Effort | Precedent |
|---|---|---|---|---|
| 1 | **Spell diff view** (vanilla vs edited, field-by-field, with changed-value highlighting) | Very high — review before export | M | Spell Revisions documentation, Tweaks tables |
| 2 | **tp2 snippet + JSON export pair** for spells/sprites | Very high — bridges to the actual install pipeline | M | WeiDU distribution conventions |
| 3 | **Searchable, level-grouped spell browser** with caster-type facets | High — the #1 UI complaint in vanilla | S | Bubb's Spell Menu, Infinity UI++ |
| 4 | **Item editor with live description preview** | High — descriptions are balance | M | Item Revisions |
| 5 | **Build planner card** (THAC0/AC/APR/saves/slots from class+kit+gear) | High — shareable, community-native artifact | L | Build guides, class guides |
| 6 | **Component/provenance metadata** on every export ("restored", "rebalanced", "original") | Medium-high — trust and credit | S | Unfinished Business, Ascension |
| 7 | **Install-order/conflict notes** for generated content (what it expects to find) | Medium — avoids support threads | M | Infinity Mod Forge, EET compat list |
| 8 | **Two-pane list+detail layout everywhere** (spellbook metaphor) | Medium — familiarity | S | LeUI spellbook |
| 9 | **Portrait/icon picker at real size with integer zoom** | Medium — the workbench already does this for sprites | S | Infinity UI++ portrait picker |
| 10 | **Bulk edit + review queue** (select many spells, apply a rule, review diffs) | Medium — the IWD2EE-scale workflow | L | IWD2EE, Spell Revisions |

## 7. What not to copy

- **Do not ship game data.** Extracted BAM/WAV/TLK/2DA from BG2/IWD2 is copyrighted; mods
  distribute *patches and original content*, not the assets. The workbench must keep loading
  from the user's own install and never bundle it.
- **Do not vendor mod code** (WeiDU is GPL; individual mods have their own terms). Reading a
  tp2 for conventions is fine; copying macros/components wholesale is not.
- **Do not re-host mod archives** or translations without permission; link to the authors.
- **Credit restoration sources** (design notes, ex-developer interviews) rather than presenting
  cut content as original.
- **No paid-asset laundering**: "credit" does not cure a licence that forbids redistribution.
- **Avoid claiming compatibility** with SCS/EET/Project Infinity without testing against their
  actual predicates.

## Sources

- WeiDU README: https://weidu.org/WeiDU/README-WeiDU.html
- A Course in WEIDU (DavidW): https://gibberlings3.github.io/Documentation/readmes/weiducourse/weiducourse_3.html
- Ascension: https://www.gibberlings3.net/mods/quests/ascension
- SCS readme: https://gibberlings3.github.io/Documentation/readmes/readme-stratagems.html
- Tweaks Anthology tables: https://gibberlings3.github.io/Documentation/readmes/readme-cdtweaks_tables.html
- Spell Revisions: https://www.gibberlings3.net/mods/spells/spell_rev and https://gibberlings3.github.io/SpellRevisions/
- Item Revisions: https://gibberlings3.github.io/Documentation/readmes/readme-item_rev.html
- IWD2EE: https://github.com/RedChimera/IWD2EE
- BG1NPC: https://github.com/Gibberlings3/BG1NPC
- Unfinished Business: https://github.com/Pocket-Plane-Group/bg1ub, https://gibberlings3.github.io/Documentation/readmes/readme-ub_iwd.html
- LeUI: https://forums.beamdog.com/discussion/61571/mod-lefreuts-enhanced-ui-for-bg1ee-sod-bg2ee-and-eet
- Infinity UI++: https://forums.beamdog.com/discussion/87209/mod-infinity-ui-v1-22
- Bubb's Spell Menu: https://github.com/Bubb13/Bubbs-Spell-Menu-Extended
- EET: https://github.com/Gibberlings3/EET
- IWDification: https://gibberlings3.github.io/Documentation/readmes/readme-iwdification.html
- Infinity Mod Forge: https://www.gibberlings3.net/forums/topic/41107-infinity-mod-forge-web-based-install-order-builder
- Build guides: https://steamcommunity.com/sharedfiles/filedetails?id=406868818, https://forums.beamdog.com/discussion/82414/of-blades-and-skalds-a-baldurs-gate-1-2-class-guide, https://forums.beamdog.com/discussion/41945/first-playthrough-simple-character-party-guide-please
- WeiDU.log tooling: https://github.com/dark0dave/mod_installer
- Licensing: https://content.luanti.org/help/copyright/, https://pulsegeek.com/articles/legal-use-of-assets-in-mods-rights-fair-use-credit
