"""A minimal, deterministic PNG writer: 8-bit RGBA, no interlace, no ancillary chunks.

Why not Pillow: the pack contract wants byte-identical output across runs, and a
dependency-free encoder is one less thing that can change the bytes. `zlib` is stdlib, and
the only chunks written are IHDR, IDAT and IEND, so there is no timestamp (tIME) or text to
make two runs differ.
"""

from __future__ import annotations

import struct
import zlib

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
BIT_DEPTH_8 = 8
COLOUR_TYPE_RGBA = 6


class PngError(Exception):
    """The requested image cannot be encoded."""


def encode_png(width: int, height: int, rgba: bytes, *, level: int = 9) -> bytes:
    """Encode `rgba` (width*height*4 bytes, row-major) as a PNG. Deterministic."""
    if width <= 0 or height <= 0:
        raise PngError(f"image size must be positive, got {width}x{height}")
    expected = width * height * 4
    if len(rgba) != expected:
        raise PngError(f"expected {expected} RGBA bytes for {width}x{height}, got {len(rgba)}")
    if width > 0x7FFF_FFFF or height > 0x7FFF_FFFF:
        raise PngError(f"image size {width}x{height} is outside PNG's limits")

    stride = width * 4
    # Filter type 0 (None) on every scanline: no per-row heuristic, so the bytes are a
    # pure function of the pixels.
    raw = bytearray()
    for row in range(height):
        raw.append(0)
        raw += rgba[row * stride : (row + 1) * stride]

    ihdr = struct.pack(">IIBBBBB", width, height, BIT_DEPTH_8, COLOUR_TYPE_RGBA, 0, 0, 0)
    return b"".join(
        (
            PNG_SIGNATURE,
            _chunk(b"IHDR", ihdr),
            _chunk(b"IDAT", zlib.compress(bytes(raw), level)),
            _chunk(b"IEND", b""),
        )
    )


def _chunk(kind: bytes, payload: bytes) -> bytes:
    body = kind + payload
    return struct.pack(">I", len(payload)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFF_FFFF)
