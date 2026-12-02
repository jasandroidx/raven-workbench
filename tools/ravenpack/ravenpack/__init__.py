"""Raven Workbench pack pipeline: BAM v1/BAMC decoding and deterministic PNG frames."""

from .bam import (
    Bam,
    BamError,
    BamHeader,
    Cycle,
    Frame,
    PaletteEntry,
    decode_bam,
)
from .png import PngError, encode_png

__version__ = "0.1.0"

__all__ = [
    "Bam",
    "BamError",
    "BamHeader",
    "Cycle",
    "Frame",
    "PaletteEntry",
    "PngError",
    "decode_bam",
    "encode_png",
]
