#!/usr/bin/env python3
"""Build the synthetic fixture pack the Tauri smoke run serves through ravenpack://.

Everything here is generated: a 64x64 icon, a 128x64 two-frame atlas page, the four
record CSVs with their real header columns, an icon manifest, `art/animations.json` and a
checksummed `manifest.json`. No game data is copied or required.

Run from the repo root of the Tauri lane: `python3 src-tauri/fixtures/make_fixture.py`
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
PACK = ROOT / "pack"
ICONS = ROOT.parent / "icons"

CREATURE_HEADER = (
    "file,name,xp,gold,hp,ac,ac_nat,thac0,attacks,save_death,save_wand,save_poly,"
    "save_breath,save_spell,res_fire,res_cold,res_elec,res_acid,res_magic,res_slash,"
    "res_crush,res_pierce,res_missile,level1,level2,level3,str,dex,con,int,wis,cha,"
    "morale,ea,general,race,class,specific,gender,alignment,kit,deathvar,dialog,script"
)
CREATURE_ROW = (
    "ANKHEG.cre,Ankheg,975,0,43,3,-1,17,3,10,11,12,13,14,0,0,0,0,0,0,0,0,0,"
    "0,0,0,18,10,10,1,10,10,10,NEUTRAL,MONSTER,ANKHEG,ANKHEG,0,NIETHER,NEUTRAL,0x0,ankheg,ankheg,None"
)
ITEM_HEADER = "file,name,type,min_level,price,stack,weight,enchant,damage"
ITEM_ROW = "TEST01.itm,Fixture Blade,1,0,25,1,4,1,1d8+1 type1 thac0+1 spd3 rng1 atk1"
SPELL_HEADER = "file,name,type,school,level,cast_time,range,effects"
SPELL_ROW = "SPWI304.spl,Fixture Fire,1,2,3,3,35,\"12(p1=5,p2=0,dur=6)\""
ANIMATION_HEADER = "resref,source_file,frames,cycles"
ANIMATION_ROW = "ANKHEG1,ANKHEG.cre,2,1"
ICON_HEADER = "png,resref,kind,source,name,frames,size"
ICON_ROW = "icons/items/TEST01.png,TEST01,item,TEST01.itm,Fixture Blade,1,64x64"


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


def icon(path: Path) -> None:
    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rectangle((16, 16, 47, 47), fill=(198, 162, 76, 255))
    draw.rectangle((24, 24, 39, 39), fill=(20, 17, 13, 255))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG")


def atlas(path: Path) -> None:
    image = Image.new("RGBA", (128, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((4, 4, 60, 60), fill=(90, 140, 96, 255))
    draw.rectangle((16, 20, 48, 44), fill=(240, 232, 210, 255))
    draw.ellipse((68, 8, 120, 56), fill=(150, 70, 60, 255))
    draw.rectangle((80, 20, 108, 44), fill=(240, 232, 210, 200))
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="WEBP", lossless=True, method=6)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    write_text(PACK / "creatures.csv", f"{CREATURE_HEADER}\n{CREATURE_ROW}\n")
    write_text(PACK / "items.csv", f"{ITEM_HEADER}\n{ITEM_ROW}\n")
    write_text(PACK / "spells.csv", f"{SPELL_HEADER}\n{SPELL_ROW}\n")
    write_text(PACK / "animations.csv", f"{ANIMATION_HEADER}\n{ANIMATION_ROW}\n")
    write_text(PACK / "icons" / "manifest.csv", f"{ICON_HEADER}\n{ICON_ROW}\n")
    icon(PACK / "icons" / "items" / "TEST01.png")
    atlas(PACK / "atlases" / "creatures-0001.webp")

    art = {
        "schemaVersion": 1,
        "sets": [
            {
                "id": "creature:ANKHEG:walk:4",
                "sourceResref": "ANKHEG",
                "kind": "creature",
                "action": "walk",
                "direction": 4,
                "cycles": 1,
                "loop": True,
                "blended": None,
                "provenance": "fixture:bam:ANKHEG1",
                "frames": [
                    {
                        "atlas": "atlases/creatures-0001.webp",
                        "rect": {"x": 0, "y": 0, "w": 64, "h": 64},
                        "center": {"x": 32, "y": 60},
                        "durationMs": 100,
                    },
                    {
                        "atlas": "atlases/creatures-0001.webp",
                        "rect": {"x": 64, "y": 0, "w": 64, "h": 64},
                        "center": {"x": 32, "y": 56},
                        "durationMs": 100,
                    },
                ],
            }
        ],
        "missing": [
            {
                "kind": "spell",
                "resref": "SPWI304",
                "reason": "fixture pack has no spell animation",
                "source": "spells.csv",
            }
        ],
    }
    write_text(PACK / "art" / "animations.json", json.dumps(art, indent=2) + "\n")

    files = [
        ("creature", "creatures.csv", 1),
        ("item", "items.csv", 1),
        ("spell", "spells.csv", 1),
        ("animation", "animations.csv", 1),
        ("icon", "icons/manifest.csv", 1),
        ("art", "art/animations.json", 1),
    ]
    manifest = {
        "schemaVersion": 1,
        "packId": "",
        "game": "fixture",
        "extractorVersion": "0.0.0-fixture",
        "createdAt": "2026-12-02T00:00:00Z",
        "counts": {
            "creatures": 1,
            "items": 1,
            "spells": 1,
            "animations": 1,
            "icons": 1,
            "animationSets": 1,
            "frames": 2,
        },
        "files": [
            {
                "role": role,
                "path": path,
                "sha256": sha256(PACK / path),
                "bytes": (PACK / path).stat().st_size,
                "rows": rows,
            }
            for role, path, rows in files
        ],
    }
    digest = hashlib.sha256(
        "".join(f"{entry['path']}:{entry['sha256']}\n" for entry in manifest["files"]).encode()
    ).hexdigest()
    manifest["packId"] = digest
    write_text(PACK / "manifest.json", json.dumps(manifest, indent=2) + "\n")

    ICONS.mkdir(parents=True, exist_ok=True)
    for size in (32, 128, 512):
        name = "icon.png" if size == 512 else f"{size}x{size}.png"
        image = Image.new("RGBA", (size, size), (20, 17, 13, 255))
        draw = ImageDraw.Draw(image)
        margin = max(2, size // 8)
        draw.rectangle((margin, margin, size - margin, size - margin), outline=(198, 162, 76, 255), width=max(1, size // 24))
        draw.polygon(
            [
                (size * 0.30, size * 0.26),
                (size * 0.62, size * 0.26),
                (size * 0.76, size * 0.50),
                (size * 0.62, size * 0.74),
                (size * 0.30, size * 0.74),
                (size * 0.46, size * 0.50),
            ],
            fill=(198, 162, 76, 255),
        )
        image.save(ICONS / name, format="PNG")

    print(f"fixture pack: {PACK}")
    print(f"packId: {digest}")
    for entry in manifest["files"]:
        print(f"  {entry['role']:10s} {entry['path']:22s} {entry['bytes']:6d} bytes")


if __name__ == "__main__":
    main()
