# Asset inventory

**Measured:** 2026-12-02 on this machine (Ubuntu 26.04.1, `/dev/nvme0n1p2`, 17 GiB free,
Python 3.14.4, rustc 1.99.1).
**Scope:** every art/data source the Phase 1–3 pipeline needs, what it actually contains,
and what is missing. Text only — no game bytes are copied into this repo.

Every number below is tagged:

- **VERIFIED** — I ran the command shown and read the output on this machine.
- **REPORTED** — it comes from a document or an earlier session's notes; I could not
  confirm it here, and I say why.

This file is written by the data lane and is the Phase 0 inventory gate. It is not a
contract: the emitted shapes live in [`PACK-CONTRACT.md`](./PACK-CONTRACT.md).

---

## 1. Sources that exist on this machine

| Path | What it is | Size | VERIFIED state |
|---|---|---|---|
| `~/Downloads/baldur/` | The usable pack: 4 record CSVs, the icon manifest, 3,891 decoded PNGs, research notes | 23,950,254 bytes logical (`du -sh` says 32M because of block allocation) | **VERIFIED** — 3,927 files total |
| `~/Downloads/wqnh5ca.BAM` | One `BAM V1` file, magic verified from its first bytes | 62,538 bytes | **VERIFIED** exists; provenance **unverified** (not from a documented extraction step) |
| `~/bg2/` | `BGMain.exe` + `.crush/crush.db` | 7,405,614 bytes exe | **VERIFIED** — no `extracted/`, no BAMs, no data |
| `~/bg2-extract.log` | Log of a failed `tar` extraction | 265,997 bytes, 4,076 lines | **VERIFIED** — see §6 |
| `/mnt/sd-studio` | Mount point the plan names | empty | **VERIFIED** — `mountpoint` says *not a mountpoint*; no card is mounted |
| `~/Downloads/baldur.…tar` / any tarball | The 13.9 GiB workspace snapshot | — | **NOT PRESENT** — see §5 |
| `muse` (100.74.31.42) | Candidate render farm | — | **UNREACHABLE** — gate failed, see §4 |

`find` used for the size probes, all read-only:

```bash
find ~ /tmp /var/tmp /opt -xdev -maxdepth 7 -type f -iname '*.tar*' -size +500M -printf '%s %p\n'
find ~ /tmp /var/tmp -xdev -type f -size +10G -printf '%s %p\n'
```

Both returned nothing: there is **no tarball and no file over 10 GiB** on this machine.

---

## 2. `~/Downloads/baldur` — file census (VERIFIED)

```bash
find ~/Downloads/baldur -type f -printf '%f\n' | awk -F. 'NF>1{print tolower($NF)} NF==1{print "(none)"}' | sort | uniq -c | sort -rn
```

| Extension | Files |
|---|---:|
| `.png` | 3,891 |
| `.c` | 21 (Ghidra decompile dumps) |
| `.md` | 7 (research notes) |
| `.csv` | 5 |
| `.html` | 1 (`icons/gallery.html`) |
| `.gitignore`, `project-id` | 2 |
| **Total** | **3,927** |

PNG bytes: **21,746,856** (`find … -printf '%s\n' | awk '{s+=$1}'`).

### The five CSVs

| File | Data rows | Columns | Role it satisfies |
|---|---:|---:|---|
| `creatures.csv` | 3,195 | 44 | `creature` (all required columns present) |
| `items.csv` | 1,990 | 9 | `item` |
| `spells.csv` | 981 | 8 | `spell` |
| `manifest-cd2.csv` | 827 | 4 (`resref,source_file,frames,cycles`) | `animation` |
| `icons/manifest.csv` | 3,792 | 7 (`png,resref,kind,source,name,frames,size`) | `icon` |

Row counts are `wc -l` minus the header, cross-checked with `csv.DictReader`.
There is **no `animations.csv`** (the contract's pipeline-emitted summary) — the only
animation data is `manifest-cd2.csv`, which is a source manifest, not a rendered summary.

### Caveat on `manifest-cd2.csv`'s `source_file` column

All **827** values end in `.tis`:

```bash
python3 -c "import csv,collections; rows=list(csv.DictReader(open('manifest-cd2.csv')));
print(collections.Counter(r['source_file'].rsplit('.',1)[-1].lower() for r in rows))"
# {'tis': 827}
```

That label is wrong. `scripts/check-bam-signatures.mjs` exists precisely because these are
BAMs (each row has `frames` and `cycles`), so the extension is a pipeline bug to fix, not a
type to trust. The manifest is still the animation role today because the required columns
are right; the label is not evidence and must not be used to infer file type.

---

## 3. Icon art: what is actually there (VERIFIED)

`icons/` holds 3,891 PNGs and one 3,792-row manifest.

| Folder | Files | PNG bytes |
|---|---:|---:|
| `icons/items/` | 3,453 | 21,069,890 |
| `icons/spells/` | 337 | 320,690 |
| `icons/sample/` | 101 | 356,276 |

Manifest kinds, by row:

| `kind` | Rows | Distinct `png` values |
|---|---:|---:|
| `item-inventory` | 2,096 | 2,096 |
| `item-description` | 1,357 | 1,357 |
| `spell` | 335 | 335 |
| `spellbook` | 4 | 4 |
| **Total** | **3,792** | **3,790** (2 duplicate paths) |

**Path resolution:** the manifest's `png` values are relative to `icons/`
(`items/CLEAT04_f0.png`), not to the pack root. Resolved that way, **3,790 of 3,790 distinct
paths exist — zero missing**. Resolving against the pack root would report all 3,790 missing,
which is a reader bug, not missing art.

**3,891 PNGs on disk vs 3,790 manifest paths = 101 unlisted files**, exactly the contents of
`icons/sample/` (GUI button frames: `GUIBTACT` 66, `GUIBTBUT` 24, plus one-offs such as
`NSOLG2`, `NIROG2`, `MSKBSC`, `MOR5SD`, `MNO1SD`). Sample art is not joined to any record.

### Coverage against the records

Join is on `source` (the `.itm`/`.spl` the art draws), never on `resref`:

| Measure | Covered | Of | Share |
|---|---:|---:|---:|
| Items with an **inventory** icon | **1,112** | 1,990 | 55.9% |
| Items with **description** art | 728 | 1,990 | 36.6% |
| Items with **any** item art | **1,123** | 1,990 | 56.4% |
| Items with neither | 867 | 1,990 | 43.6% |
| Spells with spell art (`spell` + `spellbook`) | **332** | 981 | 33.8% |

The 1,112 figure matches the number previously quoted for inventory icons. 1,123 is the
honest "has some picture" number and is 11 higher because 11 items have description art and
no inventory icon. Report whichever the UI means, and say which.

### The "frame-like PNGs" are icon frames, not animations

```bash
find ~/Downloads/baldur -type f -iname '*_f[0-9]*.png' | wc -l          # 2,915
find ~/Downloads/baldur -type f -iname '*_f[0-9]*.png' -printf '%f\n' \
  | sed -E 's/_f[0-9]+\.png$//' | tr 'a-z' 'A-Z' | sort -u | wc -l      # 1,206
```

| Folder | `<stem>_f<N>.png` files |
|---|---:|
| `icons/items/` | 2,808 |
| `icons/spells/` | 6 |
| `icons/sample/` | 101 |

Largest stems: `GUIBTACT` 66 frames, `GUIBTBUT` 24, then four-frame icon sets
(`ISTAF01`, `IMISC84`, `IBLUN04`, `CXBOW02`–`CXBOW06`). Names are item/GUI icon codes
(`IRODS04_f1.png`), not creature resrefs.

**This matters:** a naive `<stem>_fN.png` scan over this folder produces 2,915 "animation
frames" and 1,206 "animation sets" that are all still images of inventory icons. Any count of
"frames" that comes from globbing this folder is wrong.

---

## 4. The muse gate (VERIFIED, failed)

Commands run exactly as written in the plan, in order:

```bash
tailscale status
tailscale ping muse
nc -z -w 3 100.74.31.42 22
ssh -o BatchMode=yes -o ConnectTimeout=5 muse 'uname -a; df -h; python3 --version'
```

### `tailscale status` — exit 0

```
100.105.183.75  boydscomp               jasonmboyd87@  linux    -
100.72.8.84     airavenstack            jasonmboyd87@  linux    -
100.78.228.65   freebuff-agent          jasonmboyd87@  linux    offline, last seen 3d ago
100.113.26.106  freebuff-cloud          jasonmboyd87@  linux    offline, last seen 10d ago
100.115.236.16  galaxy-a16-5g           jasonmboyd87@  android  -
100.122.120.83  grok-bot-vm-413820329   jasonmboyd87@  linux    offline, last seen 2d ago
100.83.36.97    grokbot-user-413820329  jasonmboyd87@  linux    offline, last seen 1d ago
100.119.82.102  muse-1                  jasonmboyd87@           offline, last seen 5h ago
100.74.31.42    muse                    jasonmboyd87@           active; relay "nyc", tx 138939976 rx 3099223448
100.85.152.115  openclaw                jasonmboyd87@  linux    active; relay "ams"; offline, last seen 55d ago, tx 6084 rx 0
100.85.8.119    ravenserve              jasonmboyd87@  linux    -
```

`muse` is **active** in the tailnet and carrying traffic. `muse-1` has been offline 5 hours.
Its OS column is blank, so this machine cannot say what muse runs.

### `tailscale ping muse` — exit 0, three timeouts

```
ping "100.74.31.42" timed out
ping "100.74.31.42" timed out
ping "100.74.31.42" timed out
```

No TSMP or direct-path response. Tailscale knows the node but the machine does not answer
tailnet pings.

### `nc -z -w 3 100.74.31.42 22` — exit 1

```
(no output)
```

Exit 1 with no listener message. Combined with the SSH result below, port 22 is refused.

### `ssh -o BatchMode=yes -o ConnectTimeout=5 muse 'uname -a; df -h; python3 --version'` — exit 255

```
ssh: connect to host muse port 22: Connection refused
```

**Result: the gate fails at the first step that needs the machine.** No SSH server is
listening on muse:22; Tailscale SSH is not enabled there either (`tailscale status` shows no
Tailscale SSH marker for it). muse may be alive and doing something else, but it is not a
host I can reach, so **its contents remain REPORTED, not verified**, and it is not the source
of truth today.

I did not install anything on muse, did not enable a remote shell anywhere, and used no sudo.

---

## 5. The 291,051 vs 308,319 frame numbers, reconciled

These count two different things, and only one of them can be checked here.

### 308,319 — VERIFIED

It is the sum of the `frames` column of `manifest-cd2.csv`, i.e. frames the *manifest
declares* for its 827 BAMs:

```bash
python3 - <<'PY'
import csv
rows=list(csv.DictReader(open('/home/sirboydimus/Downloads/baldur/manifest-cd2.csv')))
fr=[int(r['frames']) for r in rows]; cy=[int(r['cycles']) for r in rows]
print(len(rows), sum(fr), sum(cy), min(fr), max(fr))   # 827 308319 42119 9 945
PY
```

- 827 rows, 827 distinct resrefs, no zero-frame row.
- `frames` 9–945, sum **308,319**.
- `cycles` 1–80, sum **42,119**.
- Same two totals the app's `import_summary.animationTotals` reports, because it reads this
  same file through the `animation` role.

### 291,051 — REPORTED, not verifiable here

The source is `~/Downloads/baldur/README.md`, which says:

> `manifest-cd2.csv` — CD2 creature-animation manifest (827 BAMs, 291,051 PNG frames).
> The animation PNGs themselves are 1.3 GB and live on the VM, not in this folder — ask
> Oracle for the tarball if you want them locally.

So 291,051 is a claim about **decoded PNG files that are not on this machine**. There is no
tarball, no corpus directory, and no rendered frame anywhere under `~`, `/tmp` or `/mnt`
(§1, §3). I cannot count them, so I do not treat the figure as fact.

### What the difference means

`308,319 − 291,051 = 17,268` frames (5.6%). Two readings are possible and this machine cannot
choose between them:

1. the manifest over-declares (it repeats frames across directions or counts a shared frame
   once per cycle), so the renderer legitimately emitted fewer files; or
2. the renderer skipped or failed on 17,268 frames and the manifest is right.

**Decision for the build:** treat **308,319 as the declared total** because it is reproducible
from the file the app imports, and treat **291,051 as an unverified claim** about a corpus
that is not present. Do not print either as "frames we have" — the app has zero animation
frames. When the corpus is obtained, count the PNGs and record the number that comes out;
`--verify` (PACK-CONTRACT §`--verify`) then makes a mismatch a hard failure instead of a
footnote.

---

## 6. The failed extraction (VERIFIED)

`~/bg2/` contains only `BGMain.exe` and `.crush/`. `~/bg2-extract.log` explains why:

- 4,076 lines, of which **4,073** are `No space left on device` (plus 3 symlink failures
  under `bg2/venv/`).
- The log ends mid-extraction in `bg2/extracted/` (`UHOGRE05.cre`, `UHRANG01.cre`, …).

So the 13.9 GiB tar was partially extracted onto a disk that filled up, the extraction was
abandoned, and the tar is no longer present. `~/bg2/extracted/` no longer exists, which is
consistent with a cleanup after the failure. The only surviving BAM on the machine is the
single stray `~/Downloads/wqnh5ca.BAM` noted in §1 — usable to sanity-check a decoder's
header/table reading, **not** a pack input, and never to be committed.

---

## 7. Spell-animation tooling (VERIFIED absent)

```bash
find ~ -xdev -maxdepth 6 \( -name 'spell_anim_map.py' -o -name 'render_spell_anims.py' \
  -o -name 'render_spell_anim*.py' -o -name 'spell_anim*' \) -not -path '*/node_modules/*'
```

Returned nothing. There is:

- no `spell_anim_map.py`,
- no `render_spell_anims.py`,
- no `spell_animations.csv` / `spell_anim_map.csv` in the pack,
- no Python environment on this machine holding the extraction tooling.

The only spell→animation data that exists here is the *capability* in
`src/catalog/assets.ts` to read a CSV with `spell_resref` + `bam_resref` headers if the user
supplies one. The data file itself is missing.

---

## 8. What the pack is missing

| Needed for | Missing thing | State |
|---|---|---|
| Creature sprites (Bench) | Any creature animation frames | **Absent.** 0 of 3,891 PNGs are creature frames; the 827 declared BAMs are not decoded here |
| Creature sprites (Bench) | A creature → animation mapping | **Absent.** `manifest-cd2.csv` keys BAM resrefs (`MSNKG1`), not `.cre` resrefs; the extraction has no CRE→animation map |
| Spell animations (Bench) | Spell → BAM map | **Absent** (§7) |
| Spell animations (Bench) | Rendered spell frames | **Absent**; 0 in the pack, corpus not on this machine |
| `animations.csv` (contract) | A pipeline-emitted rendered summary | **Absent.** `manifest-cd2.csv` is the input manifest, not this file |
| Item plates | 867 of 1,990 items have no art at all | Partially present: 1,112 inventory icons, 728 description images, 1,123 any art |
| Spell plates | 649 of 981 spells have no art | Partially present: 332 covered |
| Any art at all | Source BAMs to render from | **Absent locally** except one stray file; the corpus lives on a VM I cannot reach |
| Pack identity | `manifest.json` (packId, hashes, counts) | **Absent.** No checksummed manifest has been produced yet |

Present and usable today: all four record CSVs, the icon manifest and its 3,790 PNGs, and the
827-row animation manifest.

---

## 9. What this means for Phase 1

**Which host can run the render pipeline today: none of the ones reachable from here.**

- This laptop has the toolchain (`python3 3.14.4`, `rustc 1.99.1`, 17 GiB free) but **no BAMs
  to decode** beyond one stray file, so it can build and test the pipeline, not run it over
  the corpus. It also has ~0.7 GiB of free RAM, which is enough for parsing and for a
  single-frame decode, not for transcoding 291k frames.
- `muse` is the intended render host and it **refuses port 22** (§4). Until it has a hardened
  SSH server, it cannot be assigned work and its contents stay unverified.
- `/mnt/sd-studio` has **no card mounted**, so the sneakernet fallback is not available right
  now either.
- `ravenserve` (100.85.8.119) is listed and online, but I did not probe it — that is outside
  this brief. It remains the next candidate after the same gate.

**What must be obtained before Phase 3 (full art coverage) can start:**

1. **The BAM corpus** — the ~550–827 creature BAMs and, ideally, the 291k rendered PNGs, on a
   host with a Linux Python. Either open muse, or mount the SD card, or name another host
   with disk and the extraction.
2. **A creature → animation mapping.** Either extract CRE animation IDs → animation INI/scheme
   → BAM resrefs, or explicitly accept BAM-resref-only sets (`creature:MSNKG1:…`) and say so
   in the manifest. Do not guess from filenames: no `.cre` resref matches any of the 827 BAM
   resrefs here.
3. **A spell → BAM map** (§7), regenerated or re-extracted with the tooling that made
   `manifest-cd2.csv`.
4. **A resolution of the 17,268-frame gap**, decided against the real corpus (§5), so
   `--verify` can pass on a number that is true rather than inherited.
5. **A disk with room.** The extraction already died of ENOSPC at 4,073 files (§6); the next
   attempt needs a target that is checked before it starts.

What can proceed **without** any of that, on this machine, right now:

- the desktop shell (Tauri 2.13) and `ravenpack://` with a synthetic pack;
- the sqlite-wasm export/restore path;
- BAM v1 decoding against synthetic fixtures, plus the one stray `BAM V1` file as a smoke
  check;
- icon work: the 3,790 manifest PNGs resolve and are enough to make Browse real;
- the pipeline package, `--verify`, and its tests, run against synthetic fixtures.

That is Phase 1 and most of Phase 2. Phase 3 is blocked on items 1–5 above, and no amount of
parallelism shortens it.
