"""Clean-room Infinity Engine BAM v1 / BAMC decoding for the pack pipeline.

The app never decodes BAM: this runs on the build host and emits PNG frames plus the
metadata the pack contract's art manifest needs. Implemented from the IESDP description
(``file_formats/ie_formats/bam_v1.htm``), not from any GPL implementation.

What this covers, exactly:

- ``BAM `` + ``V1  `` with the 24-byte header, 12-byte frame entries, 4-byte cycle
  entries, 256 x 4-byte palette and the frame lookup table.
- RLE frames (the transparent index escapes a run) and the uncompressed-frame flag
  (bit 31 of the frame entry's data word).
- ``BAMC``: a 12-byte header followed by a zlib stream.

What it does **not** cover, and must not pretend to:

- BAM v2 / PVRZ (``BAM `` + ``V2  ``): those frames live in external PVRZ blocks. The
  decoder rejects them by name rather than guessing.
- Trimming transparent margins, atlas packing, WebP, PLT paperdolls, VVC/PRO resolution
  and any creature/spell -> BAM mapping. Those are separate pipeline stages.
"""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

BAM_SIGNATURE = b"BAM "
BAMC_SIGNATURE = b"BAMC"
VERSION_1 = b"V1  "
VERSION_2 = b"V2  "

HEADER_SIZE = 0x18
FRAME_ENTRY_SIZE = 12
CYCLE_ENTRY_SIZE = 4
PALETTE_ENTRIES = 256
PALETTE_ENTRY_SIZE = 4
PALETTE_SIZE = PALETTE_ENTRIES * PALETTE_ENTRY_SIZE
DATA_OFFSET_MASK = 0x7FFF_FFFF
UNCOMPRESSED_FLAG = 0x8000_0000

#: Refuse to allocate a frame larger than this; a corrupt width/height should not OOM.
MAX_PIXELS = 64 * 1024 * 1024

GREEN = (0, 255, 0)


class BamError(Exception):
    """The bytes are not a BAM this decoder can read.

    The message names the structure and the offset, because "invalid BAM" is not a
    debuggable error on a 3,000-file extraction.
    """


@dataclass(frozen=True)
class PaletteEntry:
    """One palette colour. The file stores BGRA; this is normalised to RGB(A)."""

    r: int
    g: int
    b: int
    a: int

    @property
    def rgb(self) -> tuple[int, int, int]:
        return (self.r, self.g, self.b)


@dataclass(frozen=True)
class BamHeader:
    signature: bytes
    version: bytes
    frame_count: int
    cycle_count: int
    transparent_index: int
    frame_table_offset: int
    palette_offset: int
    lookup_offset: int


@dataclass(frozen=True)
class Cycle:
    """A sequence of frames, addressed through the frame lookup table."""

    index: int
    first_lookup_index: int
    frames: tuple[int, ...]

    @property
    def count(self) -> int:
        return len(self.frames)


@dataclass(frozen=True)
class Frame:
    """One frame: logical size, anchor, and its indexed pixels (not RGBA)."""

    index: int
    width: int
    height: int
    center_x: int
    center_y: int
    data_offset: int
    compressed: bool
    indexed_pixels: bytes

    @property
    def pixel_count(self) -> int:
        return self.width * self.height

    def to_rgba(self, palette: tuple[PaletteEntry, ...], transparent_index: int) -> bytes:
        """Palette-applied RGBA; the transparent index is alpha 0, everything else 255.

        Palette alpha is deliberately not applied: the IESDP says it is only meaningful
        for BGEE user-interface art, and an alpha of 00h there means opaque. Creature and
        spell frames use the transparent index, which is what this writes.
        """
        if len(self.indexed_pixels) != self.pixel_count:
            raise BamError(
                f"frame {self.index}: {len(self.indexed_pixels)} indexed pixels for "
                f"{self.width}x{self.height}"
            )
        out = bytearray(self.pixel_count * 4)
        for i, value in enumerate(self.indexed_pixels):
            if value == transparent_index:
                continue
            entry = palette[value]
            at = i * 4
            out[at] = entry.r
            out[at + 1] = entry.g
            out[at + 2] = entry.b
            out[at + 3] = 255
        return bytes(out)


@dataclass(frozen=True)
class Bam:
    header: BamHeader
    palette: tuple[PaletteEntry, ...]
    frames: tuple[Frame, ...]
    cycles: tuple[Cycle, ...]
    lookup: tuple[int, ...]
    #: True when the file arrived as BAMC and was inflated first.
    source_compressed: bool
    #: Non-fatal observations (length fields that disagree, a file with no cycles).
    warnings: tuple[str, ...] = ()

    @property
    def transparent_index(self) -> int:
        return self.header.transparent_index

    def green_index(self) -> int | None:
        """First palette index that is RGB(0,255,0), per the IESDP's legacy rule."""
        for index, entry in enumerate(self.palette):
            if entry.rgb == GREEN:
                return index
        return None

    def frame(self, index: int) -> Frame:
        try:
            return self.frames[index]
        except IndexError:
            raise BamError(f"frame {index} does not exist; the file has {len(self.frames)}") from None

    def cycle(self, index: int) -> Cycle:
        try:
            return self.cycles[index]
        except IndexError:
            raise BamError(f"cycle {index} does not exist; the file has {len(self.cycles)}") from None

    def render_rgba(self, frame_index: int) -> bytes:
        return self.frame(frame_index).to_rgba(self.palette, self.transparent_index)

    def size_of(self, frame_index: int) -> tuple[int, int]:
        frame = self.frame(frame_index)
        return (frame.width, frame.height)


def decode_bam(data: bytes) -> Bam:
    """Decode a BAM v1 or BAMC file. Raises :class:`BamError` on anything else."""
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise BamError(f"decode_bam expects bytes, not {type(data).__name__}")
    data = bytes(data)
    if len(data) < 8:
        raise BamError(f"file is {len(data)} bytes; a BAM needs at least an 8-byte signature")
    signature = data[0:4]
    if signature == BAMC_SIGNATURE:
        return _decode_bamc(data)
    if signature != BAM_SIGNATURE:
        raise BamError(
            f"signature is {signature!r}, not b'BAM ' or b'BAMC'; this is not a BAM file"
        )
    return _decode_bam_v1(data, source_compressed=False, warnings=[])


def _decode_bamc(data: bytes) -> Bam:
    if len(data) < 12:
        raise BamError(f"BAMC header is truncated: {len(data)} bytes, need 12")
    version = data[4:8]
    if version != VERSION_1:
        raise BamError(f"BAMC version is {version!r}; only 'V1  ' is supported")
    (declared,) = struct.unpack_from("<I", data, 8)
    try:
        payload = zlib.decompress(data[12:])
    except zlib.error as exc:
        raise BamError(f"BAMC payload is not a valid zlib stream: {exc}") from exc

    # The IESDP says the stream holds "a BAM file" but not whether its 8-byte signature
    # is included; writers differ. Detect from the bytes instead of assuming.
    if payload[0:4] == BAM_SIGNATURE:
        body = payload
    elif payload[0:4] == VERSION_1:
        body = BAM_SIGNATURE + payload
    else:
        body = BAM_SIGNATURE + VERSION_1 + payload

    warnings: list[str] = []
    if declared not in (len(body), len(payload), len(body) - 8):
        warnings.append(
            f"BAMC declares {declared} uncompressed bytes; the zlib stream produced "
            f"{len(payload)} ({len(body)} as a BAM)"
        )
    return _decode_bam_v1(body, source_compressed=True, warnings=warnings)


def _decode_bam_v1(data: bytes, *, source_compressed: bool, warnings: list[str]) -> Bam:
    if len(data) < HEADER_SIZE:
        raise BamError(f"BAM header is truncated: {len(data)} bytes, need {HEADER_SIZE}")
    signature, version = struct.unpack_from("<4s4s", data, 0)
    if signature != BAM_SIGNATURE:
        raise BamError(f"signature is {signature!r}, not b'BAM '")
    if version == VERSION_2:
        raise BamError(
            "BAM version 'V2  ' is not supported: v2 frames live in external PVRZ data "
            "blocks, which this decoder does not read"
        )
    if version != VERSION_1:
        raise BamError(f"BAM version is {version!r}; only 'V1  ' is supported")

    frame_count, cycle_count, transparent_index = struct.unpack_from("<HBB", data, 8)
    frame_table_offset, palette_offset, lookup_offset = struct.unpack_from("<III", data, 0x0C)
    header = BamHeader(
        signature=signature,
        version=version,
        frame_count=frame_count,
        cycle_count=cycle_count,
        transparent_index=transparent_index,
        frame_table_offset=frame_table_offset,
        palette_offset=palette_offset,
        lookup_offset=lookup_offset,
    )

    if frame_count == 0:
        raise BamError("BAM declares 0 frames; there is nothing to render")
    if cycle_count == 0:
        warnings.append("BAM declares 0 cycles; frames are decodable but nothing plays")

    _need(data, frame_table_offset, frame_count * FRAME_ENTRY_SIZE, "frame table")
    _need(data, palette_offset, PALETTE_SIZE, "palette")
    _need(data, lookup_offset, 0, "frame lookup table")

    palette = _read_palette(data, palette_offset)
    frames = _read_frames(data, header)
    cycles, lookup = _read_cycles(data, header)
    if not cycles:
        lookup = _read_lookup(data, lookup_offset, 0)

    return Bam(
        header=header,
        palette=palette,
        frames=frames,
        cycles=cycles,
        lookup=lookup,
        source_compressed=source_compressed,
        warnings=tuple(warnings),
    )


def _read_palette(data: bytes, offset: int) -> tuple[PaletteEntry, ...]:
    entries = []
    for index in range(PALETTE_ENTRIES):
        blue, green, red, alpha = struct.unpack_from("<4B", data, offset + index * PALETTE_ENTRY_SIZE)
        entries.append(PaletteEntry(r=red, g=green, b=blue, a=alpha))
    return tuple(entries)


def _read_frames(data: bytes, header: BamHeader) -> tuple[Frame, ...]:
    frames: list[Frame] = []
    for index in range(header.frame_count):
        at = header.frame_table_offset + index * FRAME_ENTRY_SIZE
        _need(data, at, FRAME_ENTRY_SIZE, f"frame entry {index}")
        width, height, center_x, center_y, raw = struct.unpack_from("<HHhhI", data, at)
        if width == 0 or height == 0:
            raise BamError(f"frame {index} declares an empty {width}x{height} canvas")
        pixels = width * height
        if pixels > MAX_PIXELS:
            raise BamError(
                f"frame {index} declares {width}x{height} = {pixels} pixels, above the "
                f"{MAX_PIXELS} sanity limit"
            )
        compressed = not bool(raw & UNCOMPRESSED_FLAG)
        data_offset = raw & DATA_OFFSET_MASK
        if compressed:
            _need(data, data_offset, 1, f"frame {index} data")
            indexed = _decode_rle(data, data_offset, pixels, header.transparent_index, index)
        else:
            _need(data, data_offset, pixels, f"frame {index} pixels")
            indexed = data[data_offset : data_offset + pixels]
        frames.append(
            Frame(
                index=index,
                width=width,
                height=height,
                center_x=center_x,
                center_y=center_y,
                data_offset=data_offset,
                compressed=compressed,
                indexed_pixels=bytes(indexed),
            )
        )
    return tuple(frames)


def _read_cycles(data: bytes, header: BamHeader) -> tuple[tuple[Cycle, ...], tuple[int, ...]]:
    if header.cycle_count == 0:
        return (), ()
    table = header.frame_table_offset + header.frame_count * FRAME_ENTRY_SIZE
    _need(data, table, header.cycle_count * CYCLE_ENTRY_SIZE, "cycle table")
    available = (len(data) - header.lookup_offset) // 2

    spans: list[tuple[int, int]] = []
    needed = 0
    for index in range(header.cycle_count):
        count, first = struct.unpack_from("<HH", data, table + index * CYCLE_ENTRY_SIZE)
        if count == 0:
            raise BamError(f"cycle {index} contains no frames")
        if first + count > available:
            raise BamError(
                f"cycle {index} points at lookup entries {first}..{first + count - 1}, but "
                f"only {available} fit between offset 0x{header.lookup_offset:X} and the end "
                f"of the file"
            )
        spans.append((count, first))
        needed = max(needed, first + count)

    lookup = _read_lookup(data, header.lookup_offset, needed)
    cycles: list[Cycle] = []
    for index, (count, first) in enumerate(spans):
        entries = lookup[first : first + count]
        for entry in entries:
            if entry >= header.frame_count:
                raise BamError(
                    f"cycle {index} uses frame {entry}, but the file has "
                    f"{header.frame_count} frames"
                )
        cycles.append(Cycle(index=index, first_lookup_index=first, frames=entries))
    return tuple(cycles), lookup


def _read_lookup(data: bytes, offset: int, length: int) -> tuple[int, ...]:
    _need(data, offset, length * 2, "frame lookup table")
    return tuple(struct.unpack_from("<H", data, offset + 2 * index)[0] for index in range(length))


def _decode_rle(
    data: bytes, offset: int, pixel_count: int, transparent_index: int, frame_index: int
) -> bytes:
    """IESDP: a transparent index escapes ``count + 1`` copies; any other byte is itself."""
    out = bytearray()
    at = offset
    end = len(data)
    while len(out) < pixel_count:
        if at >= end:
            raise BamError(
                f"frame {frame_index}: RLE data ended after {len(out)} of {pixel_count} pixels"
            )
        value = data[at]
        at += 1
        if value != transparent_index:
            out.append(value)
            continue
        if at >= end:
            raise BamError(
                f"frame {frame_index}: RLE transparent escape at 0x{at - 1:X} has no run length"
            )
        run = data[at] + 1
        at += 1
        if len(out) + run > pixel_count:
            raise BamError(
                f"frame {frame_index}: transparent run of {run} pixels overflows the "
                f"{pixel_count}-pixel frame ({len(out)} already decoded)"
            )
        out += bytes((transparent_index,)) * run
    return bytes(out)


def _need(data: bytes, offset: int, size: int, what: str) -> None:
    if offset < 0 or size < 0 or offset + size > len(data):
        raise BamError(
            f"{what} lies outside the file: needs {size} bytes at 0x{offset:X}, "
            f"file is {len(data)} bytes"
        )
