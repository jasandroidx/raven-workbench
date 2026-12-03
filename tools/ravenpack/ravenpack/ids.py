"""Hop 2 of the creature -> BAM chain: ``ANIMATE.IDS`` names the animation slot.

An IDS line is a hex value and a symbolic name (``0x7F13 SNAKE``). The IDS names the
*slot*; it never names a BAM, so nothing parsed here may be used to guess a filename. See
``docs/CRE-ANIMATION-CHAIN.md``.

Duplicates are real in IDS files: the same value can carry more than one symbolic name. The
first name wins and the rest are reported as warnings rather than silently dropped.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

_HEX = re.compile(r"^0[xX]([0-9a-fA-F]{1,4})$")
_COMMENT_PREFIXES = ("#", "//", ";")


class IdsError(Exception):
    """The text is not an IDS table this pipeline can read."""


@dataclass(frozen=True)
class IdsTable:
    """``slot -> symbolic name``, with the file it came from named in ``source``."""

    source: str
    entries: Mapping[int, str]
    warnings: tuple[str, ...] = ()

    def name_for(self, slot: int) -> str | None:
        return self.entries.get(slot)


def parse_animate_ids(text: str, *, source: str = "ANIMATE.IDS") -> IdsTable:
    """Parse an ``ANIMATE.IDS`` file's text.

    Blank lines and comment lines (``#``, ``//``, ``;``) are skipped. The value must carry an
    ``0x`` prefix, because that is what the game's IDS files use and a bare decimal would be
    ambiguous with the names that follow it.
    """
    entries: dict[int, str] = {}
    warnings: list[str] = []
    first = True
    header = False
    for number, raw in enumerate(text.lstrip("\ufeff").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith(_COMMENT_PREFIXES):
            continue
        if first and line.isdigit():
            # The game's IDS files open with a bare version number (BG2's ANIMATE.IDS
            # starts with "126"). It is a header, not an entry; only the first line gets
            # this pass, so a stray decimal further down is still an error.
            first = False
            header = True
            continue
        first = False
        fields = line.split()
        if len(fields) < 2:
            raise IdsError(f"{source}:{number}: expected '0xVALUE NAME', got {line!r}")
        match = _HEX.fullmatch(fields[0])
        if match is None:
            raise IdsError(
                f"{source}:{number}: {fields[0]!r} is not a 0x-prefixed 16-bit value"
            )
        value = int(match.group(1), 16)
        name = fields[1]
        if len(fields) > 2:
            warnings.append(
                f"{source}:{number}: {len(fields) - 2} extra field(s) after {name} ignored"
            )
        existing = entries.get(value)
        if existing is not None:
            if existing != name:
                warnings.append(
                    f"{source}:{number}: 0x{value:04X} already named {existing}; "
                    f"{name} ignored"
                )
            continue
        entries[value] = name
    if header and not entries:
        raise IdsError(f"{source}: has a version header but no entries")
    return IdsTable(source=source, entries=entries, warnings=tuple(warnings))


def load_animate_ids(path: str | Path) -> IdsTable:
    path = Path(path)
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        raise IdsError(f"cannot read {path}: {exc}") from exc
    return parse_animate_ids(text, source=path.name)
