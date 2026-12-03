/**
 * The sample assets committed under `public/demo`, written by
 * `tools/ravenpack/make_demo_assets.py`. They are procedural — shapes and tones this repo
 * generated — never game bytes, so they are safe to commit and give the Forge something to
 * play before a user points it at their own extraction.
 *
 * The manifest itself lives in `@/lib/samples`, because Browse needs the same names; this
 * module only adapts it to the shape the Forge loader already used.
 */
import { SAMPLE_SOUNDS, SAMPLE_SPRITES, samplePath } from '@/lib/samples';
import type { SpriteDoc } from './types';

export type DemoSprite = {
  id: string;
  label: string;
  fileName: string;
  /** Texture pages a BAM v2 is cut from, in the same folder. */
  pages: string[];
  /** Cycle labels are authored for these files; a user's BAM has none. */
  cycleLabels: string[];
  note: string;
};

export type DemoSound = {
  id: string;
  label: string;
  fileName: string;
  note: string;
};

export const DEMO_SPRITES: DemoSprite[] = SAMPLE_SPRITES.map((sprite) => ({
  id: sprite.id,
  label: sprite.label,
  fileName: sprite.file,
  pages: sprite.pages ?? [],
  cycleLabels: sprite.cycleLabels,
  note: sprite.note,
}));

export const DEMO_SOUNDS: DemoSound[] = SAMPLE_SOUNDS.map((sound) => ({
  id: sound.id,
  label: sound.label,
  fileName: sound.file,
  note: sound.note,
}));

export function demoPath(fileName: string): string {
  return samplePath(fileName);
}

/** The demo's own names, so the label list is not invented for a user's file. */
export function demoCycleLabels(fileName: string): string[] | null {
  const match = DEMO_SPRITES.find((entry) => entry.fileName.toLowerCase() === fileName.toLowerCase());
  return match ? match.cycleLabels : null;
}

export function isDemoDoc(doc: SpriteDoc): boolean {
  return doc.origin === 'demo';
}
