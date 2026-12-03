"""Hop 3 of the creature -> BAM chain: the slot -> BAM-prefix crosswalk.

This table is not derivable. CRE bytes and ``ANIMATE.IDS`` identify the animation slot, but
the BAM *prefix* comes from a mapping classic BG2 hard-codes in its executable and BGEE
externalises into ``<hex slot>.INI``. ``data/anim_slots.csv`` is generated from the published
Infinity Animations chart by ``gen_anim_slots.py`` — REPORTED, not an engine dump — so a row is
a claim until it is spot-checked against one real ``.cre`` and its BAMs.

Rows are keyed by slot only. A creature's resref and a row's symbolic name are recorded for
readability and are never used to look a prefix up.
"""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

from .cre import ANIMATION_SLOT_MAX, format_slot

_REQUIRED_COLUMNS = ("slot", "prefix")
_SLOT = re.compile(r"^(?:0[xX])?([0-9a-fA-F]{1,4})$")
_RESREF_SHAPE = re.compile(r"^[A-Z0-9_-]{1,8}$")
#: The bundled table. Kept beside the package so an installed CLI finds it too.
BUNDLED_CROSSWALK = Path(__file__).resolve().parent / "data" / "anim_slots.csv"


class CrosswalkError(Exception):
    """The crosswalk text is not a table this pipeline can read."""


@dataclass(frozen=True)
class SlotEntry:
    """One slot's row: what the chart calls its type, and the BAM prefix if it has one."""

    type: str | None
    name: str | None
    prefix: str | None


@dataclass(frozen=True)
class Crosswalk:
    source: str
    entries: Mapping[int, SlotEntry]
    warnings: tuple[str, ...] = ()

    def entry_for(self, slot: int) -> SlotEntry | None:
        return self.entries.get(slot)


def parse_crosswalk_csv(text: str, *, source: str = "anim_slots.csv") -> Crosswalk:
    """Parse a ``slot,type,name,prefix`` CSV. Extra columns are ignored, comments allowed.

    A row with an empty ``prefix`` is meaningful: the chart knows the slot and says the
    animation is missing. That is kept as an entry with ``prefix=None`` so the resolver can
    report "known slot, no prefix" instead of "unknown slot".
    """
    numbered = [
        (number, line)
        for number, line in enumerate(text.lstrip("\ufeff").splitlines(), start=1)
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if not numbered:
        raise CrosswalkError(f"{source}: no table rows")
    reader = csv.reader(line for _, line in numbered)
    header = [field.strip().lower() for field in next(reader)]
    missing = [column for column in _REQUIRED_COLUMNS if column not in header]
    if missing:
        raise CrosswalkError(
            f"{source}: header is missing {', '.join(missing)}; needs "
            f"{', '.join(_REQUIRED_COLUMNS)} (got {', '.join(header)})"
        )
    at = {
        column: header.index(column)
        for column in ("slot", "prefix", "type", "name")
        if column in header
    }

    entries: dict[int, SlotEntry] = {}
    warnings: list[str] = []
    for (row_number, _), row in zip(numbered[1:], reader):
        if not row or not any(field.strip() for field in row):
            continue
        if len(row) <= at["prefix"]:
            raise CrosswalkError(f"{source}:{row_number}: row has too few columns: {row!r}")
        raw_slot = row[at["slot"]].strip()
        match = _SLOT.fullmatch(raw_slot)
        if match is None:
            raise CrosswalkError(
                f"{source}:{row_number}: {raw_slot!r} is not a 16-bit slot value"
            )
        slot = int(match.group(1), 16)
        if slot > ANIMATION_SLOT_MAX:
            raise CrosswalkError(f"{source}:{row_number}: slot {raw_slot!r} is out of range")
        raw_prefix = row[at["prefix"]].strip()
        prefix = raw_prefix.upper() or None
        if prefix is not None and not _RESREF_SHAPE.fullmatch(prefix):
            warnings.append(
                f"{source}:{row_number}: {format_slot(slot)} prefix {prefix!r} is not a BAM "
                "resref shape"
            )
        entry = SlotEntry(
            type=_cell(row, at.get("type")),
            name=_cell(row, at.get("name")),
            prefix=prefix,
        )
        previous = entries.get(slot)
        if previous is None:
            entries[slot] = entry
        elif previous.prefix != prefix:
            warnings.append(
                f"{source}:{row_number}: {format_slot(slot)} already maps to "
                f"{previous.prefix or '—'}; kept it"
            )
    return Crosswalk(source=source, entries=entries, warnings=tuple(warnings))


def _cell(row: list[str], at: int | None) -> str | None:
    if at is None or at >= len(row):
        return None
    value = row[at].strip()
    return value or None


def load_crosswalk(path: str | Path | None = None) -> Crosswalk:
    path = Path(path) if path is not None else BUNDLED_CROSSWALK
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        raise CrosswalkError(f"cannot read {path}: {exc}") from exc
    return parse_crosswalk_csv(text, source=path.name)
