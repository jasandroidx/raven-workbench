#!/usr/bin/env python3
"""Audit ``anim_slots.csv`` against a real Infinity Engine install.

Hops 1-3 are only useful if the crosswalk names BAMs the install actually ships. This reads the
game's ``Chitin.key`` (BAM resrefs, no extraction needed), its ``ANIMATE.IDS``, and every
``.cre`` in a directory, then reports which chart rows a real creature can use:

    python3 audit_install.py --game /media/sd/RAVENBENCH/bg2/game \
        --creatures /media/sd/RAVENBENCH/bg2/extracted

Use the IDS the game actually loads. For BG2+ToB that is ``override/Animate.ids``; the copy in
the BIFs can be older and lacks slots the expansion added. ``--ids`` overrides the guess.

Exit status: 0 when the audit ran, 2 when an input cannot be read. A row that fails is a
finding, not a crash.
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from ravenpack import (
    Crosswalk,
    CrosswalkError,
    IdsError,
    IdsTable,
    KeyFileError,
    load_animate_ids,
    load_crosswalk,
    read_key,
    resolve_cre_file,
)
from ravenpack.cre import CreError, format_slot

#: Rows whose slot the IDS names and whose prefix has BAMs.
HOLDS = "holds"
#: Rows whose slot the IDS names but whose prefix has no BAM anywhere in the key.
NO_STRIP = "no-strip"
#: Rows for a slot the IDS does not name at all (mod or expansion content not in this IDS).
UNLISTED = "unlisted"


@dataclass(frozen=True)
class RowAudit:
    slot: int
    name: str | None
    prefix: str
    bucket: str
    strip: tuple[str, ...]
    ids_name: str | None = None

    @property
    def slot_hex(self) -> str:
        return format_slot(self.slot)

    @property
    def name_matches_ids(self) -> bool:
        return self.ids_name is None or self.ids_name == self.name


def audit_rows(crosswalk: Crosswalk, ids: IdsTable, bams: frozenset[str]) -> list[RowAudit]:
    """Classify every chart row that names a prefix."""
    rows: list[RowAudit] = []
    for slot, entry in sorted(crosswalk.entries.items()):
        if entry.prefix is None:
            continue
        strip = tuple(sorted(ref for ref in bams if ref.startswith(entry.prefix)))
        if slot in ids.entries:
            bucket = HOLDS if strip else NO_STRIP
        else:
            bucket = UNLISTED
        rows.append(
            RowAudit(slot, entry.name, entry.prefix, bucket, strip, ids.entries.get(slot))
        )
    return rows


def _find_ids(game: Path, explicit: Path | None) -> Path:
    if explicit is not None:
        return explicit
    override = game / "override" / "Animate.ids"
    if override.is_file():
        return override
    for candidate in game.glob("*.ids"):
        if candidate.stem.lower() == "animate":
            return candidate
    raise FileNotFoundError(f"no ANIMATE.IDS under {game}; pass --ids")


def _placed(resrefs: set[str], area_dir: Path) -> set[str]:
    """Resrefs that appear NUL-padded in an area file (ARE actor fields are 8 bytes, NUL-filled)."""
    blob = b"".join(path.read_bytes() for path in sorted(area_dir.glob("*.are")))
    return {ref for ref in resrefs if ref.encode("ascii", "replace") + b"\x00" in blob}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="audit_install",
        description="Check anim_slots.csv against a real install's Chitin.key, ANIMATE.IDS and CREs.",
    )
    parser.add_argument("--game", type=Path, required=True, help="the game directory (has chitin.key)")
    parser.add_argument("--ids", type=Path, default=None, help="ANIMATE.IDS (default: override/Animate.ids)")
    parser.add_argument("--creatures", type=Path, default=None, help="directory of .cre files to resolve")
    parser.add_argument("--areas", type=Path, default=None, help="directory of .are files, for placement")
    parser.add_argument("--crosswalk", type=Path, default=None, help="CSV to audit (default: bundled)")
    parser.add_argument("--list", action="store_true", dest="show_list", help="print every failing row")
    args = parser.parse_args(argv)

    key_path = next((p for p in args.game.glob("*") if p.stem.lower() == "chitin" and p.suffix.lower() == ".key"), None)
    if key_path is None:
        print(f"error: no Chitin.key in {args.game}", file=sys.stderr)
        return 2
    try:
        key = read_key(key_path)
        ids_path = _find_ids(args.game, args.ids)
        ids = load_animate_ids(ids_path)
        crosswalk = load_crosswalk(args.crosswalk)
    except (KeyFileError, IdsError, CrosswalkError, FileNotFoundError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    print(f"key   {key_path.name}: {len(key.bifs)} BIFs, {len(key.bams)} BAM resrefs")
    print(f"ids   {ids_path.name}: {len(ids.entries)} slots")
    rows = audit_rows(crosswalk, ids, key.bams)
    buckets = Counter(row.bucket for row in rows)
    print(
        f"chart {len(rows)} prefixed rows: {buckets[HOLDS]} hold, "
        f"{buckets[NO_STRIP]} name a strip the install lacks, "
        f"{buckets[UNLISTED]} name a slot the IDS does not list"
    )

    mismatched = [row for row in rows if not row.name_matches_ids]
    print(f"      {len(mismatched)} chart Name cell(s) disagree with the IDS spelling")

    if args.creatures is not None:
        creatures = []
        errors = 0
        for path in sorted(args.creatures.glob("*.cre")):
            try:
                creatures.append(resolve_cre_file(path, ids=ids, crosswalk=crosswalk, resref=path.stem.upper()))
            except CreError:
                errors += 1
        resolved = [c for c in creatures if c.resolved]
        slots = {c.slot for c in resolved}
        print(f"cres  {len(creatures)} resolved, {len(resolved)} with a prefix, "
              f"{len(slots)} slots, {errors} unreadable")
        orphan = [c for c in resolved if not any(ref.startswith(c.prefix) for ref in key.bams)]
        print(f"      {len(orphan)} creature(s) resolve to a prefix with no shipped BAM")
        if args.areas is not None and orphan:
            placed = _placed({c.resref for c in orphan if c.resref}, args.areas)
            print(f"      {len(placed)} of them appear in an area file")
        if args.show_list:
            for c in orphan:
                print(f"    {c.resref:<9} {format_slot(c.slot)}  {c.name or '—':<18} -> {c.prefix}")

    if args.show_list:
        for row in rows:
            if row.bucket == HOLDS:
                continue
            strip = "strip exists" if row.strip else "no strip"
            print(f"    {row.slot_hex}  {row.name or '—':<24} -> {row.prefix:<9} {row.bucket} ({strip})")
        print("    -- chart Name vs IDS --")
        for row in mismatched:
            print(f"    {row.slot_hex}  chart {row.name!r} vs ids {row.ids_name!r}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
