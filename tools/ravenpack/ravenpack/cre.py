"""Hop 1 of the creature -> BAM chain: read a CRE's Animation ID.

Only one field of a CRE is read, at a fixed offset: the animation slot at ``0x0028``. The
pipeline never interprets the rest of the file, and the app never sees a CRE at all. The
spec is ``docs/CRE-ANIMATION-CHAIN.md``.

The offset and the field name are IESDP's (CRE file format v1): ``0x0028 | 4 (dword) |
Animation ID``. That field holds a 16-bit animation slot which ``ANIMATE.IDS`` names.
"""

from __future__ import annotations

import struct
from pathlib import Path

CRE_SIGNATURE = b"CRE "
CRE_VERSION_1 = b"V1.0"
#: IESDP: CRE v1.0 header, ``0x0028``, 4 bytes (dword), Animation ID.
ANIMATION_ID_OFFSET = 0x0028
ANIMATION_ID_SIZE = 4
#: A header must reach the end of the Animation ID field to be readable.
HEADER_MIN_SIZE = ANIMATION_ID_OFFSET + ANIMATION_ID_SIZE
#: ``ANIMATE.IDS`` keys are 16-bit, so a wider value cannot be joined to it.
ANIMATION_SLOT_MAX = 0xFFFF


class CreError(Exception):
    """The bytes are not a CRE header this pipeline can read."""


def format_slot(slot: int) -> str:
    """``0x7F13``: the form both ``ANIMATE.IDS`` and the crosswalk are keyed by."""
    return f"0x{slot:04X}"


def read_animation_slot(data: bytes | bytearray | memoryview) -> int:
    """The animation slot from a CRE v1.0 header. Raises :class:`CreError` otherwise.

    Trailing bytes are ignored: a CRE is a header plus variable sections, and only the header
    is this module's business.
    """
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise CreError(f"read_animation_slot expects bytes, not {type(data).__name__}")
    data = bytes(data)
    if len(data) < 8:
        raise CreError(f"file is {len(data)} bytes; a CRE needs at least an 8-byte signature")
    if data[0:4] != CRE_SIGNATURE:
        raise CreError(f"signature is {data[0:4]!r}, not b'CRE '; this is not a CRE file")
    if data[4:8] != CRE_VERSION_1:
        raise CreError(
            f"version is {data[4:8]!r}; only 'V1.0' (BG1/BG2/BGEE) is read here. CRE V1.2 "
            "(PST/PSTEE) is a different layout and this pipeline does not guess at it"
        )
    if len(data) < HEADER_MIN_SIZE:
        raise CreError(
            f"CRE header is truncated: {len(data)} bytes, need {HEADER_MIN_SIZE} to reach "
            f"offset 0x{ANIMATION_ID_OFFSET:04X}"
        )
    (slot,) = struct.unpack_from("<I", data, ANIMATION_ID_OFFSET)
    if slot > ANIMATION_SLOT_MAX:
        raise CreError(
            f"animation slot at 0x{ANIMATION_ID_OFFSET:04X} is 0x{slot:08X}, outside the "
            "16-bit range ANIMATE.IDS keys"
        )
    return slot


def read_cre_slot(path: str | Path) -> int:
    try:
        data = Path(path).read_bytes()
    except OSError as exc:
        raise CreError(f"cannot read {path}: {exc}") from exc
    return read_animation_slot(data)
