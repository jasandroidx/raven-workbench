"""The crosswalk generator: chart HTML in, deterministic CSV out. No network."""

from __future__ import annotations

import pytest

from gen_anim_slots import CHART_URL, ChartError, main, parse_chart, render_csv
from ravenpack import parse_crosswalk_csv

# Mirrors the real page: a title row, the column header, a row whose availability cells use
# colspan, a marker instead of a prefix, and a slot the chart lists twice.
PAGE = """\
<html><body><table class="tableau">
<tr><th colspan="6">Infinity Animations slots chart</th></tr>
<tr>
  <th>Type</th><th>hex</th><th>Name (ANIMATE.IDS)</th><th>BAM</th><th>EE</th><th>ToB</th>
</tr>
<tr><td>EFFECT</td><td>0x0000</td><td>FIRE_RING</td><td>SPRI</td><td></td><td></td></tr>
<tr>
  <td>EFFECT</td><td>0x0002</td><td>DRAGONFIRE</td>
  <td>UNKNOWN</td><td>UNKNOWN</td><td></td>
  <td colspan="3">note</td>
</tr>
<tr>
  <td>ANKHEG</td><td>0x3001</td><td>NEOTHELID</td>
  <td></td><td>MNEO</td><td>NO</td><td colspan="3">NO</td>
</tr>
<tr><td>BGII SPLIT</td><td>0x0b01</td><td>CONECOLD</td><td>SPCCOLDL</td><td></td><td></td></tr>
<tr><td>EFFECT</td><td>0x0b01</td><td>STORMOFVENGEANCE</td><td>UNKNOWN</td><td></td><td></td></tr>
<tr><td>AMBIENT</td><td>0x1300</td><td>DEMOGORGON</td><td>MDEM</td><td></td><td></td></tr>
<tr><td>TOWN_STATIC</td><td>0x4001</td><td>NULL_ANIMATION</td><td>NO</td><td></td><td></td></tr>
</table></body></html>
"""

DIGEST = "0" * 64


def slots():
    return {row.slot: row for row in parse_chart(PAGE).slots}


def test_reads_slot_type_name_and_prefix():
    row = slots()[0x0000]
    assert (row.type, row.name, row.prefix) == ("EFFECT", "FIRE_RING", "SPRI")


def test_colspan_rows_are_kept_with_their_own_prefix():
    # The row's availability cells span columns; the slot, name and BAM cell still line up.
    row = slots()[0x3001]
    assert (row.type, row.name, row.prefix) == ("ANKHEG", "NEOTHELID", None)


def test_a_marker_cell_is_an_empty_prefix_not_the_word():
    # Both markers fit the 8-character resref shape, so shape alone cannot spot them.
    chart = parse_chart(PAGE)
    assert slots()[0x0002].prefix is None
    assert slots()[0x4001].prefix is None
    assert (0x0002, "UNKNOWN") in chart.no_bam
    assert (0x4001, "NO") in chart.no_bam


def test_a_slot_listed_twice_keeps_the_row_with_a_bam():
    chart = parse_chart(PAGE)
    assert slots()[0x0B01].prefix == "SPCCOLDL"
    assert chart.duplicates == (0x0B01,)
    assert len(chart.slots) == 6


def test_slots_come_out_sorted():
    assert [row.slot for row in parse_chart(PAGE).slots] == sorted(slots())


def test_rendered_csv_is_deterministic_and_round_trips():
    chart = parse_chart(PAGE)
    first = render_csv(chart, digest=DIGEST)
    assert first == render_csv(chart, digest=DIGEST)
    assert CHART_URL in first and DIGEST in first
    body = first.splitlines()
    assert not any(line.split(",")[-1] in ("NO", "MISS", "UNKNOWN") for line in body)
    table = parse_crosswalk_csv(first, source="anim_slots.csv")
    assert table.entry_for(0x0000).prefix == "SPRI"
    assert table.entry_for(0x0002).prefix is None
    assert table.entry_for(0x4001).prefix is None
    assert table.warnings == ()


def test_a_page_without_the_header_is_rejected():
    with pytest.raises(ChartError, match="header"):
        parse_chart("<table><tr><td>nothing here</td></tr></table>")


def test_a_page_without_a_table_is_rejected():
    with pytest.raises(ChartError, match="table"):
        parse_chart("<html><body>not the chart</body></html>")


def test_writes_then_checks_the_output(tmp_path, capsys):
    page = tmp_path / "chart.html"
    page.write_text(PAGE, encoding="utf-8")
    out = tmp_path / "anim_slots.csv"

    assert main(["--chart", str(page), "--output", str(out)]) == 0
    assert "6 slots, 3 with a BAM prefix" in capsys.readouterr().out
    assert main(["--chart", str(page), "--output", str(out), "--check"]) == 0
    assert "matches the chart" in capsys.readouterr().out

    out.write_text(out.read_text(encoding="utf-8").replace("SPRI", "SPR2"), encoding="utf-8")
    assert main(["--chart", str(page), "--output", str(out), "--check"]) == 1
    assert (
        "1 prefix change(s), 0 type/name change(s), 0 added slot(s), 0 removed slot(s)"
        in capsys.readouterr().err
    )
