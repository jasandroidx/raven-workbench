"""Resolve a creature to its BAM prefix: hops 1-3 of ``docs/CRE-ANIMATION-CHAIN.md``.

    CRE 0x0028 (slot)  ->  ANIMATE.IDS (name)  ->  crosswalk (prefix)

Two limits are deliberate and enforced here rather than documented and forgotten:

- **The creature's resref is never an input to the lookup.** It is recorded on the result
  for reporting only. A resref that happens to match a slot's symbolic name does not
  shortcut the chain, and two creatures with the same name resolve by their own slots.
- **Stopping at the prefix.** Hop 4 (prefix + sequence code -> a BAM resref) is not done
  here. Which sequence codes exist depends on the animation scheme, and the published
  sources only enumerate them for the BG1 monster and IWD styles. A guess at a filename
  would be worse than an honest prefix, so the pipeline composes filenames later, per scheme.

A gap is data, not an exception: an unresolved creature comes back with ``prefix=None`` and
a ``reason`` the pipeline can write into the art manifest's ``missing`` list.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .cre import format_slot, read_animation_slot, read_cre_slot
from .crosswalk import Crosswalk
from .ids import IdsTable


@dataclass(frozen=True)
class ResolvedAnimation:
    """One creature's chain, with the first link that failed named in ``reason``."""

    slot: int
    name: str | None = None
    prefix: str | None = None
    animation_type: str | None = None
    resref: str | None = None
    reason: str | None = None
    warnings: tuple[str, ...] = ()

    @property
    def slot_hex(self) -> str:
        return format_slot(self.slot)

    @property
    def resolved(self) -> bool:
        return self.prefix is not None


def resolve_animation(
    cre: bytes | bytearray | memoryview,
    *,
    ids: IdsTable,
    crosswalk: Crosswalk,
    resref: str | None = None,
) -> ResolvedAnimation:
    """Join a CRE's animation slot through ``ANIMATE.IDS`` and the crosswalk.

    ``resref`` is carried through untouched; it is never consulted for the lookup.
    """
    return _resolve(
        read_animation_slot(cre), ids=ids, crosswalk=crosswalk, resref=resref
    )


def resolve_cre_file(
    path: str | Path,
    *,
    ids: IdsTable,
    crosswalk: Crosswalk,
    resref: str | None = None,
) -> ResolvedAnimation:
    return _resolve(read_cre_slot(path), ids=ids, crosswalk=crosswalk, resref=resref)


def _resolve(
    slot: int,
    *,
    ids: IdsTable,
    crosswalk: Crosswalk,
    resref: str | None,
) -> ResolvedAnimation:
    slot_hex = format_slot(slot)
    warnings: list[str] = []
    name = ids.name_for(slot)
    if name is None:
        warnings.append(f"{ids.source} has no entry for {slot_hex}")
    entry = crosswalk.entry_for(slot)
    if entry is None:
        reason = f"no slot→BAM prefix for {slot_hex}"
    elif entry.prefix is None:
        known = entry.name or name or "unnamed"
        reason = f"crosswalk has no BAM prefix for {slot_hex} ({known})"
    else:
        reason = None
    return ResolvedAnimation(
        slot=slot,
        name=name,
        prefix=entry.prefix if entry else None,
        animation_type=entry.type if entry else None,
        resref=resref,
        reason=reason,
        warnings=tuple(warnings),
    )
