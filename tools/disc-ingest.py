#!/usr/bin/env python3
"""Ingest one Baldur's Gate II disc into the RAVENBENCH card.

One disc at a time, so no merge happens here: this pulls the resource types we use
out of the BIFs that disc carries, names every output from `chitin.key`, and reports
which of the BIFs we still need are on other discs.

**Discs are disposable.** The disk has no room for all of them, so the policy is:
extract every type this project uses in one pass, verify the counts, then delete the
ISO and the unpacked tree. `chitin.key` is the only file in the whole process that cannot be
re-obtained, so it is the only one that must never be deleted. If a big type (areas,
tilesets, movies) is wanted later, re-download that one disc and run this again — the
extraction is idempotent per resref, so a second pass overwrites rather than merges.

    tools/disc-ingest.py --iso ~/Downloads/BG2_CD2.iso --label cd2
    tools/disc-ingest.py --dir /path/to/unpacked --label cd2 --copy-to-card

The KEY is the master index: a BIF on its own is anonymous, so `chitin.key` from
disc 1 must already sit in <card>/game/. BIFs are matched by basename, not by
disc number, because rips label their discs inconsistently.

Standard library only. ISO unpacking needs `xorriso`; InstallShield cabinets need
`unshield` (a userspace copy is expected at ~/opt/unshield).
"""
import argparse
import collections
import glob
import os
import shutil
import struct
import subprocess
import sys
import zlib

UNSHIELD = os.path.expanduser("~/opt/unshield/bin/unshield")
UNSHIELD_LIB = os.path.expanduser("~/opt/unshield/lib")

# IESDP resource types, both the classic 0x0001- range and the 0x03E8- range BG2 uses.
EXT = {
    0x0001: "bmp", 0x0002: "bam", 0x0003: "wav", 0x0004: "wed", 0x0005: "plt",
    0x0006: "chu", 0x0007: "tis", 0x0008: "mos", 0x0009: "itm", 0x000A: "spl",
    0x000B: "bcs", 0x000C: "ids", 0x000D: "cre", 0x000E: "are", 0x000F: "dlg",
    0x0010: "2da", 0x0011: "gam", 0x0012: "sto", 0x0013: "wmp", 0x0014: "eff",
    0x0015: "baf", 0x0016: "chr", 0x0017: "bs", 0x0018: "src", 0x0019: "vvc",
    0x001A: "vef", 0x001B: "pro", 0x001C: "bio", 0x001D: "wfx", 0x001E: "sql",
    0x03E8: "tis", 0x03E9: "bam", 0x03EA: "wed", 0x03EB: "tis", 0x03EC: "mos",
    0x03ED: "itm", 0x03EE: "spl", 0x03EF: "bcs", 0x03F0: "ids", 0x03F1: "cre",
    0x03F2: "are", 0x03F3: "dlg", 0x03F4: "2da", 0x03F5: "gam", 0x03F6: "sto",
    0x03F7: "wmp", 0x03F8: "eff", 0x03F9: "baf", 0x03FA: "chr", 0x03FB: "bs",
}

# The archives this project actually reads. Everything else on the discs (area
# tilesets, WED layouts, movies) is bulk we skip on purpose.
NEEDED_BIFS = [
    "Creature.bif", "Items.bif", "Spells.bif", "Dialog.bif", "Scripts.bif", "Project.bif",
    "CREAnim.bif", "CREAnim1.bif", "Hd0CrAn.bif", "CDCreAni.bif", "CD3CreAn.bif",
    "CD3CreA2.bif", "CD4CreAn.bif", "CD4CreA2.bif", "CD4CreA3.bif",
    "NPCAnim.bif", "CHAAnim.bif", "OBJAnim.bif", "SPELAnim.bif", "MISCAnim.bif",
    "CRIWAnim.bif", "25CreAni.bif", "25IWAnim.bif",
    "NPCSound.bif", "CRESound.bif", "CHASound.bif", "SFXSound.bif",
    "MISSound.bif", "AMBSound.bif", "NPCSoCD2.bif", "NPCSoCD3.bif",
    "NPCSoCD4.bif", "NPCHd0So.bif",
]

# Every type this project uses, in one pass (16 of them). The disc is the scarce thing,
# not the card: repeating a 640 MB download costs more than 1.2 GB of extracted files.
# Deliberately absent: are, wed, tis (the 77 AREA*.bif archives, gigabytes of tilesets),
# movies, and the small oddities nothing here reads (chu, wmp, bio, chr, gam, sql).
# Add any of them with --types if a disc is going to be kept around.
#
# pro/vvc are here on purpose: omitting them once silently lost 145 projectiles and
# 139 visual effects, because the KEY types projectiles 0x3FD and no table mapped it.
DEFAULT_TYPES = "bam,spl,wav,wavc,cre,itm,pro,vvc,2da,ids,dlg,bcs,eff,sto,mos,bmp"

# The KEY's type code cannot be trusted for BG2's animation archives: CREAnim, CHAAnim,
# OBJAnim, SPELAnim, CRIWAnim and the CreAn sets all tag their entries 0x03E8, the same
# code the area archives use for TIS tilesets, while the payloads are BAMC. So the type is
# read from the bytes themselves and the code is only a fallback.
MAGIC_EXT = [
    (b"BAMC", "bam"), (b"BAM ", "bam"), (b"TIS ", "tis"), (b"RIFF", "wav"),
    # SoA ships most of its sounds compressed; the app decodes WAVC itself.
    (b"WAVC", "wavc"),
    (b"2DA ", "2da"), (b"IDS ", "ids"), (b"DLG ", "dlg"), (b"ITM ", "itm"),
    (b"SPL ", "spl"), (b"CRE ", "cre"),
    # BMP and MOS have no four-byte signature: a bitmap starts "BM" then its size,
    # and a compressed MOS starts "MOSC". The old "BMP "/"MOS " entries could never
    # match, so both types were only ever named by the KEY's fallback.
    (b"BM", "bmp"), (b"MOSC", "mos"), (b"MOS ", "mos"),
    # Projectiles live in Project.bif and the KEY types them 0x3FD, a code the old
    # table did not map -- so 145 of them were skipped as "t0x3fd" without a word.
    (b"PRO ", "pro"), (b"VVC ", "vvc"), (b"EFF ", "eff"), (b"STO ", "sto"),
    (b"ARE ", "are"), (b"WED ", "wed"), (b"CHU ", "chu"), (b"WFX ", "wfx"),
    # CD2's movies are tagged 0x03E8 in the KEY, the same code its animations use, and
    # their payload starts "Interplay MVE". Without this they were written as .bam and
    # 10 of them (INTRO15F alone 52 MB) reached game/override as fake animations.
    (b"Inte", "mve"),
]


def magic_ext(data, offset):
    """Type named by the payload's own bytes, or None when the magic is unknown."""
    head = data[offset:offset + 4]
    for magic, ext in MAGIC_EXT:
        if head.startswith(magic):
            return ext
    return None


def sniff_ext(data, offset, fallback):
    return magic_ext(data, offset) or fallback


def die(message):
    print(f"disc-ingest: {message}", file=sys.stderr)
    sys.exit(2)


def default_card():
    user = os.environ.get("USER") or os.environ.get("LOGNAME")
    return f"/run/media/{user}/RAVENBENCH/bg2"


def unpack_iso(iso, dest):
    if not shutil.which("xorriso"):
        die("xorriso is missing; it is how an ISO is unpacked without root")
    os.makedirs(dest, exist_ok=True)
    subprocess.run(
        ["xorriso", "-osirrox", "on", "-indev", iso, "-extract", "/", dest],
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True,
    )


def unpack_cabs(root):
    """InstallShield cabinets: data1.cab holds the installer, data2.cab the payload."""
    cabs = sorted(glob.glob(os.path.join(root, "**", "*.cab"), recursive=True))
    if not cabs:
        return []
    if not os.access(UNSHIELD, os.X_OK):
        die(f"unshield not found at {UNSHIELD}; a userspace copy is needed for .cab discs")
    out = os.path.join(root, "_cab")
    os.makedirs(out, exist_ok=True)
    env = dict(os.environ, LD_LIBRARY_PATH=UNSHIELD_LIB)
    for cab in cabs:
        subprocess.run(
            [UNSHIELD, "x", "-d", out, cab],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=True,
        )
    return cabs


def load_bif(path):
    """BIF V1 and BIFC V1.0 (zlib blocks) -> ({file_index: (offset, size, type)}, bytes)."""
    with open(path, "rb") as handle:
        data = handle.read()
    if data[:4] == b"BIFC":
        uncomp_size = struct.unpack_from("<I", data, 8)[0]
        out = bytearray()
        pos = 12
        while len(out) < uncomp_size and pos + 8 <= len(data):
            dsize, csize = struct.unpack_from("<II", data, pos)
            pos += 8
            out.extend(zlib.decompress(data[pos:pos + csize]))
            pos += csize
        if len(out) != uncomp_size:
            raise ValueError(f"{path}: decompressed {len(out)} != {uncomp_size}")
        data = bytes(out)
    if data[:4] != b"BIFF":
        raise ValueError(f"{path}: not a BIFF (signature {data[:4]!r})")
    nfiles, _ntiles, foff = struct.unpack_from("<III", data, 8)
    files = {}
    for i in range(nfiles):
        loc, off, size, typ, _unk = struct.unpack_from("<IIIHH", data, foff + i * 16)
        files[loc & 0x3FFF] = (off, size, typ)
    return files, data


def read_key(key_path):
    with open(key_path, "rb") as handle:
        key = handle.read()
    sig, ver, nbif, nres, bif_off, res_off = struct.unpack_from("<4s4sIIII", key, 0)
    if sig != b"KEY " or ver != b"V1  ":
        die(f"{key_path}: not a KEY V1 (got {sig!r} {ver!r})")
    names = {}
    for i in range(nbif):
        _flen, name_off, name_len, _loc = struct.unpack_from("<IIHH", key, bif_off + i * 12)
        raw = key[name_off:name_off + name_len].rstrip(b"\x00")
        names[i] = os.path.basename(raw.decode("ascii", "replace").replace("\\", "/"))
    resources = []
    for i in range(nres):
        raw, typ, locator = struct.unpack_from("<8sHI", key, res_off + i * 14)
        resources.append((raw.split(b"\x00")[0].decode("ascii", "replace"), typ, locator))
    return names, resources, nres


def sweep_loose(staging, out_root):
    """Copy loose override files, which no BIF pass can ever reach.

    A patched BG2 disc ships an `Extra/override` (or similar) folder whose files are
    loaded *before* the archives. Those bytes are the effective data, they are not in
    `chitin.key`, and a pipeline that only walks `*.bif` loses them silently the moment
    the unpacked tree is deleted. Returns (total, new, differing).
    """
    # Only directories actually named `override`, at any depth: `Extra/` also holds
    # installer leftovers, and sweeping those would fill the output with junk.
    targets = []
    for base, dirs, _files in os.walk(staging):
        if os.path.abspath(base).startswith(out_root):
            dirs[:] = []
            continue
        for name in list(dirs):
            if name.lower() == "override":
                targets.append(os.path.join(base, name))
                dirs.remove(name)

    seen = {}
    for base_dir in targets:
        for base, _dirs, files in os.walk(base_dir):
            for name in files:
                path = os.path.join(base, name)
                try:
                    with open(path, "rb") as handle:
                        blob = handle.read()
                except OSError:
                    continue
                if len(blob) < 8:
                    continue
                candidate = os.path.splitext(name)[1].lstrip(".").lower() or "bin"
                ext = sniff_ext(blob, 0, candidate)
                # Deliberately NOT filtered by --types: these files are tiny, they are
                # the effective data, and dropping ar2209.ARE because `are` was not
                # requested is exactly the silent omission this sweep exists to end.
                seen[(os.path.splitext(name)[0].lower(), ext)] = (name, ext, blob)

    if not seen:
        return (0, 0, 0)

    dest_dir = os.path.join(out_root, "override")
    os.makedirs(dest_dir, exist_ok=True)
    new = differing = 0
    for (stem, ext), (name, _ext, blob) in seen.items():
        # Keep the original filename, case and extension: the engine looks these up by
        # the name it was patched with, so renaming to the sniffed type is not our call.
        with open(os.path.join(dest_dir, name), "wb") as handle:
            handle.write(blob)
        archived = os.path.join(out_root, ext, f"{stem}.{ext}")
        if not os.path.isfile(archived):
            new += 1
            continue
        try:
            with open(archived, "rb") as handle:
                if handle.read() != blob:
                    differing += 1
        except OSError:
            differing += 1
    return (len(seen), new, differing)


def main():
    ap = argparse.ArgumentParser(description="Ingest one BG2 disc into the card.")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--iso", help="disc image to unpack with xorriso")
    src.add_argument("--dir", help="already-unpacked disc directory")
    ap.add_argument("--label", help="staging name, e.g. cd2 (default: source basename)")
    ap.add_argument("--card", default=default_card(), help="card bg2 root")
    ap.add_argument("--key", default=None,
                    help="chitin.key to name resources with (default <card>/game/chitin.key);"
                         " Thrones of Bhaal ships its own index, so a ToB disc needs this")
    ap.add_argument("--types", default=DEFAULT_TYPES, help=f"resource types (default {DEFAULT_TYPES})")
    ap.add_argument("--copy-to-card", action="store_true",
                    help="copy bam/spl into game/override and wav into sounds/")
    ap.add_argument("--keep-iso-copy", action="store_true",
                    help="keep the unpacked ISO tree after extracting the BIFs")
    args = ap.parse_args()

    label = args.label or os.path.basename(args.iso or args.dir).replace(".iso", "")
    card = os.path.abspath(args.card)
    key_path = os.path.abspath(args.key) if args.key else os.path.join(card, "game", "chitin.key")
    if not os.path.isfile(key_path):
        die(f"no chitin.key in {os.path.dirname(key_path)}; disc 1 must be ingested first")
    wanted = {t.strip().lower() for t in args.types.split(",") if t.strip()}

    staging = os.path.join(card, "_staging", label)
    if args.iso:
        print(f"unpacking {args.iso} -> {staging}")
        unpack_iso(args.iso, staging)
    else:
        staging = os.path.abspath(args.dir)

    if os.path.isdir(os.path.join(staging, "extracted")):
        existing = sum(len(os.listdir(folder))
                       for folder in glob.glob(os.path.join(staging, "extracted", "*"))
                       if os.path.isdir(folder))
        print(f"re-ingesting {label}: {existing:,} files already here; "
              "same resrefs will be overwritten by this pass")
        if args.copy_to_card:
            print("  note: --copy-to-card writes the shared game/override and sounds/, so"
                  " re-ingesting an older disc last would replace newer media with it")
    # BIFs arrive loose under Data/ or inside an InstallShield cabinet. Unpack the cabinets
    # only when nothing is loose, so re-running over an unpacked tree costs nothing.
    def find_bifs():
        found = {}
        for path in glob.glob(os.path.join(staging, "**", "*.[bB][iI][fF]"), recursive=True):
            found.setdefault(os.path.basename(path).upper(), path)
        return found

    local = find_bifs()
    cabs = []
    if not local:
        cabs = unpack_cabs(staging)
        local = find_bifs()
    if not local:
        die(f"no .bif found under {staging}")

    names, resources, nres = read_key(key_path)
    by_index = {}
    missing_bifs = []
    for index, name in names.items():
        path = local.get(name.upper())
        if path is None:
            missing_bifs.append(name)
            continue
        try:
            by_index[index] = load_bif(path)
        except Exception as error:  # a truncated or foreign archive must not stop the pass
            print(f"  !! {name}: {error}")
            missing_bifs.append(name)

    out_root = os.path.join(staging, "extracted")
    counts = collections.Counter()
    # Files with no known magic get their type from the KEY. That is how ten movies
    # were once named .bam, so the number is printed rather than left invisible.
    key_named = collections.Counter()
    loose = sweep_loose(staging, out_root)
    skipped_types = collections.Counter()
    for resref, typ, locator in resources:
        entry = by_index.get(locator >> 20)
        if entry is None:
            skipped_types[EXT.get(typ, f"t{typ:04x}")] += 1
            continue
        files, data = entry
        found = files.get(locator & 0x3FFF)
        if found is None:
            skipped_types[EXT.get(typ, f"t{typ:04x}")] += 1
            continue
        offset, size, _ftyp = found
        sniffed = magic_ext(data, offset)
        ext = sniffed or EXT.get(typ, f"t{typ:04x}")
        if sniffed is None:
            key_named[ext] += 1
        if ext not in wanted:
            skipped_types[ext] += 1
            continue
        folder = os.path.join(out_root, ext)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, f"{resref}.{ext}"), "wb") as handle:
            handle.write(data[offset:offset + size])
        counts[ext] += 1

    print(f"\nBIFs on this disc: {len(local)}  (cabinets unpacked: {len(cabs)})")
    print(f"resources in KEY: {nres}")
    print("extracted: " + (", ".join(f"{n} {t}" for t, n in counts.most_common()) or "nothing"))
    if loose:
        n_loose, n_new, n_diff = loose
        print(f"loose override files: {n_loose} ({n_new} with no BIF counterpart, "
              f"{n_diff} differing from the archived version)")
        print("  these outrank the BIF copy in the engine, so they are the effective data")
    if skipped_types:
        top = ", ".join(f"{n} {t}" for t, n in skipped_types.most_common(5))
        print(f"skipped (types not requested): {top}")
    if key_named:
        top = ", ".join(f"{n} {t}" for t, n in key_named.most_common(5))
        print(f"named by KEY type only (unknown magic, check these): {top}")
    absent_here = [b for b in NEEDED_BIFS if b.upper() not in local]
    print(f"\nwanted archives not on this disc ({len(absent_here)}): {', '.join(absent_here)}")
    print("  that is not the same as missing from the card; `tools/card-status.py`"
          " reports what is still absent after all passes")

    if args.copy_to_card:
        pairs = [("bam", os.path.join(card, "game", "override")),
                 ("spl", os.path.join(card, "game", "override")),
                 ("wav", os.path.join(card, "sounds"))]
        for ext, dest in pairs:
            source = os.path.join(out_root, ext)
            if not os.path.isdir(source):
                continue
            os.makedirs(dest, exist_ok=True)
            copied = 0
            for path in glob.glob(os.path.join(source, f"*.{ext}")):
                shutil.copy2(path, os.path.join(dest, os.path.basename(path)))
                copied += 1
            # The override copies are the ones the engine actually loads, so copying
            # only the archived folder would hand the app the superseded version.
            laid = 0
            overrides = os.path.join(out_root, "override")
            if os.path.isdir(overrides):
                for path in glob.glob(os.path.join(overrides, "*")):
                    if os.path.splitext(path)[1].lstrip(".").lower() != ext:
                        continue
                    shutil.copy2(path, os.path.join(dest, os.path.basename(path)))
                    laid += 1
            print(f"copied {copied} .{ext} -> {dest}" +
                  (f" (plus {laid} override)" if laid else ""))

    if args.iso and not args.keep_iso_copy:
        for path in glob.glob(os.path.join(staging, "**", "*"), recursive=True):
            if os.path.isfile(path) and os.path.dirname(path).startswith(out_root):
                continue
            if os.path.isfile(path):
                os.remove(path)
        print(f"removed the unpacked ISO tree, kept {out_root}")


if __name__ == "__main__":
    main()
