"""Generate the studio's built-in sample library.

Everything this writes is synthetic: procedural shapes, tones and format bytes, no game
bytes. It exists so every screen has something real to open with no game install, and so the
TypeScript decoders can be checked against bytes built by an independent encoder.

Run from this directory:

    python3 make_demo_assets.py

Output, all under `public/demo/`:

- `ember-wisp.bam` — BAM v1 creature animation, 29 frames, 5 cycles
- `emberlance.bam` — BAM v1 spell effect, 15 frames, 3 cycles (the cast visual)
- `cue-arcane.wav` — 1.4 s RIFF cue (the original demo sound)
- `cinder-gate.bam` + `MOS9000.PVRZ` — BAM v2 whose 3 frames are cut from a DXT1 page
- `sample-voice.wavc` — 2.0 s WAVC (12-byte wrapper) around 16-bit PCM, a cast utterance
- `RVICON01.bam` — the sample spell's spellbook icon, so the SPL's icon resref resolves
- `rven01.spl` — SPL v1 (114-byte header) describing the sample spell
"""

from __future__ import annotations

import math
import os
import struct
import wave
import zlib

from ravenpack.bam import PaletteEntry
from ravenpack.fixtures import FrameSpec, build_bam

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "public", "demo"))

#: Index 0 is transparent. The rest are a warm ember ramp plus a few cool accents.
COLOURS = [
    (0, 0, 0),        # 0 transparent
    (26, 18, 16),     # 1 smoke
    (59, 29, 18),     # 2 deep ember
    (107, 42, 18),    # 3 ember
    (168, 60, 20),    # 4 fire
    (224, 102, 28),   # 5 flame
    (255, 154, 46),   # 6 bright flame
    (255, 209, 102),  # 7 gold
    (255, 243, 196),  # 8 core
    (74, 74, 90),     # 9 ash blue
    (74, 107, 139),   # 10 steel blue
    (200, 216, 232),  # 11 pale blue
    (139, 26, 26),    # 12 deep red
    (255, 85, 51),    # 13 hot red
    (255, 255, 255),  # 14 white
    (61, 107, 74),    # 15 verdigris
]


def palette() -> list[PaletteEntry]:
    entries = [PaletteEntry(r=0, g=0, b=0, a=0) for _ in range(256)]
    for index, (red, green, blue) in enumerate(COLOURS):
        entries[index] = PaletteEntry(r=red, g=green, b=blue, a=0)
    for index in range(len(COLOURS), 256):
        entries[index] = PaletteEntry(r=index % 256, g=(index * 3) % 256, b=(index * 7) % 256, a=0)
    return entries


class Canvas:
    """A tiny indexed-pixel canvas with the few primitives the demo art needs."""

    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.pixels = bytearray(width * height)

    def put(self, x: int, y: int, colour: int) -> None:
        if not (0 <= x < self.width and 0 <= y < self.height):
            return
        self.pixels[y * self.width + x] = colour

    def disc(self, cx: float, cy: float, radius: float, colour: int) -> None:
        limit = int(radius) + 1
        for dy in range(-limit, limit + 1):
            for dx in range(-limit, limit + 1):
                if dx * dx + dy * dy <= radius * radius:
                    self.put(int(cx) + dx, int(cy) + dy, colour)

    def ring(self, cx: float, cy: float, radius: float, colour: int, thickness: float = 1.0) -> None:
        limit = int(radius) + 2
        inner = (radius - thickness) ** 2
        outer = (radius + thickness) ** 2
        for dy in range(-limit, limit + 1):
            for dx in range(-limit, limit + 1):
                distance = dx * dx + dy * dy
                if inner <= distance <= outer:
                    self.put(int(cx) + dx, int(cy) + dy, colour)

    def line(self, x0: float, y0: float, x1: float, y1: float, colour: int) -> None:
        steps = max(abs(int(x1) - int(x0)), abs(int(y1) - int(y0)))
        if steps == 0:
            self.put(int(x0), int(y0), colour)
            return
        for step in range(steps + 1):
            t = step / steps
            self.put(round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t), colour)


def draw_wisp(canvas: Canvas, cx: float, cy: float, phase: float, mode: str) -> None:
    """One ember wisp, pose chosen by ``mode``; ``phase`` is 0..1 through the sequence."""
    angle = phase * math.tau
    if mode == "hit":
        # A struck wisp scatters: pale core, embers flying outward, no tail.
        canvas.disc(cx, cy, 7, 14)
        canvas.disc(cx, cy, 4, 11)
        for index in range(9):
            spark = angle + index * math.tau / 9
            distance = 9 + (index % 3) * 3
            canvas.put(round(cx + math.cos(spark) * distance), round(cy + math.sin(spark) * distance), 13)
        return

    bob = math.sin(angle) * (2.5 if mode == "idle" else 1.2)
    x = cx + (math.sin(angle * 2) * 6 if mode == "walk" else 0)
    y = cy + bob

    # Tail: a curl of shrinking embers trailing below the orb.
    for index in range(16):
        t = index / 16
        tail_angle = angle + 1.7 + t * 2.6
        distance = 5 + t * 18
        colour = 5 if t < 0.35 else 4 if t < 0.65 else 3 if t < 0.85 else 2
        canvas.put(round(x + math.cos(tail_angle) * distance * 0.55), round(y + distance * 0.72), colour)
        if t > 0.15:
            canvas.put(round(x + 1 + math.cos(tail_angle) * distance * 0.55), round(y + distance * 0.72), colour)

    # Orb body: outer flame, inner gold, hot core.
    radius = 8 + math.sin(angle * 3) * 1.2
    canvas.disc(x, y, radius, 5)
    canvas.disc(x, y, radius - 2.2, 6)
    canvas.disc(x, y, radius - 4.4, 7)
    canvas.disc(x, y, max(1.4, radius - 6), 8)

    # Orbiting cinders.
    for index in range(6):
        spark = angle * 1.5 + index * math.tau / 6
        distance = 13 + math.sin(angle * 2 + index) * 3
        canvas.put(round(x + math.cos(spark) * distance), round(y + math.sin(spark) * distance * 0.85), 6)
        canvas.put(round(x + math.cos(spark) * distance), round(y + math.sin(spark) * distance * 0.85) + 1, 4)

    if mode == "attack":
        # A jab of flame to the right, brightest at the tip.
        reach = 14 + phase * 20
        for offset in (-1, 0, 1):
            canvas.line(x + 6, y + offset, x + reach, y + offset, 7 if offset == 0 else 6)
        canvas.disc(x + reach, y, 3, 8)
        canvas.ring(x + reach, y, 5, 6, 1)
    elif mode == "cast":
        # A rune ring opening around the wisp.
        canvas.ring(x, y, 12 + phase * 12, 6, 0.6)
        canvas.ring(x, y, 9 + phase * 9, 7, 0.4)
        for index in range(8):
            rune = angle + index * math.tau / 8
            distance = 15 + phase * 10
            canvas.put(round(x + math.cos(rune) * distance), round(y + math.sin(rune) * distance), 8)
    elif mode == "walk":
        # Speed lines behind the direction of travel.
        for index in range(3):
            streak_y = y - 5 + index * 5
            canvas.line(x - 16 - index * 3, streak_y, x - 6, streak_y, 3)


WISP_CYCLES = [
    ("Idle", 6, "idle"),
    ("Walk", 8, "walk"),
    ("Attack", 5, "attack"),
    ("Cast", 7, "cast"),
    ("Hit", 3, "hit"),
]


def build_wisp() -> bytes:
    frames: list[FrameSpec] = []
    cycles: list[tuple[int, ...]] = []
    for _label, count, mode in WISP_CYCLES:
        first = len(frames)
        for index in range(count):
            canvas = Canvas(64, 64)
            draw_wisp(canvas, 32, 30, index / count, mode)
            frames.append(FrameSpec(64, 64, 32, 56, bytes(canvas.pixels)))
        cycles.append(tuple(range(first, first + count)))
    return build_bam(frames, cycles, palette=palette(), transparent_index=0)


def build_spell() -> bytes:
    """Charge, bolt, impact: a 96x64 spell effect with three cycles."""
    frames: list[FrameSpec] = []
    cycles: list[tuple[int, ...]] = []

    charge = 4
    first = len(frames)
    for index in range(charge):
        canvas = Canvas(96, 64)
        t = index / charge
        draw_wisp(canvas, 20, 32, t, "cast")
        canvas.disc(20, 32, 4 + t * 5, 14)
        frames.append(FrameSpec(96, 64, 20, 48, bytes(canvas.pixels)))
    cycles.append(tuple(range(first, first + charge)))

    launch = 5
    first = len(frames)
    for index in range(launch):
        canvas = Canvas(96, 64)
        t = (index + 1) / launch
        head = 20 + t * 52
        for tail in range(18):
            x = head - tail * 1.6
            colour = 8 if tail < 3 else 7 if tail < 7 else 6 if tail < 11 else 5 if tail < 15 else 4
            canvas.disc(x, 32 + math.sin((x + index) * 0.25) * 1.5, max(0.8, 4 - tail * 0.16), colour)
        canvas.disc(head + 3, 32, 5, 14)
        frames.append(FrameSpec(96, 64, 20, 48, bytes(canvas.pixels)))
    cycles.append(tuple(range(first, first + launch)))

    impact = 6
    first = len(frames)
    for index in range(impact):
        canvas = Canvas(96, 64)
        t = index / (impact - 1)
        cx = 78
        canvas.ring(cx, 32, 4 + t * 26, 6 if t < 0.6 else 5, 1.2 - t * 0.8)
        canvas.ring(cx, 32, 2 + t * 16, 8, 0.8)
        for spark in range(14):
            angle = spark * math.tau / 14 + t
            distance = 3 + t * (18 + (spark % 4) * 6)
            canvas.disc(cx + math.cos(angle) * distance, 32 + math.sin(angle) * distance, max(0.8, 2.4 - t * 2), 7 if spark % 3 else 13)
        frames.append(FrameSpec(96, 64, 20, 48, bytes(canvas.pixels)))
    cycles.append(tuple(range(first, first + impact)))

    return build_bam(frames, cycles, palette=palette(), transparent_index=0)


def build_cue() -> bytes:
    """A 1.4 s arcane cue: three syllables of vibrato tone plus a breath layer."""
    rate = 22050
    seconds = 1.4
    total = int(rate * seconds)
    samples = bytearray()
    syllables = [(0.00, 0.28), (0.36, 0.30), (0.74, 0.52)]
    for index in range(total):
        t = index / rate
        value = 0.0
        for start, length in syllables:
            if not (start <= t <= start + length):
                continue
            local = (t - start) / length
            envelope = math.sin(math.pi * local) ** 1.6
            vibrato = math.sin(math.tau * 5.2 * (t - start)) * 5.5
            base = 196.0 * (1.0 + 0.06 * math.sin(math.pi * local))
            for harmonic, weight in ((1.0, 0.55), (2.0, 0.22), (3.01, 0.12), (4.98, 0.05)):
                value += weight * envelope * math.sin(math.tau * (base * harmonic + vibrato) * (t - start))
            # A short band of noise at the attack reads as breath, not as a click.
            if local < 0.12:
                value += (0.10 * envelope) * math.sin(index * 12.9898) * math.cos(index * 4.1414)
        value *= 0.52
        samples += struct.pack("<h", max(-32767, min(32767, int(value * 32767))))

    path = os.path.join(OUT, "cue-arcane.wav")
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(bytes(samples))
    return bytes(samples)


def build_icon() -> bytes:
    """A 32x32 sword icon: the inventory art an item or weapon row shows."""
    canvas = Canvas(32, 32)
    # Blade, tip at (25,6) down-left to the hilt at (10,21); pale steel with a white edge.
    for step in range(16):
        x = 25 - step
        y = 6 + step
        canvas.put(x, y, 11)
        canvas.put(x + 1, y, 14)
        canvas.put(x, y + 1, 10)
    # Crossguard, perpendicular to the blade.
    canvas.line(5, 18, 13, 26, 7)
    canvas.line(5, 19, 13, 27, 6)
    # Grip and pommel.
    for step in range(4):
        canvas.put(9 - step, 22 + step, 3)
        canvas.put(10 - step, 22 + step, 2)
    canvas.disc(4, 27, 1.8, 7)
    return build_bam(
        [FrameSpec(32, 32, 16, 16, bytes(canvas.pixels))],
        [(0,)],
        palette=palette(),
        transparent_index=0,
    )


GATE_PAGE = 9000
GATE_SIZE = 48
GATE_FRAMES = 3


def gate_colour(frame: int, block_x: int, block_y: int) -> tuple[int, int, int]:
    """The flat colour of one 4x4 block in a portal frame (blocky on purpose)."""
    distance = math.hypot(block_x - 5.5, block_y - 5.5)
    if frame == 0:
        if distance < 3.0:
            return (59, 29, 18)
        if distance < 4.6:
            return (107, 42, 18)
        return (26, 18, 16)
    if frame == 1:
        if distance < 1.8:
            return (255, 154, 46)
        if distance < 4.0:
            return (168, 60, 20)
        if distance < 5.2:
            return (107, 42, 18)
        return (26, 18, 16)
    if distance < 1.6:
        return (255, 243, 196)
    if distance < 3.4:
        return (255, 209, 102)
    if distance < 5.0:
        return (255, 154, 46)
    if distance < 6.2:
        return (168, 60, 20)
    return (59, 29, 18)


def _pack_dxt1_block(colour: tuple[int, int, int]) -> bytes:
    """One flat 4x4 DXT1 block: c0 is the colour and every pixel uses palette index 0."""
    red, green, blue = colour
    c0 = ((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3)
    c1 = c0 - 1 if c0 > 0 else 0
    return struct.pack("<HHI", c0, c1, 0)


def build_gate() -> tuple[bytes, bytes]:
    """A BAM v2 with three frames cut from one DXT1 PVRZ page, plus the page itself."""
    blocks_per_row = GATE_SIZE // 4
    block_rows = GATE_FRAMES * (GATE_SIZE // 4)
    page = bytearray()
    for frame in range(GATE_FRAMES):
        for block_y in range(blocks_per_row):
            for block_x in range(blocks_per_row):
                page += _pack_dxt1_block(gate_colour(frame, block_x, block_y))
    assert len(page) == blocks_per_row * block_rows * 8 == 3456, len(page)

    header = struct.pack(
        "<IIQIIIIIIIII",
        0x03525650,  # PVR v3
        0,  # flags
        7,  # DXT1 / BC1
        0,  # colour space
        0,  # channel type
        GATE_SIZE * GATE_FRAMES,  # height: the three frames stacked
        GATE_SIZE,  # width
        1,  # depth
        1,  # surfaces
        1,  # faces
        1,  # mipmaps
        0,  # metadata
    )
    assert len(header) == 0x34, len(header)
    pvrz = zlib.compress(header + bytes(page), 9)

    frame_entries = 0x20
    cycle_entries = frame_entries + GATE_FRAMES * 12
    data_blocks = cycle_entries + 4
    out = bytearray(data_blocks + GATE_FRAMES * 28)
    struct.pack_into("<4s4sIII", out, 0, b"BAM ", b"V2  ", GATE_FRAMES, 1, GATE_FRAMES)
    struct.pack_into("<III", out, 0x14, frame_entries, cycle_entries, data_blocks)
    for frame in range(GATE_FRAMES):
        struct.pack_into(
            "<HHhhHH",
            out,
            frame_entries + frame * 12,
            GATE_SIZE,
            GATE_SIZE,
            24,
            40,
            frame,
            1,
        )
    struct.pack_into("<HH", out, cycle_entries, GATE_FRAMES, 0)
    for frame in range(GATE_FRAMES):
        struct.pack_into(
            "<IIIIIII",
            out,
            data_blocks + frame * 28,
            GATE_PAGE,
            0,
            frame * GATE_SIZE,
            GATE_SIZE,
            GATE_SIZE,
            0,
            0,
        )
    assert len(out) == data_blocks + GATE_FRAMES * 28
    return bytes(out), pvrz


def build_voice() -> bytes:
    """A 2.0 s cast utterance as a WAVC around 16-bit PCM.

    Written with the 12-byte WAVC wrapper some conversion tools emit; the payload is a
    normal RIFF file, which is what the workbench's WAVC unwrap path has to find.
    """
    rate = 22050
    total = rate * 2
    samples = bytearray()
    for index in range(total):
        t = index / rate
        # Attack, held body with a fall in pitch, then a short decay.
        envelope = min(1.0, t / 0.06) * (0.55 + 0.45 * math.cos(math.pi * min(1.0, t / 2.0)))
        if t > 1.72:
            envelope *= max(0.0, (2.0 - t) / 0.28)
        pitch = 178.0 - 26.0 * min(1.0, t / 1.8) + math.sin(math.tau * 5.1 * t) * 3.2
        value = 0.0
        value += 0.62 * math.sin(math.tau * pitch * t)
        value += 0.24 * math.sin(math.tau * (pitch * 2.0 + 1.5) * t)
        value += 0.16 * math.sin(math.tau * 690.0 * t + 0.4 * math.sin(math.tau * 4.0 * t))
        value += 0.10 * math.sin(math.tau * 1180.0 * t)
        if t < 0.10:
            value += 0.12 * math.sin(index * 12.9898) * math.cos(index * 4.1414)
        samples += struct.pack("<h", max(-32767, min(32767, int(value * envelope * 0.62 * 32767))))

    data = bytes(samples)
    riff = (
        b"RIFF"
        + struct.pack("<I", 36 + len(data))
        + b"WAVE"
        + b"fmt "
        + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
        + b"data"
        + struct.pack("<I", len(data))
        + data
    )
    wavc = b"WAVC" + b"V1  " + struct.pack("<I", len(riff)) + riff
    assert len(data) == 2 * total == 88200, len(data)
    return wavc


def build_spell_file() -> bytes:
    """A SPL v1 header for the sample spell (IESDP: 114-byte header, no ext. headers)."""
    out = bytearray(0x72)
    out[0:8] = b"SPL V1  "
    out[0x10:0x18] = b"RVCASTA1"  # completion sound
    struct.pack_into("<H", out, 0x1C, 1)  # type: wizard
    struct.pack_into("<I", out, 0x1E, 0)  # exclusion flags
    struct.pack_into("<H", out, 0x22, 9)  # casting graphics (Necromancy glow)
    out[0x25] = 5  # school: Evocation
    out[0x27] = 0  # secondary type
    struct.pack_into("<I", out, 0x34, 3)  # level
    out[0x3A:0x42] = b"RVICON01"  # spellbook icon
    struct.pack_into("<I", out, 0x64, 0x72)  # extended header offset
    struct.pack_into("<H", out, 0x68, 0)  # extended header count
    struct.pack_into("<I", out, 0x6A, 0x72)  # feature block table offset
    struct.pack_into("<H", out, 0x6E, 0)  # casting feature offset
    struct.pack_into("<H", out, 0x70, 0)  # casting feature count
    assert len(out) == 0x72
    assert struct.unpack_from("<I", out, 0x34)[0] == 3
    assert struct.unpack_from("<I", out, 0x64)[0] == 0x72
    return bytes(out)


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    wisp = build_wisp()
    spell = build_spell()
    icon = build_icon()
    gate, gate_page = build_gate()
    voice = build_voice()
    spell_file = build_spell_file()
    with open(os.path.join(OUT, "ember-wisp.bam"), "wb") as handle:
        handle.write(wisp)
    with open(os.path.join(OUT, "emberlance.bam"), "wb") as handle:
        handle.write(spell)
    with open(os.path.join(OUT, "RVICON01.bam"), "wb") as handle:
        handle.write(icon)
    with open(os.path.join(OUT, "cinder-gate.bam"), "wb") as handle:
        handle.write(gate)
    with open(os.path.join(OUT, "MOS9000.PVRZ"), "wb") as handle:
        handle.write(gate_page)
    with open(os.path.join(OUT, "sample-voice.wavc"), "wb") as handle:
        handle.write(voice)
    with open(os.path.join(OUT, "rven01.spl"), "wb") as handle:
        handle.write(spell_file)
    build_cue()

    # A broken v2 build must fail here, not in the browser.
    assert gate[:8] == b"BAM V2  ", gate[:8]
    assert struct.unpack_from("<III", gate, 8) == (GATE_FRAMES, 1, GATE_FRAMES)
    assert struct.unpack_from("<III", gate, 0x14) == (0x20, 0x44, 0x48)
    page_bytes = zlib.decompress(gate_page)
    assert len(page_bytes) == 0x34 + 3456, len(page_bytes)
    assert struct.unpack_from("<I", page_bytes, 0)[0] == 0x03525650
    assert struct.unpack_from("<I", page_bytes, 8)[0] == 7

    sizes = {
        "ember-wisp.bam": len(wisp),
        "emberlance.bam": len(spell),
        "cue-arcane.wav": os.path.getsize(os.path.join(OUT, "cue-arcane.wav")),
        "RVICON01.bam": len(icon),
        "cinder-gate.bam": len(gate),
        "MOS9000.PVRZ": len(gate_page),
        "sample-voice.wavc": len(voice),
        "rven01.spl": len(spell_file),
    }
    for name, size in sizes.items():
        print(f"public/demo/{name:<22} {size:>7} bytes")


if __name__ == "__main__":
    main()
