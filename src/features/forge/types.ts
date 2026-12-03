/** The Forge's documents: an editable animation, a playable clip, and a spell draft. */
import type { SplFields } from '@/formats/spl';
import type { AudioDescription } from '@/formats/wav';

/** One editable frame. `rgba` is the live pixel buffer the editor draws into. */
export type DocFrame = {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** The BAM's logical anchor, or null when the source carries none. Never invented. */
  centerX: number | null;
  centerY: number | null;
  delayMs: number;
};

/** A named run of frame indices. A BAM cycle becomes one; a PNG set has a single run. */
export type DocSequence = { label: string; frames: number[] };

export type SpriteDoc = {
  id: string;
  label: string;
  /** Where it came from: the file's name, or the demo asset's name. */
  fileName: string;
  origin: 'bam' | 'png' | 'demo';
  frames: DocFrame[];
  sequences: DocSequence[];
  /** Swatches for the editor, from the BAM palette or the PNG's own colours. */
  palette: string[];
  warnings: string[];
  transparentIndex: number;
  /** The source BAM palette, kept so an edited BAM exports with its original colours. */
  bamPalette: import('@/formats/bam').BamPaletteEntry[] | null;
  /** Bytes on disk, for the file card. */
  bytes: number;
};

export type SoundDoc = {
  id: string;
  label: string;
  fileName: string;
  origin: 'file' | 'demo';
  bytes: Uint8Array;
  info: AudioDescription;
  /** Decoded playback data; null when the codec is unsupported. */
  buffer: AudioBuffer | null;
  durationMs: number | null;
  /** Why the clip cannot play, when it cannot. */
  error: string | null;
};

/** A `.spl` file opened as data: its header fields plus the bytes an export patches. */
export type SpellFile = {
  id: string;
  fileName: string;
  /** The file's resref: its name without the extension, uppercased. */
  label: string;
  bytes: Uint8Array;
  fields: SplFields;
  warnings: string[];
};

export type SpellDraft = {
  id: string;
  resref: string;
  name: string;
  type: string;
  school: string;
  level: string;
  castTime: string;
  range: string;
  effects: string;
  notes: string;
  /** A sprite set and one of its sequences, attached by hand. */
  animationDocId: string | null;
  animationSequence: number;
  soundDocId: string | null;
  updatedAt: string;
};

export type ForgeTab = 'animate' | 'voice' | 'spell' | 'creature' | 'bif';
