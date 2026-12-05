#!/usr/bin/env python3
"""Print what is on the research card and what it is still missing. Read-only.

    tools/card-status.py
    tools/card-status.py --card /run/media/$USER/RAVENBENCH/bg2

Every number is read from the filesystem on this run, so nothing here goes stale
the way hand-written counts in a manifest do.
"""
import argparse
import collections
import glob
import importlib.util
import os
import struct
import sys


def _ingest():
    """Import disc-ingest.py from this directory: one owner for the KEY parser, the
    archive list and the type table. Two copies drifted once (Project.bif was missing
    from the list the ingester reports against but present in this one), which is the
    same silent-omission shape as the bug that lost 145 projectiles."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "disc-ingest.py")
    spec = importlib.util.spec_from_file_location("disc_ingest", path)
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except OSError as error:
        sys.exit(f"card-status: needs disc-ingest.py beside it ({error})")
    return module


_INGEST = _ingest()
NEEDED_BIFS = _INGEST.NEEDED_BIFS
read_key = _INGEST.read_key


def key_facts(card, key_path):
    if not os.path.isfile(key_path):
        print(f"  chitin.key   MISSING  <-- every disc is named through this one")
        return None
    with open(key_path, "rb") as handle:
        blob = handle.read()
    if blob[:4] != b"KEY ":
        print(f"  chitin.key   present but not a KEY ({blob[:4]!r})")
        return None
    nbif, nres, _bo, _ro = struct.unpack_from("<IIII", blob, 8)
    print(f"  chitin.key   {len(blob):>10,} bytes   {nbif} archives, {nres:,} resources")
    return nbif, nres


def main():
    ap = argparse.ArgumentParser(description="Report card contents. Read-only.")
    ap.add_argument("--card", default=os.path.expanduser(
        "/run/media/%s/RAVENBENCH/bg2" % os.environ.get("USER", "")))
    args = ap.parse_args()
    card = os.path.abspath(args.card)
    if not os.path.isdir(card):
        sys.exit(f"card-status: {card} is not a directory")

    print(f"card: {card}")
    key_facts(card, os.path.join(card, "game", "chitin.key"))
    tlk = os.path.join(card, "game", "dialog.tlk")
    if os.path.isfile(tlk):
        print(f"  dialog.tlk   {os.path.getsize(tlk):>10,} bytes")
    else:
        print("  dialog.tlk   MISSING  <-- no resource can be named or described")

    total = 0
    raw_bifs = set()
    print("\ndiscs ingested")
    staging_dirs = sorted(d for d in glob.glob(os.path.join(card, "_staging", "*"))
                          if os.path.isdir(d))
    if not staging_dirs:
        print("  (none)")
    for staging in staging_dirs:
        label = os.path.basename(staging)
        extracted = os.path.join(staging, "extracted")
        counts = collections.Counter()
        for folder in sorted(glob.glob(os.path.join(extracted, "*"))):
            if os.path.isdir(folder):
                counts[os.path.basename(folder)] = len(os.listdir(folder))
        grand = sum(counts.values())
        total += grand
        print(f"  {label}: {grand:,} files")
        if counts:
            print("    " + "  ".join(f"{k} {v:,}" for k, v in sorted(counts.items())))
        cab = os.path.join(staging, "data2.cab")
        if os.path.isfile(cab):
            print(f"    kept: data2.cab ({os.path.getsize(cab) // 1024 // 1024} MB) "
                  "- still the source for any type not yet extracted")
        for bif in glob.glob(os.path.join(staging, "**", "*.bif"), recursive=True):
            raw_bifs.add(os.path.basename(bif).upper())

    print(f"\ntotal extracted: {total:,} files")

    print(f"raw BIFs still on card: {len(raw_bifs)} (they are deleted after extraction,"
          " so this is not a completeness signal)")

    # Completeness is about CONTENT, not raw archives: an archive whose files are
    # already extracted is done even though its BIF is long gone. For each needed
    # archive, look up its resource names in the KEY and check whether any of them
    # exist as extracted files.
    key_path = os.path.join(card, "game", "chitin.key")
    if not os.path.isfile(key_path):
        return
    present_files = set()
    for folder in glob.glob(os.path.join(card, "_staging", "*", "extracted", "*")):
        if os.path.isdir(folder):
            present_files.update(f.lower() for f in os.listdir(folder))
    names, resources, _nres = read_key(key_path)
    samples = collections.defaultdict(list)
    for resref, _typ, locator in resources:
        bucket = samples[locator >> 20]
        if len(bucket) < 6:
            bucket.append(resref.lower())

    # Report a RATIO, not a verdict. Resrefs repeat across archives (the same
    # animation can live in two CreAn sets), so a resref found here does not prove
    # the archive was ingested. Zero matches is the only sound "absent" signal.
    absent, partial, not_in_key = [], [], []
    for wanted in NEEDED_BIFS:
        index = next((i for i, n in names.items() if n.upper() == wanted.upper()), None)
        if index is None:
            not_in_key.append(wanted)
            continue
        if not samples[index]:
            continue
        found = sum(1 for s in samples[index]
                    if any(f.startswith(s + ".") for f in present_files))
        total = len(samples[index])
        if found == 0:
            absent.append(wanted)
        elif found < total:
            partial.append(f"{wanted} {found}/{total}")

    print(f"archives with no trace in extracted content: {len(absent)}")
    if absent:
        print("  " + ", ".join(absent))
    if partial:
        print("archives only partly represented (resrefs repeat across archives, so"
              " this is a hint, not proof):")
        print("  " + ", ".join(partial))
    if not_in_key:
        print(f"not in this chitin.key at all: {len(not_in_key)}")
        print("  " + ", ".join(not_in_key))
        print("  (a later expansion such as ToB ships its own KEY; ingesting it needs"
              " that index, not this one)")


if __name__ == "__main__":
    main()
