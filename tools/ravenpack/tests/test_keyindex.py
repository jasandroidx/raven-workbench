"""The Chitin.key reader: a synthetic KEY V1 with BIF names and a resource table at EOF."""

from __future__ import annotations

import struct

import pytest

from ravenpack import KeyFileError, read_key

BAM = 1000
TWO_DA = 1012


def key_bytes(bifs: list[str], resources: list[tuple[str, int]]) -> bytes:
    """Build a KEY V1: header, BIF table, absolute-offset names, resource table at the end."""
    bif_table = 0x18
    names_start = bif_table + len(bifs) * 12
    entries = b""
    names = b""
    for name in bifs:
        raw = name.encode("ascii") + b"\0"
        entries += struct.pack("<IIHH", 0, names_start + len(names), len(raw), 1)
        names += raw
    table = b""
    for resref, rtype in resources:
        table += resref.encode("ascii").ljust(8, b"\0") + struct.pack("<HI", rtype, 0)
    resource_offset = bif_table + len(entries) + len(names)
    return (
        b"KEY V1  "
        + struct.pack("<IIII", len(bifs), len(resources), bif_table, resource_offset)
        + entries
        + names
        + table
    )


def write(tmp_path, data: bytes):
    path = tmp_path / "Chitin.key"
    path.write_bytes(data)
    return path


def test_reads_bif_names_and_bam_resrefs(tmp_path):
    path = write(
        tmp_path,
        key_bytes(["data\\Default.bif", "data\\25CreAni.bif"],
                  [("makhg1", BAM), ("ANIMATE", 1012), ("MSNKG1", BAM)]),
    )
    key = read_key(path)
    assert key.bifs == ("data\\Default.bif", "data\\25CreAni.bif")
    assert key.bams == frozenset({"MAKHG1", "MSNKG1"})


def test_rejects_a_non_key_signature(tmp_path):
    data = bytearray(key_bytes(["x.bif"], []))
    data[0:8] = b"BIFFV1  "
    with pytest.raises(KeyFileError, match="signature"):
        read_key(write(tmp_path, bytes(data)))


def test_rejects_a_table_that_does_not_fit(tmp_path):
    data = key_bytes(["x.bif"], [("A", BAM)])
    # Claim far more resources than the file can hold.
    broken = data[:12] + struct.pack("<I", 9999) + data[16:]
    with pytest.raises(KeyFileError, match="do not fit"):
        read_key(write(tmp_path, broken))


def test_rejects_a_truncated_header(tmp_path):
    with pytest.raises(KeyFileError, match="too short"):
        read_key(write(tmp_path, b"KEY V1  "))
