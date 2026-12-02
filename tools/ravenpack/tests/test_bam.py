"""Decoder tests against synthetic BAMs built in code — no game bytes anywhere."""

from __future__ import annotations

import struct
import zlib

import pytest

from ravenpack import BamError, decode_bam, encode_png
from ravenpack.bam import CYCLE_ENTRY_SIZE, FRAME_ENTRY_SIZE, HEADER_SIZE
from ravenpack.cli import main
from ravenpack.fixtures import FrameSpec, build_bam, default_palette, synthetic_bam


@pytest.fixture(scope="module")
def fixture():
    return synthetic_bam()


@pytest.fixture(scope="module")
def bam(fixture):
    return decode_bam(fixture.data)


def pixel_at(rgba: bytes, width: int, x: int, y: int) -> tuple[int, int, int, int]:
    at = (y * width + x) * 4
    return tuple(rgba[at : at + 4])  # type: ignore[return-value]


# --- header, palette, frames -------------------------------------------------------


def test_header_fields(bam):
    header = bam.header
    assert header.signature == b"BAM "
    assert header.version == b"V1  "
    assert header.frame_count == 2
    assert header.cycle_count == 2
    assert header.transparent_index == 0
    assert header.frame_table_offset == HEADER_SIZE
    assert header.palette_offset == HEADER_SIZE + 2 * FRAME_ENTRY_SIZE + 2 * CYCLE_ENTRY_SIZE
    assert header.lookup_offset == header.palette_offset + 1024
    assert bam.source_compressed is False
    assert bam.warnings == ()


def test_palette_is_256_bgra_entries(bam, fixture):
    assert len(bam.palette) == 256
    assert bam.palette[0].rgb == (0, 255, 0)
    assert bam.palette[1].rgb == (200, 32, 32)
    assert bam.palette[6].rgb == (200, 32, 200)
    # IESDP's legacy rule: transparency is the first RGB(0,255,0) entry.
    assert bam.green_index() == 0


def test_frame_sizes_anchors_and_mode(bam):
    first, second = bam.frames
    assert (first.width, first.height) == (4, 3)
    assert (first.center_x, first.center_y) == (2, 3)
    assert first.compressed is True
    assert (second.width, second.height) == (5, 2)
    # A negative centre proves the signed-word unpacking, not an unsigned read.
    assert (second.center_x, second.center_y) == (-1, 1)
    assert second.compressed is False


def test_frame_pixels_apply_palette_and_alpha(bam, fixture):
    rgba = bam.render_rgba(0)
    assert len(rgba) == 4 * 3 * 4
    entry = fixture.palette

    assert pixel_at(rgba, 4, 0, 0) == (0, 0, 0, 0)  # transparent index
    assert pixel_at(rgba, 4, 2, 0) == (*entry[1].rgb, 255)
    assert pixel_at(rgba, 4, 3, 0) == (*entry[2].rgb, 255)
    assert pixel_at(rgba, 4, 1, 1) == (*entry[3].rgb, 255)
    assert pixel_at(rgba, 4, 3, 1) == (0, 0, 0, 0)
    assert pixel_at(rgba, 4, 1, 2) == (*entry[6].rgb, 255)
    assert pixel_at(rgba, 4, 0, 2) == (*entry[5].rgb, 255)


def test_frame_rgba_matches_the_expected_image(bam, fixture):
    assert bam.render_rgba(0) == fixture.expected_rgba(0)
    assert bam.render_rgba(1) == fixture.expected_rgba(1)


def test_cycle_and_lookup_table(bam):
    assert bam.lookup == (0, 1, 1, 1)
    assert bam.cycles[0].frames == (0, 1)
    assert bam.cycles[0].first_lookup_index == 0
    assert bam.cycles[1].frames == (1, 1)
    assert bam.cycles[1].first_lookup_index == 2
    assert [cycle.count for cycle in bam.cycles] == [2, 2]


def test_missing_frame_and_cycle_raise(bam):
    with pytest.raises(BamError, match="frame 2 does not exist"):
        bam.frame(2)
    with pytest.raises(BamError, match="cycle 2 does not exist"):
        bam.cycle(2)


# --- encoder round-trips ------------------------------------------------------------


def test_uncompressed_frame_roundtrips_the_same_pixels():
    pixels = bytes((0, 1, 2, 3, 0, 4))
    compressed = decode_bam(build_bam([FrameSpec(3, 2, 1, 1, pixels)], [[0]]))
    raw = decode_bam(build_bam([FrameSpec(3, 2, 1, 1, pixels, compressed=False)], [[0]]))

    assert compressed.frames[0].compressed is True
    assert raw.frames[0].compressed is False
    assert compressed.render_rgba(0) == raw.render_rgba(0)


def test_long_transparent_run_crosses_the_255_boundary():
    pixels = bytes([0] * 300 + [1])
    bam = decode_bam(build_bam([FrameSpec(301, 1, 0, 0, pixels)], [[0]]))
    assert bam.frames[0].indexed_pixels == pixels


def test_shared_frames_between_cycles():
    frame = FrameSpec(2, 1, 0, 0, bytes((1, 2)))
    data = build_bam([frame], [[0], [0, 0, 0]])
    bam = decode_bam(data)
    assert bam.lookup == (0, 0, 0, 0)
    assert bam.cycles[0].frames == (0,)
    assert bam.cycles[1].frames == (0, 0, 0)


# --- builder validation -------------------------------------------------------------


def test_builder_rejects_wrong_pixel_count():
    with pytest.raises(ValueError, match="pixels for 2x2"):
        build_bam([FrameSpec(2, 2, 0, 0, bytes(3))], [[0]])


def test_builder_rejects_unknown_frame_in_cycle():
    with pytest.raises(ValueError, match="uses frame 3"):
        build_bam([FrameSpec(1, 1, 0, 0, b"\x01")], [[3]])


def test_builder_rejects_too_many_cycles():
    with pytest.raises(ValueError, match="at most 255 cycles"):
        build_bam([FrameSpec(1, 1, 0, 0, b"\x01")], [[0]] * 256)


def test_builder_rejects_wrong_palette_size():
    with pytest.raises(ValueError, match="256 entries"):
        build_bam([FrameSpec(1, 1, 0, 0, b"\x01")], [[0]], palette=default_palette()[:255])


def test_builder_rejects_non_byte_transparent_index():
    with pytest.raises(ValueError, match="transparent_index"):
        build_bam([FrameSpec(1, 1, 0, 0, b"\x01")], [[0]], transparent_index=256)


def test_builder_rejects_empty_cycle():
    with pytest.raises(ValueError, match="cycle 0 is empty"):
        build_bam([FrameSpec(1, 1, 0, 0, b"\x01")], [[]])


def test_builder_rejects_no_frames():
    with pytest.raises(ValueError, match="1..65535 frames"):
        build_bam([], [])


# --- malformed input ----------------------------------------------------------------


def test_rejects_bad_signature():
    data = bytearray(synthetic_bam().data)
    data[0:4] = b"XXXX"
    with pytest.raises(BamError, match="signature"):
        decode_bam(bytes(data))


def test_rejects_bam_v2_by_name():
    data = bytearray(synthetic_bam().data)
    data[4:8] = b"V2  "
    with pytest.raises(BamError, match="V2.*PVRZ"):
        decode_bam(bytes(data))


def test_rejects_unknown_version():
    data = bytearray(synthetic_bam().data)
    data[4:8] = b"V9  "
    with pytest.raises(BamError, match="version"):
        decode_bam(bytes(data))


def test_rejects_short_file():
    with pytest.raises(BamError, match="at least an 8-byte signature"):
        decode_bam(b"BAM ")


def test_rejects_truncated_header():
    with pytest.raises(BamError, match="header is truncated"):
        decode_bam(b"BAM V1  ")


def test_rejects_truncated_frame_data():
    data = synthetic_bam().data
    with pytest.raises(BamError, match="frame 1"):
        decode_bam(data[: len(data) - 10])


def test_rejects_frame_offset_beyond_eof():
    data = bytearray(synthetic_bam().data)
    struct.pack_into("<I", data, HEADER_SIZE + 8, len(data) + 100)
    with pytest.raises(BamError, match="frame 0"):
        decode_bam(bytes(data))


def test_rejects_palette_beyond_eof():
    data = bytearray(synthetic_bam().data)
    struct.pack_into("<I", data, 0x10, len(data) + 4)
    with pytest.raises(BamError, match="palette"):
        decode_bam(bytes(data))


def test_rejects_cycle_pointing_at_missing_frame():
    data = bytearray(build_bam([FrameSpec(2, 1, 0, 0, bytes((1, 2)))], [[0]]))
    lookup_offset = struct.unpack_from("<I", data, 0x14)[0]
    struct.pack_into("<H", data, lookup_offset, 7)
    with pytest.raises(BamError, match="uses frame 7"):
        decode_bam(bytes(data))


def test_rejects_zero_frames():
    data = bytearray(synthetic_bam().data)
    struct.pack_into("<H", data, 0x08, 0)
    with pytest.raises(BamError, match="0 frames"):
        decode_bam(bytes(data))


def _bam_with_raw_frame_data(pixels: bytes, blob: bytes) -> bytes:
    """Builder output with the first frame's RLE bytes replaced by `blob`."""
    data = bytearray(build_bam([FrameSpec(len(pixels), 1, 0, 0, pixels)], [[0]]))
    offset = struct.unpack_from("<I", data, HEADER_SIZE + 8)[0] & 0x7FFF_FFFF
    return bytes(data[:offset]) + blob


def test_rejects_rle_escape_without_count():
    with pytest.raises(BamError, match="no run length"):
        decode_bam(_bam_with_raw_frame_data(bytes(5), b"\x00"))


def test_rejects_rle_run_overflowing_the_frame():
    with pytest.raises(BamError, match="overflows"):
        decode_bam(_bam_with_raw_frame_data(bytes(5), b"\x00\x09"))


def test_rejects_rle_data_ending_early():
    with pytest.raises(BamError, match="ended after 2 of 5"):
        decode_bam(_bam_with_raw_frame_data(bytes(5), b"\x01\x02"))


# --- BAMC -----------------------------------------------------------------------------


def _bamc(payload: bytes, declared: int | None = None) -> bytes:
    length = len(payload) if declared is None else declared
    return b"BAMC" + b"V1  " + struct.pack("<I", length) + zlib.compress(payload)


def test_bamc_roundtrips_a_whole_bam(fixture):
    bam = decode_bam(_bamc(fixture.data))
    assert bam.source_compressed is True
    assert bam.warnings == ()
    assert bam.render_rgba(0) == fixture.expected_rgba(0)
    assert bam.render_rgba(1) == fixture.expected_rgba(1)


def test_bamc_accepts_a_payload_without_the_signature(fixture):
    bam = decode_bam(_bamc(fixture.data[8:]))
    assert bam.source_compressed is True
    assert bam.header.frame_count == 2
    assert bam.render_rgba(0) == fixture.expected_rgba(0)


def test_bamc_length_mismatch_is_a_warning_not_a_failure(fixture):
    bam = decode_bam(_bamc(fixture.data, declared=1))
    assert bam.source_compressed is True
    assert any("declares 1 uncompressed bytes" in warning for warning in bam.warnings)


def test_bamc_rejects_a_non_zlib_payload():
    with pytest.raises(BamError, match="zlib"):
        decode_bam(b"BAMC" + b"V1  " + struct.pack("<I", 4) + b"nope")


def test_bamc_rejects_a_truncated_header():
    with pytest.raises(BamError, match="BAMC header is truncated"):
        decode_bam(b"BAMC" + b"V1  ")


def test_bamc_rejects_an_unknown_version():
    data = bytearray(_bamc(synthetic_bam().data))
    data[4:8] = b"V2  "
    with pytest.raises(BamError, match="BAMC version"):
        decode_bam(bytes(data))


# --- determinism ----------------------------------------------------------------------


def test_rendering_is_deterministic():
    first = decode_bam(synthetic_bam().data)
    second = decode_bam(synthetic_bam().data)
    assert first.render_rgba(0) == second.render_rgba(0)
    assert encode_png(4, 3, first.render_rgba(0)) == encode_png(4, 3, second.render_rgba(0))


# --- CLI -------------------------------------------------------------------------------


def test_cli_inspect_prints_header_cycles_and_centres(tmp_path, capsys):
    path = tmp_path / "synthetic.bam"
    path.write_bytes(synthetic_bam().data)

    assert main(["inspect", str(path)]) == 0

    out = capsys.readouterr().out
    assert "frames 2  cycles 2" in out
    assert "transparent (RLE) index 0" in out
    assert "[0] 2 frames from lookup 0: 0, 1" in out
    assert "centre (2,3)" in out
    assert "centre (-1,1)" in out
    assert "rle" in out and "raw" in out


def test_cli_inspect_json(tmp_path, capsys):
    path = tmp_path / "synthetic.bam"
    path.write_bytes(synthetic_bam().data)

    assert main(["inspect", str(path), "--json"]) == 0

    import json

    report = json.loads(capsys.readouterr().out)
    assert report["frameCount"] == 2
    assert report["cycles"][1]["frames"] == [1, 1]
    assert report["frames"][1]["centerX"] == -1


def test_cli_render_writes_a_png(tmp_path):
    path = tmp_path / "synthetic.bam"
    path.write_bytes(synthetic_bam().data)
    out = tmp_path / "frame0.png"

    assert main(["render", str(path), "0", str(out)]) == 0

    png = out.read_bytes()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert len(png) > 60


def test_cli_reports_a_decode_error(tmp_path, capsys):
    path = tmp_path / "bad.bam"
    path.write_bytes(b"not a bam at all")

    assert main(["inspect", str(path)]) == 1

    err = capsys.readouterr().err
    assert "error:" in err and "signature" in err


def test_cli_reports_a_bad_frame_index(tmp_path, capsys):
    path = tmp_path / "synthetic.bam"
    path.write_bytes(synthetic_bam().data)

    assert main(["render", str(path), "9", str(tmp_path / "x.png")]) == 1

    assert "frame 9 does not exist" in capsys.readouterr().err
