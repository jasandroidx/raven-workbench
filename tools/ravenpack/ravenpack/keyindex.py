"""Read the BAM resource list out of a game's ``Chitin.key``.

Hop 3's crosswalk is worth nothing unless it can be checked against the install it claims to
describe. The BAMs are inside ``.bif`` archives, but their **names** are in the key file's
resource table, so an audit needs no extraction: read the key, filter resource type ``1000``
(BAM), and compare prefixes.

Layout (KEY V1): 8-byte signature, BIF count, resource count, offset to the BIF table, offset to
the resource table. Each BIF entry is 12 bytes (length, absolute filename offset, filename
length, drive). The resource table is 14 bytes per entry (8-byte resref, type word, locator
dword). Verified on a real BG2+ToB ``Chitin.key`` (182 BIFs, 41,793 resources, 12,235 BAMs).
"""

from __future__ import annotations

import struct
from dataclasses import dataclass
from pathlib import Path

KEY_SIGNATURE = b"KEY V1  "
#: IESDP resource type for BAM. The only type this module needs.
BAM_TYPE = 1000
_BIF_ENTRY_SIZE = 12
_RESOURCE_ENTRY_SIZE = 14
_HEADER_SIZE = 0x18  # signature + four dwords


class KeyFileError(Exception):
    """The file is not a KEY V1 index this module can read."""


@dataclass(frozen=True)
class KeyIndex:
    """The install's BIF names and its BAM resrefs, from the key's resource table."""

    bifs: tuple[str, ...]
    bams: frozenset[str]


def read_key(path: str | Path) -> KeyIndex:
    try:
        data = Path(path).read_bytes()
    except OSError as exc:
        raise KeyFileError(f"cannot read {path}: {exc}") from exc
    if len(data) < _HEADER_SIZE:
        raise KeyFileError(f"{path}: {len(data)} bytes, too short for a KEY header")
    signature, bif_count, resource_count, bif_offset, resource_offset = struct.unpack_from(
        "<8sIIII", data, 0
    )
    if signature != KEY_SIGNATURE:
        raise KeyFileError(f"{path}: signature is {signature!r}, not {KEY_SIGNATURE!r}")
    bif_table_end = bif_offset + bif_count * _BIF_ENTRY_SIZE
    resource_end = resource_offset + resource_count * _RESOURCE_ENTRY_SIZE
    if bif_table_end > len(data) or resource_end > len(data):
        raise KeyFileError(
            f"{path}: {bif_count} BIF entries at 0x{bif_offset:X} and {resource_count} resource "
            f"entries at 0x{resource_offset:X} do not fit the {len(data)}-byte file"
        )

    bifs: list[str] = []
    for index in range(bif_count):
        at = bif_offset + index * _BIF_ENTRY_SIZE
        _, name_offset, name_length, _ = struct.unpack_from("<IIHH", data, at)
        if name_offset + name_length > len(data):
            raise KeyFileError(f"{path}: BIF {index} name runs past the end of the file")
        raw = data[name_offset : name_offset + name_length].split(b"\0")[0]
        bifs.append(raw.decode("ascii", "replace"))

    bams: set[str] = set()
    for index in range(resource_count):
        at = resource_offset + index * _RESOURCE_ENTRY_SIZE
        (rtype,) = struct.unpack_from("<H", data, at + 8)
        if rtype != BAM_TYPE:
            continue
        resref = data[at : at + 8].split(b"\0")[0].decode("ascii", "replace").strip().upper()
        if resref:
            bams.add(resref)
    return KeyIndex(bifs=tuple(bifs), bams=frozenset(bams))
