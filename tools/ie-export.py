#!/usr/bin/env python3
"""Export Baldur's Gate II items and spells into Ravenstack's JSON schema.

    tools/ie-export.py --card /run/media/$USER/RAVENBENCH/bg2 \
                       --out ~/godot/iwd-game/data/import

Names come from the resource's own string reference resolved against `dialog.tlk`
(verified: 62,169 entries, `18 + 26*count == header string base`). Identity is the
resref, not the name -- the game genuinely gives several items one name, e.g.
ACIDBL.itm and ACIDOOZ1.itm both carry strref 14182 "Broken Shield".

What this does NOT invent:
  * `effect_text` carries only the mechanics actually parsed (dice, thw, speed,
    range, enchantment) and is flagged `_needs_text`.
  * spells are exported as a FACT sheet (`spell_reference.json`), not as schema
    entries: mapping BG2's nine schools onto Ravenstack's four is a design call.
  * armour and consumables are skipped: their AC and effects live in the item's
    effect opcodes, which this does not decode yet.

Every row is marked `_draft: true` and `_source: <resref>` so nothing silently
masquerades as authored content.
"""
import argparse
import glob
import json
import os
import re
import struct
import sys

# BG2 damage type -> Ravenstack's five-type vocabulary.
DAMAGE_TYPE = {
    0: "Physical", 1: "Physical", 2: "Physical", 3: "Physical", 4: "Fire",
    5: "Magic", 6: "Magic", 7: "Poison", 8: "Magic", 9: "Fire",
    10: "Magic", 11: "Poison",
}

# ITEMTYPE ids established by sampling real files (itemtype.2da is not shipped
# inside the BIFs this install has, so these were read off the data itself).
WEAPON_TYPES = {5, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 29, 30, 31}

EXT_HEADER = 56  # ITM V1 extended header; one per attack mode


class Tlk:
    def __init__(self, path):
        with open(path, "rb") as handle:
            self.data = handle.read()
        if self.data[:4] != b"TLK " or self.data[4:8] != b"V1  ":
            raise ValueError(f"{path}: not a TLK V1")
        _lang, self.count, self.base = struct.unpack_from("<HII", self.data, 8)
        expected = 18 + 26 * self.count
        if expected != self.base:
            raise ValueError(f"{path}: string table at {self.base}, expected {expected}")
        self._cache = {}

    def __getitem__(self, ref):
        if ref in self._cache:
            return self._cache[ref]
        if ref < 0 or ref >= self.count:
            text = ""
        else:
            _flags, _snd, _vol, _pitch, off, length = struct.unpack_from(
                "<H8sIIII", self.data, 18 + ref * 26)
            text = self.data[self.base + off:self.base + off + length].decode(
                "cp1252", "replace").replace("\n", " ").replace("\r", " ").strip()
        self._cache[ref] = text
        return text


def parse_itm(raw, tlk):
    if raw[:4] != b"ITM " or len(raw) < 0x68:
        return None
    unid, ident = struct.unpack_from("<ii", raw, 0x08)
    name = tlk[ident] or tlk[unid]
    enchant = struct.unpack_from("<I", raw, 0x60)[0]
    ext_off, ext_cnt = struct.unpack_from("<IH", raw, 0x64)
    best = None
    for h in range(min(ext_cnt, 64)):
        hoff = ext_off + h * EXT_HEADER
        if hoff + EXT_HEADER > len(raw):
            break
        thrown = raw[hoff + 0x18]
        sides = raw[hoff + 0x16]
        if thrown < 1 or sides < 2:
            continue
        bonus = struct.unpack_from("<H", raw, hoff + 0x1A)[0]
        # 0xFFFF and three-digit bonuses are sentinels (instant-kill weapons), not dice:
        # DAGGSHIT reads 1d2+65535 and KILLSW01 1d10+1000. Clamp rather than print them.
        if bonus > 20:
            bonus = 0
        candidate = {
            "dice": f"{thrown}d{sides}" + (f"+{bonus}" if bonus else ""),
            "bonus": bonus,
            "type": DAMAGE_TYPE.get(struct.unpack_from("<H", raw, hoff + 0x1C)[0], "Physical"),
            "thac0": struct.unpack_from("<h", raw, hoff + 0x14)[0],
            "speed": raw[hoff + 0x12],
            "range": struct.unpack_from("<H", raw, hoff + 0x0E)[0],
            "score": thrown * sides + bonus,
        }
        if best is None or candidate["score"] > best["score"]:
            best = candidate
    if best is None:
        return None
    best["name"] = name
    best["enchant"] = enchant
    best["item_type"] = struct.unpack_from("<H", raw, 0x1C)[0]
    best["price"] = struct.unpack_from("<I", raw, 0x34)[0]
    return best


def parse_spl(raw, tlk):
    if raw[:4] != b"SPL " or len(raw) < 0x70:
        return None
    name = tlk[struct.unpack_from("<i", raw, 0x08)[0]]
    level = struct.unpack_from("<I", raw, 0x34)[0]
    school = raw[0x25] if len(raw) > 0x25 else 0
    ext_off, ext_cnt = struct.unpack_from("<IH", raw, 0x64)
    feat_off = struct.unpack_from("<I", raw, 0x6A)[0] if len(raw) > 0x6E else 0
    opcodes = []
    for h in range(min(ext_cnt, 16)):
        hoff = ext_off + h * 40
        if hoff + 40 > len(raw):
            break
        fc = struct.unpack_from("<H", raw, hoff + 0x1E)[0]
        fi = struct.unpack_from("<H", raw, hoff + 0x20)[0]
        for k in range(min(fc, 40)):
            boff = feat_off + (fi + k) * 48
            if boff + 48 > len(raw):
                break
            op = struct.unpack_from("<H", raw, boff)[0]
            if op:
                opcodes.append(op)
    return {"name": name, "level": level, "school": school,
            "opcodes": sorted(set(opcodes))}


def slug(resref):
    return re.sub(r"[^a-z0-9]+", "_", resref.lower()).strip("_")


def main():
    ap = argparse.ArgumentParser(description="Export BG2 items/spells to Ravenstack JSON.")
    ap.add_argument("--card", default=os.path.expanduser(
        "/run/media/%s/RAVENBENCH/bg2" % os.environ.get("USER", "")))
    ap.add_argument("--out", default=os.path.expanduser("~/godot/iwd-game/data/import"))
    ap.add_argument("--limit", type=int, default=0, help="cap rows per file (0 = all)")
    args = ap.parse_args()

    card = os.path.abspath(args.card)
    tlk_path = os.path.join(card, "game", "dialog.tlk")
    if not os.path.isfile(tlk_path):
        sys.exit(f"ie-export: no dialog.tlk at {tlk_path}")
    tlk = Tlk(tlk_path)

    src = None
    for candidate in sorted(glob.glob(os.path.join(card, "_staging", "*", "extracted"))):
        if os.path.isdir(os.path.join(candidate, "itm")):
            src = candidate
            break
    if src is None:
        sys.exit(f"ie-export: no _staging/*/extracted/itm under {card}")
    print(f"reading {src}")

    override = os.path.join(src, "override")

    def sources(ext):
        """Archived files with the override copies laid over them, keyed by resref.

        The engine loads `override/` before the archives, so a pipeline that reads only
        the archived folders exports bytes the game no longer uses. On disc 1, 129 of
        the 132 override files differ from their archived counterpart.
        """
        found = {os.path.splitext(os.path.basename(p))[0].lower(): p
                 for p in glob.glob(os.path.join(src, ext, f"*.{ext}"))}
        laid = 0
        if os.path.isdir(override):
            for path in glob.glob(os.path.join(override, "*")):
                stem, suffix = os.path.splitext(os.path.basename(path))
                if suffix.lstrip(".").lower() != ext:
                    continue
                if stem.lower() in found:
                    laid += 1
                found[stem.lower()] = path
        return sorted(found.values()), laid

    itm_paths, itm_over = sources("itm")
    spl_paths, spl_over = sources("spl")
    if itm_over or spl_over:
        print(f"override laid over the archives: {itm_over} itm, {spl_over} spl")

    weapons = []
    for path in itm_paths:
        with open(path, "rb") as handle:
            raw = handle.read()
        item = parse_itm(raw, tlk)
        if item is None:
            continue
        # item_type 0 is the creature/misc bucket: ooze claws and quest junk whose
        # damage dice are real but whose names are shared placeholders.
        if item["item_type"] not in WEAPON_TYPES:
            continue
        resref = os.path.splitext(os.path.basename(path))[0]
        enchant = item["enchant"]
        # 0x60 does track enchantment (Flail +1 -> 1, Battle Axe +2 -> 2) but reads 0 for the
        # Aegis Fang family, so the stronger of enchantment and damage bonus sets the tier.
        power = max(enchant, item["bonus"])
        tier = "rusty" if power == 0 else ("steel" if power <= 2 else "rune-etched")
        effect = "Damage %s (%s), THAC0 %+d, speed %d, range %d, enchantment +%d." % (
            item["dice"], item["type"], item["thac0"], item["speed"], item["range"], enchant)
        weapons.append({
            "id": slug(resref),
            "name": item["name"] or resref.upper(),
            "tier": tier,
            "classes": ["Fighter", "Rogue", "Cleric", "Mage"],
            "damage": [{"dice": item["dice"], "type": item["type"]}],
            "effect_text": effect,
            "lore": "",
            "ranged": item["range"] > 1,
            "_draft": True,
            "_needs_text": True,
            "_source": resref,
            "_item_type": item["item_type"],
            "_enchant": enchant,
            "_bonus": item["bonus"],
            "_price": item["price"],
        })
        if args.limit and len(weapons) >= args.limit:
            break

    spells = []
    for path in spl_paths:
        with open(path, "rb") as handle:
            raw = handle.read()
        spell = parse_spl(raw, tlk)
        if spell is None:
            continue
        resref = os.path.splitext(os.path.basename(path))[0]
        spells.append({
            "id": slug(resref),
            "name": spell["name"] or resref.upper(),
            "level": spell["level"],
            "bg2_school": spell["school"],
            "opcodes": spell["opcodes"],
            "_draft": True,
            "_source": resref,
        })
        if args.limit and len(spells) >= args.limit:
            break

    os.makedirs(args.out, exist_ok=True)
    wpath = os.path.join(args.out, "weapons.json")
    spath = os.path.join(args.out, "spell_reference.json")
    with open(wpath, "w") as handle:
        json.dump(weapons, handle, indent=2)
    with open(spath, "w") as handle:
        json.dump(spells, handle, indent=2)

    names = [w["name"] for w in weapons]
    print(f"weapons.json:        {len(weapons)} rows -> {wpath}")
    print(f"spell_reference.json:{len(spells)} rows -> {spath}")
    print(f"distinct weapon names: {len(set(names))}  (resrefs are unique by construction)")
    tiers = {}
    for w in weapons:
        tiers[w["tier"]] = tiers.get(w["tier"], 0) + 1
    print("tiers:", tiers)


if __name__ == "__main__":
    main()
