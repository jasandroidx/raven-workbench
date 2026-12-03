"""Raven Workbench pack pipeline: BAM v1/BAMC decoding, PNG frames, and the creature→BAM chain."""

from .anim import ResolvedAnimation, resolve_animation, resolve_cre_file
from .bam import (
    Bam,
    BamError,
    BamHeader,
    Cycle,
    Frame,
    PaletteEntry,
    decode_bam,
)
from .cre import CreError, format_slot, read_animation_slot, read_cre_slot
from .crosswalk import (
    BUNDLED_CROSSWALK,
    Crosswalk,
    CrosswalkError,
    SlotEntry,
    load_crosswalk,
    parse_crosswalk_csv,
)
from .ids import IdsError, IdsTable, load_animate_ids, parse_animate_ids
from .keyindex import KeyFileError, KeyIndex, read_key
from .png import PngError, encode_png

__version__ = "0.2.0"

__all__ = [
    "BUNDLED_CROSSWALK",
    "Bam",
    "BamError",
    "BamHeader",
    "CreError",
    "Crosswalk",
    "CrosswalkError",
    "Cycle",
    "Frame",
    "IdsError",
    "IdsTable",
    "KeyFileError",
    "KeyIndex",
    "PaletteEntry",
    "PngError",
    "ResolvedAnimation",
    "SlotEntry",
    "decode_bam",
    "encode_png",
    "format_slot",
    "load_animate_ids",
    "load_crosswalk",
    "parse_animate_ids",
    "parse_crosswalk_csv",
    "read_animation_slot",
    "read_cre_slot",
    "read_key",
    "resolve_animation",
    "resolve_cre_file",
]
