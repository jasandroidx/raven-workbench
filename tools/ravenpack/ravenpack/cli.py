"""Read-only BAM inspection, single-frame PNG export, and the creature→BAM resolver."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .anim import resolve_cre_file
from .bam import Bam, BamError, decode_bam
from .cre import CreError
from .crosswalk import CrosswalkError, load_crosswalk
from .ids import IdsError, load_animate_ids
from .png import PngError, encode_png


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="ravenpack",
        description="Inspect an Infinity Engine BAM v1/BAMC file, or export one frame as PNG.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    inspect = sub.add_parser("inspect", help="print header, cycles, frame table and centres")
    inspect.add_argument("path", help="path to a .bam/.BAM file (read-only)")
    inspect.add_argument("--json", action="store_true", help="machine-readable output")
    inspect.add_argument(
        "--frames", type=int, default=20, help="how many frame entries to print (default 20)"
    )
    inspect.add_argument("--all", action="store_true", help="print every frame entry")

    render = sub.add_parser("render", help="write one frame as a PNG")
    render.add_argument("path", help="path to a .bam/.BAM file (read-only)")
    render.add_argument("frame", type=int, help="frame index")
    render.add_argument("out", help="PNG path to write")

    resolve = sub.add_parser(
        "resolve",
        help="resolve a CRE's animation slot to its BAM prefix (ANIMATE.IDS + crosswalk)",
    )
    resolve.add_argument("path", help="path to a .cre file (read-only)")
    resolve.add_argument("--ids", required=True, help="path to the game's ANIMATE.IDS")
    resolve.add_argument(
        "--crosswalk",
        default=None,
        help="slot,type,name,prefix CSV (default: the bundled data/anim_slots.csv)",
    )
    resolve.add_argument(
        "--resref",
        default=None,
        help="the creature's resref: recorded in the output, never used for the lookup",
    )
    resolve.add_argument("--json", action="store_true", help="machine-readable output")
    resolve.add_argument(
        "--verbose", action="store_true", help="also print ANIMATE.IDS and crosswalk warnings"
    )

    args = parser.parse_args(argv)

    if args.command == "resolve":
        return _resolve(args)

    try:
        data = Path(args.path).read_bytes()
    except OSError as exc:
        print(f"error: cannot read {args.path}: {exc}", file=sys.stderr)
        return 2

    try:
        bam = decode_bam(data)
    except BamError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    for warning in bam.warnings:
        print(f"warning: {warning}", file=sys.stderr)

    if args.command == "inspect":
        if args.json:
            print(json.dumps(_as_dict(bam, args.path, args.all, args.frames), indent=2))
        else:
            _print_report(bam, args.path, args.all, args.frames)
        return 0

    try:
        rgba = bam.render_rgba(args.frame)
        frame = bam.frame(args.frame)
        png = encode_png(frame.width, frame.height, rgba)
    except (BamError, PngError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    try:
        Path(args.out).write_bytes(png)
    except OSError as exc:
        print(f"error: cannot write {args.out}: {exc}", file=sys.stderr)
        return 2
    print(
        f"wrote {args.out} ({frame.width}x{frame.height}, {len(png)} bytes) "
        f"from frame {args.frame}"
    )
    return 0


def _resolve(args) -> int:
    """Print one creature's chain; exit 0 when it resolved, 1 when a link is missing."""
    try:
        ids = load_animate_ids(args.ids)
        crosswalk = load_crosswalk(args.crosswalk)
    except (IdsError, CrosswalkError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    try:
        resolved = resolve_cre_file(
            args.path, ids=ids, crosswalk=crosswalk, resref=args.resref
        )
    except CreError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if args.verbose:
        for warning in ids.warnings:
            print(f"warning: {warning}", file=sys.stderr)
        for warning in crosswalk.warnings:
            print(f"warning: {warning}", file=sys.stderr)
    for warning in resolved.warnings:
        print(f"warning: {warning}", file=sys.stderr)

    if args.json:
        print(
            json.dumps(
                {
                    "resref": resolved.resref,
                    "slot": resolved.slot_hex,
                    "slotValue": resolved.slot,
                    "name": resolved.name,
                    "animationType": resolved.animation_type,
                    "prefix": resolved.prefix,
                    "resolved": resolved.resolved,
                    "reason": resolved.reason,
                },
                indent=2,
            )
        )
    else:
        print(resolved.resref or Path(args.path).name)
        print(f"  animation slot   0x{resolved.slot:04X} ({resolved.slot})")
        print(f"  ANIMATE.IDS      {resolved.name or '—'}")
        print(f"  BAM prefix       {resolved.prefix or '—'}")
        if resolved.reason:
            print(f"  not resolved     {resolved.reason}")
        else:
            print(
                f"  BAM naming       {resolved.prefix}[sequence][direction].BAM — hop 4, per scheme"
            )
    return 0 if resolved.resolved else 1


def _print_report(bam: Bam, path: str, show_all: bool, limit: int) -> None:
    header = bam.header
    green = bam.green_index()
    print(f"{path}")
    print(
        f"  {'BAMC (zlib) -> ' if bam.source_compressed else ''}"
        f"signature {header.signature!r} version {header.version!r}"
    )
    print(f"  frames {header.frame_count}  cycles {header.cycle_count}")
    print(
        f"  transparent (RLE) index {header.transparent_index}"
        f"  first RGB(0,255,0) at {green if green is not None else 'none'}"
    )
    print(
        f"  offsets: frame table 0x{header.frame_table_offset:X}"
        f"  palette 0x{header.palette_offset:X}"
        f"  lookup 0x{header.lookup_offset:X}"
    )
    entry = bam.palette[header.transparent_index]
    print(f"  palette[{header.transparent_index}] = rgb{entry.rgb} alpha {entry.a}")

    print("  cycles:")
    for cycle in bam.cycles:
        shown = ", ".join(str(index) for index in cycle.frames[:12])
        more = "" if cycle.count <= 12 else f", … (+{cycle.count - 12})"
        print(f"    [{cycle.index}] {cycle.count} frames from lookup {cycle.first_lookup_index}: {shown}{more}")

    shown_frames = bam.frames if show_all else bam.frames[: max(0, limit)]
    print(f"  frames ({len(shown_frames)} of {len(bam.frames)} shown):")
    for frame in shown_frames:
        mode = "rle" if frame.compressed else "raw"
        print(
            f"    [{frame.index}] {frame.width}x{frame.height}"
            f" centre ({frame.center_x},{frame.center_y})"
            f" data 0x{frame.data_offset:X} {mode}"
        )
    if len(shown_frames) < len(bam.frames):
        print(f"    … {len(bam.frames) - len(shown_frames)} more (use --all)")


def _as_dict(bam: Bam, path: str, show_all: bool, limit: int) -> dict:
    header = bam.header
    frames = bam.frames if show_all else bam.frames[: max(0, limit)]
    return {
        "path": path,
        "sourceCompressed": bam.source_compressed,
        "signature": header.signature.decode("ascii", "replace"),
        "version": header.version.decode("ascii", "replace"),
        "frameCount": header.frame_count,
        "cycleCount": header.cycle_count,
        "transparentIndex": header.transparent_index,
        "greenIndex": bam.green_index(),
        "offsets": {
            "frameTable": header.frame_table_offset,
            "palette": header.palette_offset,
            "lookup": header.lookup_offset,
        },
        "cycles": [
            {
                "index": cycle.index,
                "count": cycle.count,
                "firstLookupIndex": cycle.first_lookup_index,
                "frames": list(cycle.frames),
            }
            for cycle in bam.cycles
        ],
        "frames": [
            {
                "index": frame.index,
                "width": frame.width,
                "height": frame.height,
                "centerX": frame.center_x,
                "centerY": frame.center_y,
                "dataOffset": frame.data_offset,
                "compressed": frame.compressed,
            }
            for frame in frames
        ],
        "warnings": list(bam.warnings),
    }


if __name__ == "__main__":
    raise SystemExit(main())
