"""Build valid BAM v1 bytes in code, so no fixture ever needs game data.

The tests use these builders instead of a checked-in `.bam` for two reasons: a committed
BAM would be licensed game content, and a synthetic file lets a test assert exact pixels
at known coordinates rather than "looks plausible".
"""

from __future__ import annotations

import struct
from dataclasses import dataclass

from .bam import (
    BAM_SIGNATURE,
    CYCLE_ENTRY_SIZE,
    FRAME_ENTRY_SIZE,
    HEADER_SIZE,
    PALETTE_ENTRIES,
    PALETTE_SIZE,
    UNCOMPRESSED_FLAG,
    VERSION_1,
    PaletteEntry,
)


@dataclass(frozen=True)
class FrameSpec:
    """One frame to build: logical canvas, anchor, and palette indices."""

    width: int
    height: int
    center_x: int
    center_y: int
    pixels: bytes
    compressed: bool = True


def default_palette() -> tuple[PaletteEntry, ...]:
    """Index 0 is the legacy green, then distinct colours the tests can name."""
    fixed = (
        (0, 255, 0),
        (200, 32, 32),
        (32, 200, 32),
        (32, 32, 200),
        (220, 200, 32),
        (32, 200, 200),
        (200, 32, 200),
        (240, 240, 240),
        (80, 80, 80),
        (20, 20, 20),
    )
    entries = [PaletteEntry(r=r, g=g, b=b, a=0) for (r, g, b) in fixed]
    for index in range(len(entries), PALETTE_ENTRIES):
        entries.append(PaletteEntry(r=(index * 7) % 256, g=(index * 13) % 256, b=(index * 29) % 256, a=0))
    return tuple(entries)


def build_bam(
    frames: object,
    cycles: object,
    *,
    palette: object = None,
    transparent_index: int = 0,
    version: bytes = VERSION_1,
) -> bytes:
    """Assemble a BAM v1 byte string.

    Layout follows the IESDP: header, frame entries, cycle entries, palette, lookup table,
    then frame data. Offsets are computed, never hard-coded, so a changed frame count
    cannot silently produce a broken file.
    """
    frames = tuple(frames)  # type: ignore[arg-type]
    cycles = tuple(tuple(cycle) for cycle in cycles)  # type: ignore[arg-type]
    palette = tuple(palette) if palette is not None else default_palette()  # type: ignore[arg-type]

    if not 1 <= len(frames) <= 0xFFFF:
        raise ValueError(f"a BAM v1 holds 1..65535 frames, got {len(frames)}")
    if len(cycles) > 0xFF:
        raise ValueError(f"a BAM v1 holds at most 255 cycles, got {len(cycles)}")
    if len(palette) != PALETTE_ENTRIES:
        raise ValueError(f"the palette must have {PALETTE_ENTRIES} entries, got {len(palette)}")
    if not 0 <= transparent_index <= 0xFF:
        raise ValueError(f"transparent_index must be a byte, got {transparent_index}")

    for index, frame in enumerate(frames):
        if not isinstance(frame, FrameSpec):
            raise ValueError(f"frame {index} is {type(frame).__name__}, not FrameSpec")
        if not 1 <= frame.width <= 0xFFFF or not 1 <= frame.height <= 0xFFFF:
            raise ValueError(f"frame {index} size {frame.width}x{frame.height} does not fit a word")
        if len(frame.pixels) != frame.width * frame.height:
            raise ValueError(
                f"frame {index} has {len(frame.pixels)} pixels for {frame.width}x{frame.height}"
            )
        if not -0x8000 <= frame.center_x <= 0x7FFF or not -0x8000 <= frame.center_y <= 0x7FFF:
            raise ValueError(f"frame {index} centre ({frame.center_x},{frame.center_y}) is not a word")

    lookup: list[int] = []
    spans: list[tuple[int, int]] = []
    for index, cycle in enumerate(cycles):
        if not cycle:
            raise ValueError(f"cycle {index} is empty")
        first = len(lookup)
        for frame_index in cycle:
            if not 0 <= frame_index < len(frames):
                raise ValueError(f"cycle {index} uses frame {frame_index}, only {len(frames)} exist")
            lookup.append(frame_index)
        spans.append((len(cycle), first))

    frame_table_offset = HEADER_SIZE
    cycle_table_offset = frame_table_offset + FRAME_ENTRY_SIZE * len(frames)
    palette_offset = cycle_table_offset + CYCLE_ENTRY_SIZE * len(cycles)
    lookup_offset = palette_offset + PALETTE_SIZE
    data_offset = lookup_offset + 2 * len(lookup)

    blobs: list[bytes] = []
    offsets: list[int] = []
    cursor = data_offset
    for frame in frames:
        blob = frame.pixels if not frame.compressed else _rle_encode(frame.pixels, transparent_index)
        offsets.append(cursor)
        blobs.append(blob)
        cursor += len(blob)

    out = bytearray(cursor)
    struct.pack_into(
        "<4s4sHBB",
        out,
        0,
        BAM_SIGNATURE,
        version,
        len(frames),
        len(cycles),
        transparent_index,
    )
    struct.pack_into("<III", out, 0x0C, frame_table_offset, palette_offset, lookup_offset)

    for index, frame in enumerate(frames):
        word = offsets[index] | (0 if frame.compressed else UNCOMPRESSED_FLAG)
        struct.pack_into(
            "<HHhhI",
            out,
            frame_table_offset + index * FRAME_ENTRY_SIZE,
            frame.width,
            frame.height,
            frame.center_x,
            frame.center_y,
            word,
        )

    for index, (count, first) in enumerate(spans):
        struct.pack_into("<HH", out, cycle_table_offset + index * CYCLE_ENTRY_SIZE, count, first)

    for index, entry in enumerate(palette):
        struct.pack_into("<4B", out, palette_offset + index * 4, entry.b, entry.g, entry.r, entry.a)

    for index, frame_index in enumerate(lookup):
        struct.pack_into("<H", out, lookup_offset + 2 * index, frame_index)

    for index, blob in enumerate(blobs):
        out[offsets[index] : offsets[index] + len(blob)] = blob

    return bytes(out)


def _rle_encode(pixels: bytes, transparent_index: int) -> bytes:
    """The inverse of the decoder: escape runs of the transparent index only."""
    out = bytearray()
    at = 0
    total = len(pixels)
    while at < total:
        value = pixels[at]
        if value != transparent_index:
            out.append(value)
            at += 1
            continue
        run = 1
        while at + run < total and pixels[at + run] == transparent_index and run < 256:
            run += 1
        out.append(transparent_index)
        out.append(run - 1)
        at += run
    return bytes(out)


@dataclass(frozen=True)
class SyntheticBam:
    """The fixed fixture plus the truth a test asserts against."""

    data: bytes
    frames: tuple[FrameSpec, ...]
    cycles: tuple[tuple[int, ...], ...]
    palette: tuple[PaletteEntry, ...]
    transparent_index: int

    def expected_rgba(self, frame_index: int) -> bytes:
        frame = self.frames[frame_index]
        out = bytearray(frame.width * frame.height * 4)
        for position, value in enumerate(frame.pixels):
            if value == self.transparent_index:
                continue
            entry = self.palette[value]
            at = position * 4
            out[at] = entry.r
            out[at + 1] = entry.g
            out[at + 2] = entry.b
            out[at + 3] = 255
        return bytes(out)


def synthetic_bam() -> SyntheticBam:
    """2 frames, 2 cycles, non-zero (and negative) centres, a shared frame."""
    palette = default_palette()
    frames = (
        FrameSpec(
            width=4,
            height=3,
            center_x=2,
            center_y=3,
            pixels=bytes(
                (
                    0, 0, 1, 2,
                    0, 3, 4, 0,
                    5, 6, 7, 8,
                )
            ),
        ),
        FrameSpec(
            width=5,
            height=2,
            center_x=-1,
            center_y=1,
            pixels=bytes(
                (
                    9, 0, 9, 0, 9,
                    0, 8, 0, 8, 0,
                )
            ),
            compressed=False,
        ),
    )
    cycles = ((0, 1), (1, 1))
    data = build_bam(frames, cycles, palette=palette, transparent_index=0)
    return SyntheticBam(
        data=data,
        frames=frames,
        cycles=cycles,
        palette=palette,
        transparent_index=0,
    )
