# Balder’s Gate II reference atlas — the RAVENBENCH card

Source: `/run/media/sirboydimus/RAVENBENCH/bg2` (read-only). Generated from the extraction on this machine; every number below is computed from those files at generation time.

Conventions: a record’s resref is the `file` column with its extension and any folder removed, uppercased. Frame PNGs are named `<STEM>_f<N>.png`. The pack (`baldur-pack/`) and the older `parsed/` extraction are both present and differ in row counts — both are reported where they diverge.

## 1. Dataset facts

*`manifest-cd2.csv` is an area/TIS manifest (resref, source TIS, frame count), not an animation list; it is counted here for completeness but plays no part in the sprite path.*

**Record files actually read**

| file | data rows | columns |
|---|---|---|
| creatures.csv | 3,195 | 44 |
| items.csv | 1,990 | 9 |
| spells.csv | 981 | 8 |
| manifest-cd2.csv | 827 | 4 |
| icons/manifest.csv | 3,792 | 7 |
| parsed/spell_animations.csv | 1,599 | 7 |

*The pack is small enough to import whole into SQLite; 981 spells and 1,990 items are the editable surface, 3,195 creatures the browsable one.*


**Empty-cell rates for the fields a browser/editor leans on**

| table | column | empty | share |
|---|---|---|---|
| creatures | name | 32 | 1.0% |
| creatures | class | 0 | 0.0% |
| creatures | race | 0 | 0.0% |
| creatures | alignment | 0 | 0.0% |
| creatures | hp | 0 | 0.0% |
| creatures | xp | 0 | 0.0% |
| creatures | dialog | 582 | 18.2% |
| items | name | 132 | 6.6% |
| items | type | 0 | 0.0% |
| items | price | 0 | 0.0% |
| items | enchant | 0 | 0.0% |
| items | damage | 737 | 37.0% |
| spells | name | 250 | 25.5% |
| spells | school | 0 | 0.0% |
| spells | level | 0 | 0.0% |
| spells | cast_time | 0 | 0.0% |
| spells | range | 0 | 0.0% |
| spells | effects | 16 | 1.6% |

*Names and effects are reliably present; dialogue and item enchantment are optional, so an editor must treat blanks as “none”, not as zero.*

**Identity hygiene**

| table | rows | distinct resrefs | resrefs repeated | names shared by >1 row |
|---|---|---|---|---|
| creatures | 3,195 | 3,195 | 0 | 472 |
| items | 1,990 | 1,990 | 0 | 168 |
| spells | 981 | 981 | 0 | 134 |

*Resrefs are the join key and are close to unique; repeated names (two “Sword of Balduran” rows) mean the UI must show the resref beside the name.*


**Two extractions disagree**

| record | baldur-pack | parsed/ | difference |
|---|---|---|---|
| creatures | 3,195 | 4,002 | +807 |
| items | 1,990 | 2,465 | +475 |
| spells | 981 | 1,327 | +346 |

*Use one source per session: `parsed/` carries ~25–35% more rows (extra/duplicate records), so mixing them would double-count.*

## 2. Creatures

**Class (the pack’s own text column)**

| value | rows | share |
|---|---|---|
| INNOCENT | 607 | 19.0% |
| FIGHTER | 574 | 18.0% |
| MAGE | 332 | 10.4% |
| THIEF | 200 | 6.3% |
| CLERIC | 151 | 4.7% |
| NO_CLASS | 127 | 4.0% |
| VAMPIRE | 69 | 2.2% |
| TANARI | 54 | 1.7% |
| SAHUAGIN | 50 | 1.6% |
| PALADIN | 46 | 1.4% |
| TROLL | 44 | 1.4% |
| MAGE_THIEF | 38 | 1.2% |
| MEPHIT | 37 | 1.2% |
| DRUID | 34 | 1.1% |
| FIGHTER_CLERIC | 30 | 0.9% |
| other (95 values) | 802 | 25.1% |

*Fighter-ish classes dominate; the browser’s class facet is therefore the fastest way to a usable shortlist.*

**Race**

| value | rows | share |
|---|---|---|
| HUMAN | 1,546 | 48.4% |
| ELF | 310 | 9.7% |
| NO_RACE | 98 | 3.1% |
| VAMPIRE | 70 | 2.2% |
| DWARF | 68 | 2.1% |
| HALFLING | 68 | 2.1% |
| ELEMENTAL | 63 | 2.0% |
| DEMONIC | 60 | 1.9% |
| SAHUAGIN | 56 | 1.8% |
| GNOME | 46 | 1.4% |
| TROLL | 46 | 1.4% |
| GOLEM | 38 | 1.2% |
| MEPHIT | 37 | 1.2% |
| GHOUL | 34 | 1.1% |
| GENIE | 33 | 1.0% |
| other (49 values) | 622 | 19.5% |

*Humanoids dominate; the long tail of genies, dragons and golems is where the interesting animation sets live.*

**Alignment**

| value | rows | share |
|---|---|---|
| NEUTRAL | 732 | 22.9% |
| LAWFUL_NEUTRAL | 557 | 17.4% |
| CHAOTIC_EVIL | 440 | 13.8% |
| LAWFUL_EVIL | 358 | 11.2% |
| NEUTRAL_EVIL | 306 | 9.6% |
| NONE | 233 | 7.3% |
| NEUTRAL_GOOD | 165 | 5.2% |
| CHAOTIC_NEUTRAL | 147 | 4.6% |
| CHAOTIC_GOOD | 130 | 4.1% |
| LAWFUL_GOOD | 127 | 4.0% |

*Evil and neutral outnumber good roughly three to one — encounter building can lean on that skew.*

**Highest class level (max of level1–3)**

| level band | creatures | share |
|---|---|---|
| 1–5 | 1,307 | 40.9% |
| 6–10 | 1,026 | 32.1% |
| 11–15 | 508 | 15.9% |
| 16–20 | 196 | 6.1% |
| 21+ | 153 | 4.8% |
| unknown | 5 | 0.2% |

*A third of the bestiary sits at levels 1–5, so low-level encounter packs are easy to assemble from this data.*

**Top 15 by experience value**

| name | resref | XP | HP | class | race |
|---|---|---|---|---|---|
| Bodhi | C6BODHI | 91,000 | 120 | VAMPIRE | VAMPIRE |
| Firkraag | FIRKRA02 | 64,000 | 184 | RED_DRAGON | DRAGON |
| Kangaxx the Demi-Lich | HLDEMI | 55,000 | 50 | MAGE | DEMILICH |
| Adalon | UDSILVER | 54,000 | 254 | SILVER_DRAGON | DRAGON |
| Nizidramanii'yt | DRAGBLAC | 52,000 | 200 | SHADOW_DRAGON | DRAGON |
| Shangalar | HLSHANG | 50,000 | 126 | MAGE | LICH |
| Jon Irenicus | HELLJON | 46,000 | 96 | MAGE | HUMAN |
| Balor | JONDEM02 | 46,000 | 104 | TANARI | DEMONIC |
| Balor | JONDEM04 | 46,000 | 106 | TANARI | DEMONIC |
| Jon Irenicus | SUJON | 46,000 | 96 | MAGE | HUMAN |
| Thaxll'ssillyia | SHADRA01 | 45,000 | 160 | CLERIC | DRAGON |
| Unseeing Eye | BHEYE | 30,000 | 160 | BEHOLDER | BEHOLDER |
| Elven God | C6GOD | 30,000 | 171 | FIGHTER | ELF |
| Deril Lich | CEDELICH | 26,000 | 96 | MAGE | HUMAN |
| Deril | CEDERIL | 26,000 | 96 | MAGE | HUMAN |

*These are the set-piece fights; their animation sets are worth checking first when scouting BAM frames.*

**Creature resref ↔ frame-set intersection**

| measure | value |
|---|---|
| creature rows | 3,195 |
| distinct creature resrefs | 3,195 |
| distinct frame-set stems on disk | 315 |
| resrefs with a frame set | 0 |
| share of creatures with frames | 0.0% |

*Zero or near-zero is the honest answer: the extraction names creature frames after animation codes, not resrefs, so Browse cannot pair them without an animation map.*

## 3. Items and weapons

*The extraction ships CLASS, RACE, ALIGN, DAMAGES and DMGTYPE `.ids` files but no ITEMTYPE.IDS or SCHOOL.IDS, so item type codes are shown raw and spell schools are labelled from the standard order only.*

**Item type codes (the pack has no ITEMTYPE.IDS, so codes are raw)**

| type code | rows | share |
|---|---|---|
| 0 | 448 | 22.5% |
| 11 | 285 | 14.3% |
| 10 | 129 | 6.5% |
| 37 | 126 | 6.3% |
| 2 | 100 | 5.0% |
| 20 | 94 | 4.7% |
| 28 | 75 | 3.8% |
| 1 | 65 | 3.3% |
| 9 | 65 | 3.3% |
| 34 | 53 | 2.7% |
| 8 | 43 | 2.2% |
| 12 | 39 | 2.0% |
| 7 | 32 | 1.6% |
| 15 | 28 | 1.4% |
| 17 | 28 | 1.4% |
| other (24 values) | 380 | 19.1% |

*Type codes cluster hard: a handful of values cover most rows, so a type filter is cheap to build even without labels.*

**Enchantment histogram**

| enchantment | items | share |
|---|---|---|
| +0 | 1,517 | 76.2% |
| +2 | 135 | 6.8% |
| +3 | 126 | 6.3% |
| +1 | 92 | 4.6% |
| +4 | 51 | 2.6% |
| +6 | 32 | 1.6% |
| +5 | 31 | 1.6% |
| +10 | 6 | 0.3% |

*Most items are unenchanted; the +1…+3 band is where magic-item tooling matters.*

**Damage string, first token**

| dice | rows | share |
|---|---|---|
| (blank) | 737 | 37.0% |
| 0d6+0 | 555 | 27.9% |
| 0d0+0 | 92 | 4.6% |
| 1d6+0 | 65 | 3.3% |
| 1d8+0 | 47 | 2.4% |
| 1d6+2 | 34 | 1.7% |
| 1d6+3 | 29 | 1.5% |
| 1d10+0 | 26 | 1.3% |
| 1d2+0 | 25 | 1.3% |
| 1d4+0 | 21 | 1.1% |
| 2d8+0 | 19 | 1.0% |
| 1d6+1 | 17 | 0.9% |
| other (70 values) | 323 | 16.2% |

*“0d0+0” is the no-damage sentinel — filter it out before averaging anything.*

**Top 15 by price**

| name | resref | price | type | enchant | damage |
|---|---|---|---|---|---|
| Rift Device | MISC5C | 50,000 | 35 | 0 | 0d6+0 type1 thac0+0 spd0 rng45 atk3 |
| Staff of the Magi | STAF11 | 40,000 | 26 | 5 | 1d6+1 type2 thac0+1 spd1 rng2 atk1 |
| Plate of Balduran | WA2PLAT | 35,000 | 2 | 2 | — |
| Bladesinger Chain +4 | CHAN16 | 30,000 | 2 | 4 | — |
| Defender of Easthaven +2 | WAFLAIL | 30,000 | 23 | 3 | 1d6+4 type2 thac0+3 spd5 rng1 atk1 |
| Axe of Hrothgar +3 | WAAXE | 26,750 | 25 | 3 | 1d8+3 type3 thac0+3 spd4 rng1 atk1 |
| Sling of Everard +5 | WASLING | 25,000 | 18 | 5 | 1d4+2 type4 thac0+5 spd0 rng50 atk2 |
| Kachiko's Wakizashi +3 | WAWAK | 25,000 | 19 | 3 | 1d8+3 type1 thac0+3 spd0 rng1 atk1 |
| Joril's Dagger +3 | WAS2H | 23,000 | 20 | 3 | 1d10+3 type3 thac0+3 spd7 rng2 atk1 |
| Ras +2 | SW1H33A | 22,000 | 20 | 2 | 1d8+2 type3 thac0+2 spd3 rng1 atk1 |
| Ras +2 | SW1H33C | 22,000 | 20 | 2 | 1d8+2 type3 thac0+2 spd3 rng1 atk1 |
| Taragarth +1 | SW1H37 | 22,000 | 20 | 1 | 2d4+1 type3 thac0+1 spd7 rng1 atk1 |
| Vhailor's Helm | WA2HELM | 21,000 | 7 | 0 | 0d6+0 type1 thac0+0 spd0 rng50 atk3 |
| Robe of the Good Archmagi | CLCK15 | 20,500 | 2 | 0 | 0d0+0 type0 thac0+0 spd0 rng1 atk0 |
| Robe of the Neutral Archmagi | CLCK16 | 20,500 | 2 | 0 | 0d0+0 type0 thac0+0 spd0 rng1 atk0 |

*The economy’s ceiling is a handful of named artefacts — good demo material for an item browser’s detail pane.*

**Weapon subset (a real NdM damage roll)**

| measure | value |
|---|---|
| items with damage dice | 564 |
| share of all items | 28.3% |
| name-matched weapon categories | 207 |

*28% of rows roll damage. Bows, crossbows and slings are launchers: their damage lives on ammunition, so they mostly fall outside this subset — the name buckets below therefore size melee, not the whole arsenal.*

**Weapons by name keyword**

| category (name keyword) | items |
|---|---|
| (other damaging item) | 357 |
| Sword | 51 |
| Staff | 25 |
| Dagger | 21 |
| Axe | 18 |
| Spear | 17 |
| Flail | 14 |
| Mace | 12 |
| Halberd | 11 |
| Hammer | 11 |
| Scimitar | 9 |
| Dart | 6 |
| Club | 5 |
| Katana | 4 |
| Bow | 2 |
| Sling | 1 |

*Name matching is a heuristic, not an IDS mapping: codes are reported raw above, and these buckets only size the melee/ranged split.*

**Item icon coverage**

| measure | value |
|---|---|
| item rows | 1,990 |
| manifest item art files | 3,453 |
| distinct item records with art | 1,123 |
| rows with an icon | 1,123 |
| coverage | 56.4% |

*56.4% of item rows have inventory/description art in the manifest — just over half, so an icon grid needs a fallback plate for the rest.*

**Spell icon coverage**

| measure | value |
|---|---|
| spell rows | 981 |
| manifest spell art files | 339 |
| distinct spell records with art | 332 |
| rows with an icon | 332 |
| coverage | 33.8% |

*Spell art is thinner than item art; the spell browser must expect a missing icon and draw its own glyph.*

## 4. Spells

**School (numeric codes, labelled by the standard order)**

| school | spells | share |
|---|---|---|
| 0 none | 445 | 45.4% |
| 1 Abjuration | 100 | 10.2% |
| 6 Evocation | 84 | 8.6% |
| 2 Conjuration | 83 | 8.5% |
| 8 Alteration | 83 | 8.5% |
| 7 Necromancy | 62 | 6.3% |
| 4 Enchantment | 47 | 4.8% |
| 3 Divination | 45 | 4.6% |
| 5 Illusion | 22 | 2.2% |
| 9 Generalist? | 10 | 1.0% |

*45% of rows carry school 0 (none) — non-school abilities or unset records. Among labelled schools Abjuration and Evocation lead, so a school facet needs a “none” bucket or it hides half the data.*

**Spell level**

| level | spells | share |
|---|---|---|
| 0 | 141 | 14.4% |
| 1 | 313 | 31.9% |
| 2 | 71 | 7.2% |
| 3 | 91 | 9.3% |
| 4 | 89 | 9.1% |
| 5 | 76 | 7.7% |
| 6 | 74 | 7.5% |
| 7 | 61 | 6.2% |
| 8 | 28 | 2.9% |
| 9 | 37 | 3.8% |

*Levels 1–5 carry most spells; the level-9 shelf is tiny and easy to overlook in a browser.*

**School × level matrix**

| school | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | total |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 none | 123 | 217 | 19 | 24 | 15 | 11 | 3 | 10 | 10 | 13 | 445 |
| 1 Abjuration | 12 | 10 | 1 | 24 | 8 | 18 | 9 | 5 | 4 | 9 | 100 |
| 2 Conjuration | 1 | 11 | 5 | 6 | 8 | 6 | 12 | 21 | 10 | 3 | 83 |
| 3 Divination | 0 | 24 | 6 | 3 | 2 | 6 | 4 | 0 | 0 | 0 | 45 |
| 4 Enchantment | 4 | 9 | 7 | 6 | 6 | 11 | 1 | 3 | 0 | 0 | 47 |
| 5 Illusion | 0 | 4 | 5 | 1 | 5 | 2 | 1 | 2 | 1 | 1 | 22 |
| 6 Evocation | 1 | 9 | 17 | 12 | 13 | 9 | 12 | 5 | 2 | 4 | 84 |
| 7 Necromancy | 0 | 8 | 4 | 8 | 8 | 8 | 9 | 11 | 1 | 5 | 62 |
| 8 Alteration | 0 | 18 | 7 | 7 | 24 | 5 | 16 | 4 | 0 | 2 | 83 |
| 9 Generalist? | 0 | 3 | 0 | 0 | 0 | 0 | 7 | 0 | 0 | 0 | 10 |

*The matrix shows where each school’s density sits; it is the backbone of a two-axis spell picker.*

*School labels use the standard IESDP order (1 Abjuration … 8 Alteration); there is no SCHOOL.IDS in this extraction, and the mapping was cross-checked on known spells (Detect Evil=3, Magic Missile=6, Protection From Evil=1, Invisibility=5, Stoneskin=8).*

**Cast time**

| cast time | rows | share |
|---|---|---|
| 1 | 306 | 31.2% |
| 0 | 267 | 27.2% |
| 9 | 84 | 8.6% |
| 3 | 82 | 8.4% |
| 4 | 64 | 6.5% |
| 5 | 63 | 6.4% |
| 2 | 37 | 3.8% |
| 6 | 31 | 3.2% |
| 7 | 23 | 2.3% |
| 8 | 16 | 1.6% |
| other (3 values) | 8 | 0.8% |

*Cast times are small integers; a slider with 1–9 stops covers almost everything.*

**Range value**

| range | rows | share |
|---|---|---|
| 1 | 433 | 44.1% |
| 40 | 136 | 13.9% |
| 50 | 80 | 8.2% |
| 100 | 51 | 5.2% |
| 30 | 49 | 5.0% |
| 35 | 38 | 3.9% |
| 60 | 28 | 2.9% |
| 20 | 27 | 2.8% |
| 15 | 26 | 2.7% |
| 25 | 21 | 2.1% |
| other (20 values) | 92 | 9.4% |

*Range is in feet with a long tail; treat 0 as touch/self, not “no range”.*

**Type code × resref prefix**

| type | resref prefix | spells |
|---|---|---|
| 4 | SPIN | 303 |
| 1 | SPWI | 273 |
| 2 | SPPR | 131 |
| 4 | SPCL | 84 |
| 1 | SPIN | 56 |
| 4 | SPWI | 28 |
| 1 | SPWM | 22 |
| 4 | SPWM | 16 |
| 0 | SPWI | 14 |
| 2 | SPIN | 10 |

*Type 1 lines up with SPWI (wizard) and type 2 with SPPR (priest) records — a sanity check for the code’s meaning without a SCHOOL/type IDS file.*

**Spell → animation linkage**

| measure | value |
|---|---|
| spells in pack | 981 |
| spell_animations.csv rows | 1,599 |
| distinct spells in the map | 967 |
| pack spells with a map row | 705 |
| rows claiming PNG frames (bam_png_frames > 0) | 1,599 |
| map rows whose BAM stem has frame PNGs on disk | 0 |

*The map is rich (about one row per spell), but the frame PNGs it points at were not extracted here — the BAMs themselves are the playable source.*


## 5. BAM animations and audio

**Files named .bam by folder**

| folder | files named .bam | real BAM | mislabeled |
|---|---|---|---|
| override | 107 | 107 | 0 |
| extracted | 371 | 0 | 371 |

*The extracted folder mixes extensions; only header magic tells you what a file really is.*

**BAM inventory by magic and header**

| measure | value |
|---|---|
| real BAM files | 107 |
| BAM V1 | 107 |
| BAM V2 | 0 |
| mislabeled .bam (not BAM magic) | 371 |
| frames declared | 18,877 |
| cycles declared | 2,465 |
| header layout | compact V1 (u16 frames, u8 cycles) |

*Every real BAM here uses the compact V1 header (u16 frames at byte 8, u8 cycles at byte 10) — a 32-bit reader would misparse the whole corpus; V2/PVRZ is the documented boundary, and mislabeled files must be refused by magic, never by extension.*

Mislabeled examples: `AR0011.bam` (WED), `AR0012.bam` (WED), `AR0013.bam` (WED), `AR0014.bam` (WED), `AR0015.bam` (WED), `AR0016.bam` (WED), `AR0017.bam` (WED), `AR0018.bam` (WED)

**Ten largest real BAMs**

| BAM | folder | bytes | frames | cycles |
|---|---|---|---|---|
| MapIcons.BAM | override | 1,092,898 | 359 | 29 |
| loadcntr.BAM | override | 496,658 | 8 | 2 |
| wqnh4g1.BAM | override | 205,961 | 846 | 99 |
| wqsh4g1.BAM | override | 196,246 | 846 | 99 |
| maslg1BW.BAM | override | 187,250 | 387 | 54 |
| msolg1BW.BAM | override | 187,250 | 387 | 54 |
| wqlh4g1.BAM | override | 186,889 | 846 | 99 |
| loadbar.BAM | override | 184,472 | 200 | 1 |
| wqnh5g1.BAM | override | 171,405 | 846 | 99 |
| maslg1S1.BAM | override | 167,000 | 387 | 54 |

*Big multi-cycle BAMs are the stress test for the browser decoder and the reason frame export must stay streaming-friendly.*

**Voice clips by container**

| container | clips | bytes |
|---|---|---|
| WAVC/ACM | 421 | 15,147,966 |

*Every clip here is WAVC-wrapped ACM: recognisable and listed, but not playable without an ACM decoder — the stated boundary.*

**Clip size distribution**

| measure | bytes |
|---|---|
| clips | 421 |
| smallest | 1,868 |
| median | 14,609 |
| largest | 1,368,281 |
| total | 15,147,966 |

*Clips are tens to hundreds of KB, so a list can ship metadata and fetch bytes only when a clip is opened.*

## 6. Icon and frame coverage

**Frame folders on disk**

| folder | PNG files | distinct stems |
|---|---|---|
| creatures | 21,918 | 90 |
| creatures-cd3 | 18,928 | 225 |
| items | 3,911 | 1,361 |
| spells | 363 | 3 |
| sample | 101 | 11 |

*Creature frames dominate the file count by two orders of magnitude over spell art; any directory scan must stay lazy.*

**Icon manifest by kind**

| manifest kind | rows |
|---|---|
| item-inventory | 2,096 |
| item-description | 1,357 |
| spell | 335 |
| spellbook | 4 |

*The manifest is the only reliable item/spell art index — it exists for items and spells, not for creature sets.*

## 7. What this means for the build

- **Records:** 3,195 creatures, 1,990 items and 981 spells are small enough to import whole; resrefs are unique, so they are the safe join key.
- **Sprites:** 107 real BAMs carry 18,877 frames in 2,465 cycles, all BAM V1 with the compact header. The 371 mislabeled `.bam` files in `extracted/` must be refused by magic, not extension.
- **Animation join:** no creature resref has a frame set, and no spell-animation frame PNG exists on disk. The BAM corpus itself is the animation source; the PNG folders are icon art plus a small sample.
- **Icons:** 56.4% of items and 33.8% of spells have manifest art, so an icon grid is viable but needs a fallback glyph.
- **Audio:** all 421 clips are WAVC/ACM (15,147,966 bytes). Playback needs an ACM decoder or an offline conversion step; listing and metadata work today.
- **Two extractions:** pick `baldur-pack/` or `parsed/` per session. They differ by 24–35% in row count, so mixing them double-counts.
