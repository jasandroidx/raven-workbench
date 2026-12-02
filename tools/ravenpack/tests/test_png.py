"""The PNG writer is verified by a reader written here, not by the writer's own claims."""

from __future__ import annotations

import struct
import zlib

import pytest

from ravenpack.png import PngError, encode_png


def read_png(data: bytes) -> dict:
    """Parse an 8-bit RGBA PNG, checking every chunk CRC on the way."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    at = 8
    chunks: dict[bytes, bytes] = {}
    idat = b""
    order: list[bytes] = []
    while at < len(data):
        (length,) = struct.unpack(">I", data[at : at + 4])
        kind = data[at + 4 : at + 8]
        payload = data[at + 8 : at + 8 + length]
        (crc,) = struct.unpack(">I", data[at + 8 + length : at + 12 + length])
        assert crc == zlib.crc32(kind + payload) & 0xFFFF_FFFF, f"bad CRC on {kind!r}"
        order.append(kind)
        if kind == b"IDAT":
            idat += payload
        else:
            chunks[kind] = payload
        at += 12 + length

    width, height, depth, colour, compression, filtering, interlace = struct.unpack(
        ">IIBBBBB", chunks[b"IHDR"]
    )
    assert (depth, colour, compression, filtering, interlace) == (8, 6, 0, 0, 0)

    raw = zlib.decompress(idat)
    stride = width * 4
    rows = []
    pos = 0
    for _ in range(height):
        assert raw[pos] == 0, "expected filter type 0 on every scanline"
        rows.append(raw[pos + 1 : pos + 1 + stride])
        pos += 1 + stride
    assert pos == len(raw)

    return {
        "width": width,
        "height": height,
        "pixels": b"".join(rows),
        "chunks": chunks,
        "order": order,
    }


def test_header_and_chunk_order():
    image = bytes((10, 20, 30, 255)) * (3 * 2)
    png = encode_png(3, 2, image)
    parsed = read_png(png)

    assert (parsed["width"], parsed["height"]) == (3, 2)
    assert parsed["order"] == [b"IHDR", b"IDAT", b"IEND"]


def test_pixels_roundtrip_exactly():
    image = bytes(
        (
            0, 0, 0, 0,
            255, 128, 0, 255,
            12, 34, 56, 200,
            255, 255, 255, 255,
            1, 2, 3, 4,
            90, 91, 92, 93,
        )
    )
    png = encode_png(3, 2, image)
    assert read_png(png)["pixels"] == image


def test_transparency_is_preserved():
    image = bytes((0, 0, 0, 0, 200, 32, 32, 255))
    parsed = read_png(encode_png(2, 1, image))
    assert parsed["pixels"][0:4] == bytes((0, 0, 0, 0))
    assert parsed["pixels"][4:8] == bytes((200, 32, 32, 255))


def test_no_ancillary_chunks_such_as_time():
    png = encode_png(1, 1, bytes((1, 2, 3, 255)))
    assert b"tIME" not in png
    assert b"pHYs" not in png
    assert b"tEXt" not in png


def test_encoding_is_byte_identical_across_calls():
    image = bytes(range(256)) * 4
    assert encode_png(16, 16, image) == encode_png(16, 16, image)


def test_rejects_a_wrong_buffer_length():
    with pytest.raises(PngError, match="expected 8 RGBA bytes"):
        encode_png(2, 1, bytes(7))


def test_rejects_a_non_positive_size():
    with pytest.raises(PngError, match="must be positive"):
        encode_png(0, 4, b"")


def test_one_pixel_image():
    png = encode_png(1, 1, bytes((9, 8, 7, 255)))
    parsed = read_png(png)
    assert parsed["pixels"] == bytes((9, 8, 7, 255))
