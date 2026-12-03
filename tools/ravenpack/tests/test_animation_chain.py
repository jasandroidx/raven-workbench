"""Creature -> BAM chain tests: synthetic CRE bytes, tiny IDS tables, small crosswalks.

No game bytes and no network: every CRE here is built in the test, and the only real data is
the bundled crosswalk, which is checked at spot rows rather than trusted wholesale.
"""

from __future__ import annotations

import json
import struct

import pytest

from ravenpack import (
    CreError,
    CrosswalkError,
    IdsError,
    format_slot,
    load_animate_ids,
    load_crosswalk,
    parse_animate_ids,
    parse_crosswalk_csv,
    read_animation_slot,
    resolve_animation,
)
from ravenpack.anim import resolve_cre_file
from ravenpack.cli import main
from ravenpack.cre import ANIMATION_ID_OFFSET, HEADER_MIN_SIZE
from ravenpack.crosswalk import BUNDLED_CROSSWALK

CRE_SIZE = 0x100


def cre_bytes(
    slot: int,
    *,
    signature: bytes = b"CRE ",
    version: bytes = b"V1.0",
    size: int = CRE_SIZE,
) -> bytes:
    """A synthetic CRE: the signature, the version and the Animation ID, nothing else."""
    data = bytearray(size)
    data[0:4] = signature
    data[4:8] = version
    if size >= HEADER_MIN_SIZE:
        struct.pack_into("<I", data, ANIMATION_ID_OFFSET, slot)
    return bytes(data)


def ids(text: str):
    return parse_animate_ids(text, source="ANIMATE.IDS")


def crosswalk(text: str):
    return parse_crosswalk_csv(text, source="anim_slots.csv")


# --- hop 1: CRE header ---------------------------------------------------------------


def test_reads_the_animation_slot_at_0x28():
    assert read_animation_slot(cre_bytes(0x3000)) == 0x3000


def test_slot_is_little_endian():
    data = bytearray(cre_bytes(0))
    data[ANIMATION_ID_OFFSET : ANIMATION_ID_OFFSET + 4] = b"\x13\x7f\x00\x00"
    assert read_animation_slot(data) == 0x7F13


def test_slot_hex_is_four_upper_digits():
    assert format_slot(read_animation_slot(cre_bytes(0x0001))) == "0x0001"
    assert format_slot(read_animation_slot(cre_bytes(0x7F13))) == "0x7F13"
    assert format_slot(read_animation_slot(cre_bytes(0xE0F2))) == "0xE0F2"


def test_trailing_bytes_are_ignored():
    # A real CRE is a header plus variable sections; only the header is read.
    assert read_animation_slot(cre_bytes(0x1200, size=0x2000)) == 0x1200


def test_rejects_a_non_cre_signature():
    with pytest.raises(CreError, match="signature"):
        read_animation_slot(cre_bytes(0x3000, signature=b"ITM "))


def test_rejects_cre_v1_2_by_version():
    with pytest.raises(CreError, match="V1.2"):
        read_animation_slot(cre_bytes(0x3000, version=b"V1.2"))


def test_rejects_a_truncated_header():
    with pytest.raises(CreError, match="truncated"):
        read_animation_slot(cre_bytes(0x3000, size=HEADER_MIN_SIZE - 1))


def test_rejects_a_slot_outside_the_16_bit_range():
    with pytest.raises(CreError, match="16-bit"):
        read_animation_slot(cre_bytes(0x1_0000))


def test_rejects_non_bytes():
    with pytest.raises(CreError, match="expects bytes"):
        read_animation_slot("CRE V1.0")  # type: ignore[arg-type]


# --- hop 2: ANIMATE.IDS --------------------------------------------------------------


def test_parses_slot_and_symbolic_name():
    table = ids("0x3000 ANKHEG\n0x7F13 SNAKE\n")
    assert table.name_for(0x3000) == "ANKHEG"
    assert table.name_for(0x7F13) == "SNAKE"
    assert table.name_for(0x9999) is None


def test_accepts_uppercase_0x_comments_and_blank_lines():
    table = ids("# header\n// note\n; also a note\n\n0X0001 FIRE_RING\n")
    assert table.name_for(0x0001) == "FIRE_RING"


def test_duplicate_slot_keeps_the_first_name_and_warns():
    table = ids("0x0001 FIRE_RING\n0x0001 FIRST_ALIAS\n")
    assert table.name_for(0x0001) == "FIRE_RING"
    assert any("FIRST_ALIAS" in warning for warning in table.warnings)


def test_the_ids_version_header_is_not_an_entry():
    # BG2's real ANIMATE.IDS opens with "126" (the IDS version), then the entries.
    table = ids("126\r\n0x0000 FIRE_RING\r\n0x3000 ANKHEG\r\n")
    assert table.name_for(0x3000) == "ANKHEG"
    assert table.warnings == ()


def test_bare_decimal_is_rejected_with_a_line_number():
    with pytest.raises(IdsError, match=":2:"):
        ids("0x3000 ANKHEG\n3000 SNAKE\n")


def test_a_value_without_a_name_is_rejected():
    with pytest.raises(IdsError, match=":1:"):
        ids("0x3000\n")


# --- hop 3: crosswalk ----------------------------------------------------------------


def test_parses_slot_type_name_and_prefix():
    table = crosswalk("slot,type,name,prefix\n0x3000,ANKHEG,ANKHEG,MAKH\n")
    entry = table.entry_for(0x3000)
    assert entry is not None
    assert (entry.type, entry.name, entry.prefix) == ("ANKHEG", "ANKHEG", "MAKH")
    assert table.entry_for(0x9999) is None


def test_comments_and_extra_columns_are_allowed():
    table = crosswalk("# a note\nslot,name,prefix,notes\n0x7F13,SNAKE,MSNK,whatever\n")
    assert table.entry_for(0x7F13).prefix == "MSNK"


def test_an_empty_prefix_is_an_entry_not_a_miss():
    table = crosswalk("slot,name,prefix\n0x0002,DRAGONFIRE,\n")
    entry = table.entry_for(0x0002)
    assert entry is not None and entry.prefix is None


def test_conflicting_prefixes_keep_the_first_and_warn():
    table = crosswalk(
        "slot,name,prefix\n0x0b01,CONECOLD,SPCCOLDL\n0x0b01,STORMOFVENGEANCE,\n"
    )
    assert table.entry_for(0x0B01).prefix == "SPCCOLDL"
    assert any("0x0B01" in warning for warning in table.warnings)


def test_a_duplicate_row_never_overwrites_the_first():
    table = crosswalk("slot,prefix\n0x0b01,\n0x0b01,SPCCOLDL\n")
    assert table.entry_for(0x0B01).prefix is None
    assert any("already maps to" in warning for warning in table.warnings)


def test_header_must_carry_slot_and_prefix():
    with pytest.raises(CrosswalkError, match="prefix"):
        crosswalk("slot,name\n0x3000,ANKHEG\n")


def test_bad_slot_value_names_its_row():
    with pytest.raises(CrosswalkError, match=":2:"):
        crosswalk("slot,prefix\nZZZZ,MAKH\n")


def test_the_bundled_chart_loads_and_matches_its_spot_rows():
    table = load_crosswalk()
    assert len(table.entries) >= 500
    # The rows docs/CRE-ANIMATION-CHAIN.md quotes, straight from the chart.
    assert table.entry_for(0x3000).prefix == "MAKH"
    assert table.entry_for(0x7F13).prefix == "MSNK"
    assert table.entry_for(0x7F10).prefix == "MRAK"
    assert table.entry_for(0x1200).prefix == "MDR1"
    assert table.entry_for(0xB000).prefix == "ACOW"
    # A row the hand transcription dropped because its cells span columns.
    assert table.entry_for(0x5000).prefix == "CHMB"
    assert BUNDLED_CROSSWALK.is_file()


# --- the resolver --------------------------------------------------------------------


def test_resolves_a_creature_through_all_three_hops():
    result = resolve_animation(
        cre_bytes(0x3000),
        ids=ids("0x3000 ANKHEG\n"),
        crosswalk=crosswalk("slot,type,name,prefix\n0x3000,ANKHEG,ANKHEG,MAKH\n"),
        resref="AATAQAH",
    )
    assert (result.slot, result.name, result.prefix) == (0x3000, "ANKHEG", "MAKH")
    assert result.resolved is True
    assert result.reason is None
    assert result.resref == "AATAQAH"


def test_a_resref_that_matches_a_slot_name_does_not_shortcut_the_chain():
    # The creature is called ANKHEG, the table has ANKHEG -> MAKH, but its slot is unknown.
    # A name-based lookup would invent MAKH here; the resolver must not.
    result = resolve_animation(
        cre_bytes(0x9999),
        ids=ids("0x9999 NOT_ANKHEG\n"),
        crosswalk=crosswalk("slot,name,prefix\n0x3000,ANKHEG,MAKH\n"),
        resref="ANKHEG",
    )
    assert result.prefix is None
    assert result.resolved is False
    assert result.reason == "no slot→BAM prefix for 0x9999"
    assert "MAKH" not in result.reason


def test_a_wrong_resref_still_resolves_by_slot():
    result = resolve_animation(
        cre_bytes(0x3000),
        ids=ids("0x3000 ANKHEG\n"),
        crosswalk=crosswalk("slot,name,prefix\n0x3000,ANKHEG,MAKH\n"),
        resref="DRAGON_RED",
    )
    assert result.prefix == "MAKH"


def test_a_known_slot_with_no_prefix_says_so():
    result = resolve_animation(
        cre_bytes(0x0002),
        ids=ids("0x0002 DRAGONFIRE\n"),
        crosswalk=crosswalk("slot,name,prefix\n0x0002,DRAGONFIRE,\n"),
    )
    assert result.prefix is None
    assert result.reason == "crosswalk has no BAM prefix for 0x0002 (DRAGONFIRE)"


def test_a_missing_ids_entry_warns_but_still_resolves_the_prefix():
    result = resolve_animation(
        cre_bytes(0x3000),
        ids=ids("0x0001 FIRE_RING\n"),
        crosswalk=crosswalk("slot,name,prefix\n0x3000,ANKHEG,MAKH\n"),
    )
    assert result.name is None
    assert result.prefix == "MAKH"
    assert any("0x3000" in warning for warning in result.warnings)


def test_resolve_cre_file_reads_from_disk(tmp_path):
    path = tmp_path / "AATAQAH.CRE"
    path.write_bytes(cre_bytes(0x3000))
    result = resolve_cre_file(
        path,
        ids=ids("0x3000 ANKHEG\n"),
        crosswalk=crosswalk("slot,prefix\n0x3000,MAKH\n"),
    )
    assert result.prefix == "MAKH"


# --- CLI -----------------------------------------------------------------------------


@pytest.fixture()
def chain_files(tmp_path):
    cre = tmp_path / "AATAQAH.CRE"
    cre.write_bytes(cre_bytes(0x3000))
    ids_path = tmp_path / "ANIMATE.IDS"
    ids_path.write_text("0x3000 ANKHEG\n0x7F13 SNAKE\n", encoding="utf-8")
    table = tmp_path / "anim_slots.csv"
    table.write_text("slot,type,name,prefix\n0x3000,ANKHEG,ANKHEG,MAKH\n", encoding="utf-8")
    return cre, ids_path, table


def test_cli_resolve_prints_the_prefix(chain_files, capsys):
    cre, ids_path, table = chain_files
    code = main(
        ["resolve", str(cre), "--ids", str(ids_path), "--crosswalk", str(table), "--resref", "AATAQAH"]
    )
    out = capsys.readouterr().out
    assert code == 0
    assert "AATAQAH" in out
    assert "0x3000" in out
    assert "ANKHEG" in out
    assert "MAKH" in out


def test_cli_resolve_is_machine_readable(chain_files, capsys):
    cre, ids_path, table = chain_files
    code = main(
        ["resolve", str(cre), "--ids", str(ids_path), "--crosswalk", str(table), "--json"]
    )
    payload = json.loads(capsys.readouterr().out)
    assert code == 0
    assert payload["slot"] == "0x3000"
    assert payload["prefix"] == "MAKH"
    assert payload["resolved"] is True
    assert payload["reason"] is None


def test_cli_exits_1_when_a_link_is_missing(chain_files, capsys):
    cre, ids_path, table = chain_files
    cre.write_bytes(cre_bytes(0x9999))
    code = main(["resolve", str(cre), "--ids", str(ids_path), "--crosswalk", str(table)])
    out = capsys.readouterr().out
    assert code == 1
    assert "no slot→BAM prefix for 0x9999" in out


def test_cli_exits_2_on_unreadable_input(tmp_path, capsys):
    ids_path = tmp_path / "ANIMATE.IDS"
    ids_path.write_text("0x3000 ANKHEG\n", encoding="utf-8")
    table = tmp_path / "anim_slots.csv"
    table.write_text("slot,prefix\n0x3000,MAKH\n", encoding="utf-8")
    code = main(
        ["resolve", str(tmp_path / "nope.cre"), "--ids", str(ids_path), "--crosswalk", str(table)]
    )
    assert code == 2
    assert "cannot read" in capsys.readouterr().err


def test_cli_reports_a_bad_ids_file_as_bad_input(chain_files, tmp_path):
    cre, _, table = chain_files
    bad = tmp_path / "ANIMATE.IDS"
    bad.write_text("0x3000\n", encoding="utf-8")
    code = main(["resolve", str(cre), "--ids", str(bad), "--crosswalk", str(table)])
    assert code == 2
