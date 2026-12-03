#!/usr/bin/env python3
"""Regenerate ``ravenpack/data/anim_slots.csv`` from the Infinity Animations slots chart.

The chart is one HTML table with a row per animation slot and the columns
``Type | hex | Name (ANIMATE.IDS) | BAM | EE | ToB | …``. This script keeps the ``hex``,
``Type``, ``Name`` and **BAM** cells, turns the chart's NO/MISS/UNKNOWN markers into an empty
prefix, and writes a deterministic CSV. Its header carries the chart URL and the SHA-256 of the
exact bytes it was generated from, so the committed table can be re-derived instead of trusted.

    python3 gen_anim_slots.py                    # fetch the chart, rewrite the bundled CSV
    python3 gen_anim_slots.py --check            # fetch, exit 1 if the bundled CSV is stale
    python3 gen_anim_slots.py --chart saved.html # parse a saved copy (offline audit)

Two parsing rules matter, and both are why this is a script rather than a transcription:

- Some rows use ``colspan`` for the availability columns, so cell positions only line up after
  the span is expanded. Rows that are not expanded lose their slot's prefix.
- A BAM cell can hold ``NO``/``MISS``/``UNKNOWN`` rather than a prefix. Those become an empty
  prefix, never the literal word.

Stdlib only, like the rest of the package.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import html
import io
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from ravenpack.cre import format_slot
from ravenpack.crosswalk import BUNDLED_CROSSWALK, CrosswalkError, parse_crosswalk_csv

CHART_URL = (
    "https://gwendolynefreddy.github.io/docs/spellholdstudios/"
    "infinityanimations/documentation/ia_animations_ref_chart.html"
)

_TABLE = re.compile(r"<table\b.*?</table>", re.S | re.I)
_ROW = re.compile(r"<tr\b.*?</tr>", re.S | re.I)
_CELL = re.compile(r"<t[dh]\b([^>]*)>(.*?)</t[dh]>", re.S | re.I)
_COLSPAN = re.compile(r"colspan\s*=\s*[\"']?(\d+)", re.I)
_TAG = re.compile(r"<[^>]+>")
_SLOT = re.compile(r"^0[xX]([0-9A-Fa-f]{4})$")
_PREFIX = re.compile(r"^[A-Za-z0-9_-]{1,8}$")
#: The chart writes these where a slot has no BAM rather than leaving the cell empty.
_NO_BAM = frozenset({"NO", "MISS", "UNKNOWN"})

_HEADER = """\
# Slot -> BAM prefix crosswalk, generated from the Infinity Animations slots chart.
# Source: {url}
# chart sha256: {digest}
# Regenerate with tools/ravenpack/gen_anim_slots.py -- do not hand-edit: this table is derived.
# type/name are the chart's Type and Name (ANIMATE.IDS) cells, kept for readability only; the
# lookup is by slot. An empty prefix means the chart gives the slot no BAM (it writes NO, MISS,
# UNKNOWN or nothing there), so it stays an entry and is never filled in by guesswork.
# The chart's per-game availability columns and its EE prefix column are not transcribed.
# REPORTED, not an engine dump: spot-check ANKHEG -> MAKH against a real .cre before trusting it.
slot,type,name,prefix
"""


class ChartError(Exception):
    """The HTML is not the slots chart this script can read."""


@dataclass(frozen=True)
class SlotRow:
    slot: int
    type: str
    name: str
    prefix: str | None


@dataclass(frozen=True)
class Chart:
    slots: tuple[SlotRow, ...]
    #: (slot, raw cell) for every row whose BAM cell holds a marker instead of a prefix.
    no_bam: tuple[tuple[int, str], ...] = ()
    #: Slots the chart lists more than once, merged into one row.
    duplicates: tuple[int, ...] = ()

    @property
    def with_prefix(self) -> int:
        return sum(1 for row in self.slots if row.prefix is not None)


def _text(cell: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(_TAG.sub(" ", cell))).strip()


def _grid(page: str) -> list[list[str]]:
    """The table as rows of cell text, with ``colspan`` expanded to empty cells."""
    table = _TABLE.search(page)
    if table is None:
        raise ChartError("no <table> in the page: this is not the chart")
    grid: list[list[str]] = []
    for raw in _ROW.findall(table.group(0)):
        cells: list[str] = []
        for attrs, body in _CELL.findall(raw):
            span = _COLSPAN.search(attrs)
            cells.append(_text(body))
            cells.extend([""] * (int(span.group(1)) - 1 if span else 0))
        grid.append(cells)
    return grid


def _columns(grid: list[list[str]]) -> tuple[int, dict[str, int]]:
    """The index of the header row and the columns to read, found by their labels."""
    for start, row in enumerate(grid):
        if "Type" not in row or "hex" not in row or "BAM" not in row:
            continue
        name = next((at for at, label in enumerate(row) if label.startswith("Name")), None)
        if name is None:
            break
        return start, {
            "type": row.index("Type"),
            "slot": row.index("hex"),
            "name": name,
            "prefix": row.index("BAM"),
        }
    raise ChartError("no header row with Type, hex, Name and BAM columns")


def parse_chart(page: str) -> Chart:
    """Read the chart's rows. Slots are sorted, and a slot listed twice becomes one row."""
    grid = _grid(page)
    start, at = _columns(grid)
    slots: dict[int, SlotRow] = {}
    no_bam: list[tuple[int, str]] = []
    duplicates: set[int] = set()
    for row in grid[start + 1 :]:
        if len(row) < len(at):
            continue
        match = _SLOT.fullmatch(row[at["slot"]].strip())
        if match is None:
            continue
        slot = int(match.group(1), 16)
        raw = row[at["prefix"]].strip()
        # NO/MISS/UNKNOWN fit the resref shape, so they are excluded before the shape test:
        # a marker is the chart saying "no BAM", never a filename prefix.
        if raw.upper() in _NO_BAM:
            prefix = None
            no_bam.append((slot, raw.upper()))
        else:
            prefix = raw.upper() if _PREFIX.fullmatch(raw) else None
        candidate = SlotRow(
            slot=slot,
            type=row[at["type"]].strip(),
            name=row[at["name"]].strip(),
            prefix=prefix,
        )
        previous = slots.get(slot)
        if previous is None:
            slots[slot] = candidate
            continue
        duplicates.add(slot)
        # Keep the row that names a BAM; a marker or blank cell is not a better answer.
        if previous.prefix is None and prefix is not None:
            slots[slot] = candidate
    if not slots:
        raise ChartError("the table has a header but no slot rows")
    return Chart(
        slots=tuple(slots[slot] for slot in sorted(slots)),
        # Count a marker only where it is the row that survives the merge.
        no_bam=tuple((slot, mark) for slot, mark in no_bam if slots[slot].prefix is None),
        duplicates=tuple(sorted(duplicates)),
    )


def render_csv(chart: Chart, *, digest: str) -> str:
    """The CSV text for ``chart``. The same chart and digest always render the same bytes."""
    out = io.StringIO()
    out.write(_HEADER.format(url=CHART_URL, digest=digest))
    writer = csv.writer(out, lineterminator="\n")
    for row in chart.slots:
        writer.writerow([format_slot(row.slot), row.type, row.name, row.prefix or ""])
    return out.getvalue()


def _fetch() -> bytes:
    request = urllib.request.Request(
        CHART_URL, headers={"User-Agent": "ravenpack-gen-anim-slots/1"}
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def _changes(current: str, generated: str, *, source: str) -> str:
    """A one-line account of how the committed table differs from the chart."""
    try:
        old = parse_crosswalk_csv(current, source=source).entries
    except CrosswalkError as exc:
        return f"existing table is unreadable ({exc})"
    new = parse_crosswalk_csv(generated, source=source).entries
    added = len(set(new) - set(old))
    removed = len(set(old) - set(new))
    shared = set(old) & set(new)
    changed = sum(
        1 for slot in shared if (old[slot].prefix or "") != (new[slot].prefix or "")
    )
    relabelled = sum(
        1
        for slot in shared
        if (old[slot].type, old[slot].name) != (new[slot].type, new[slot].name)
    )
    return (
        f"{changed} prefix change(s), {relabelled} type/name change(s), "
        f"{added} added slot(s), {removed} removed slot(s)"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="gen_anim_slots",
        description="Regenerate the slot -> BAM prefix crosswalk from the Infinity Animations chart.",
    )
    parser.add_argument(
        "--chart",
        type=Path,
        default=None,
        help="parse a saved copy of the chart page instead of fetching it",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=BUNDLED_CROSSWALK,
        help="CSV to write (default: the bundled crosswalk)",
    )
    parser.add_argument(
        "--check", action="store_true", help="do not write; exit 1 if --output is stale"
    )
    args = parser.parse_args(argv)

    try:
        if args.chart is not None:
            data = args.chart.read_bytes()
        else:
            data = _fetch()
        chart = parse_chart(data.decode("utf-8", "replace"))
    except (ChartError, OSError, urllib.error.URLError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    digest = hashlib.sha256(data).hexdigest()
    generated = render_csv(chart, digest=digest)
    print(
        f"chart: {len(chart.slots)} slots, {chart.with_prefix} with a BAM prefix "
        f"(sha256 {digest[:16]}…)"
    )
    if chart.no_bam:
        print(f"  {len(chart.no_bam)} slot(s) marked NO/MISS/UNKNOWN: written with no prefix")
    if chart.duplicates:
        listed = ", ".join(format_slot(slot) for slot in chart.duplicates)
        print(f"  listed twice, merged: {listed}")

    if args.check:
        try:
            current = args.output.read_text(encoding="utf-8")
        except OSError as exc:
            print(f"error: cannot read {args.output}: {exc}", file=sys.stderr)
            return 2
        if current == generated:
            print(f"{args.output} matches the chart")
            return 0
        summary = _changes(current, generated, source=args.output.name)
        print(f"{args.output} is stale: {summary}", file=sys.stderr)
        return 1

    try:
        args.output.write_text(generated, encoding="utf-8")
    except OSError as exc:
        print(f"error: cannot write {args.output}: {exc}", file=sys.stderr)
        return 2
    print(f"wrote {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
