/**
 * The generated sample library committed under `public/demo/`.
 *
 * Every byte here is procedural art and audio written by
 * `tools/ravenpack/make_demo_assets.py` — no game data — so a visitor without a game
 * install still has an animation, a v2/PVRZ animation, an item icon, a spell file and a
 * voice to open. A real card or a picked folder takes precedence over these; this is the
 * floor, not a replacement.
 *
 * The manifest is the single source of truth for names and attachments; a test checks that
 * each listed file exists and starts with the magic its decoder expects.
 */

export type SampleSprite = {
  id: string;
  label: string;
  file: string;
  note: string;
  /** Texture pages a BAM v2 is cut from, in the same folder. */
  pages?: string[];
  /** Cycle labels are authored for the sample; a user's BAM has none. */
  cycleLabels: string[];
};

export type SampleSound = {
  id: string;
  label: string;
  file: string;
  note: string;
};

export type SampleSpell = {
  id: string;
  label: string;
  file: string;
  note: string;
  /** The cast animation and voice the sample spell is previewed with. */
  animationFile: string;
  animationSequence: number;
  soundFile: string;
  iconFile: string;
};

export const SAMPLE_SPRITES: SampleSprite[] = [
  {
    id: 'ember-wisp',
    label: 'Ember Wisp',
    file: 'ember-wisp.bam',
    cycleLabels: ['Idle', 'Walk', 'Attack', 'Cast', 'Hit'],
    note: 'Generated creature · BAM v1 · 29 frames · 5 sequences',
  },
  {
    id: 'emberlance',
    label: 'Emberlance',
    file: 'emberlance.bam',
    cycleLabels: ['Charge', 'Bolt', 'Impact'],
    note: 'Generated spell effect · BAM v1 · 15 frames · 3 sequences',
  },
  {
    id: 'cinder-gate',
    label: 'Cinder Gate',
    file: 'cinder-gate.bam',
    pages: ['MOS9000.PVRZ'],
    cycleLabels: ['Open', 'Surge', 'Burst'],
    note: 'Generated portal · BAM v2 + PVRZ · 3 frames · DXT1 page',
  },
  {
    id: 'RVICON01',
    label: 'RVICON01',
    file: 'RVICON01.bam',
    cycleLabels: ['Icon'],
    note: 'Generated item/weapon icon · BAM v1 · 32×32',
  },
];

export const SAMPLE_SOUNDS: SampleSound[] = [
  {
    id: 'sample-voice',
    label: 'Sample Voice',
    file: 'sample-voice.wavc',
    note: 'Generated cast utterance · WAVC · 2.0 s',
  },
  {
    id: 'cue-arcane',
    label: 'Arcane Cue',
    file: 'cue-arcane.wav',
    note: 'Generated cue · RIFF · 1.4 s',
  },
];

export const SAMPLE_SPELL: SampleSpell = {
  id: 'rven01',
  label: 'Emberlance',
  file: 'rven01.spl',
  note: 'Generated spell · SPL v1 · level 3 Evocation',
  animationFile: 'emberlance.bam',
  animationSequence: 1,
  soundFile: 'sample-voice.wavc',
  iconFile: 'RVICON01.bam',
};

/** `/demo/<file>` behind the app's base URL, which is `/` in the published build. */
export function samplePath(file: string): string {
  return `${import.meta.env.BASE_URL}demo/${file}`;
}

/** The cast attachments the sample spell opens with; null for a user's own `.spl`. */
export function sampleCastFor(fileName: string): {
  animationFile: string;
  animationSequence: number;
  soundFile: string;
} | null {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  if (base.toLowerCase() !== SAMPLE_SPELL.file) return null;
  return {
    animationFile: SAMPLE_SPELL.animationFile,
    animationSequence: SAMPLE_SPELL.animationSequence,
    soundFile: SAMPLE_SPELL.soundFile,
  };
}

/** A voice count for Browse: the generated clips always exist, whatever the card holds. */
export function sampleVoiceCount(): number {
  return SAMPLE_SOUNDS.length;
}
