/**
 * The card's animation shapes, as pure data.
 *
 * A creature set on the card is one `<family><sequence><variant><facing>` stem with a slot
 * list of frames; nine stems share a sequence, one per facing. A BAM is the same idea inside
 * one file: its cycles are grouped nine at a time (sequence-major), each cycle a facing.
 * Nothing here names an action — the pack carries no action names — so labels stay numeric.
 */

/** The four trailing digits of a card frame stem, e.g. `MDR2` + `1100`. */
const STEM_SHAPE = /^(.+?)(\d{2})(\d)(\d)$/;

export type SetSummary = { stem: string; frames: number };

export type CreatureFacing = {
  /** 0–8, the last digit of the stem. */
  direction: number;
  /** `MDR21100`: the stem the frames are served under. */
  stem: string;
  /** The third digit, when one sequence has more than one variant on the card. */
  variant: number;
  /** Allocated frame slots; placeholders included. */
  slots: number;
};

export type CreatureGroup = {
  /** `MDR2:11`. */
  key: string;
  family: string;
  sequence: string;
  /** Sorted by direction; only stems that carry pixels. */
  facings: CreatureFacing[];
};

/**
 * One sequence per `(family, sequence)` pair, with its real facings. A set whose slot list
 * is a single 1×1 placeholder is not a facing: the card allocates 108 slots per direction
 * and fills only its own 12–13, so `frames > 1` is the honest "this stem holds pixels" test
 * the server uses too.
 */
export function groupCreatureSets(sets: SetSummary[]): CreatureGroup[] {
  const groups = new Map<string, CreatureGroup>();
  for (const set of sets) {
    if (!(set.frames > 1)) continue;
    const match = STEM_SHAPE.exec(set.stem.toUpperCase());
    if (!match) continue;
    const [, family = '', sequence = '', variantText = '0', directionText = '0'] = match;
    const variant = Number(variantText);
    const direction = Number(directionText);
    if (!Number.isFinite(direction) || direction > 8) continue;
    const key = `${family}:${sequence}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, family, sequence, facings: [] };
      groups.set(key, group);
    }
    group.facings.push({ direction, stem: set.stem.toUpperCase(), variant, slots: set.frames });
  }
  for (const group of groups.values()) {
    // A sequence can ship more than one variant for the same facing (the card does for 41–59,
    // though those are empty here). Keep the lower variant, then the fuller one.
    const byDirection = new Map<number, CreatureFacing>();
    for (const facing of group.facings.sort(
      (left, right) => left.direction - right.direction || left.variant - right.variant,
    )) {
      const current = byDirection.get(facing.direction);
      if (!current || facing.slots > current.slots) byDirection.set(facing.direction, facing);
    }
    group.facings = [...byDirection.values()].sort((left, right) => left.direction - right.direction);
  }
  return [...groups.values()]
    .filter((group) => group.facings.length > 0)
    .sort(
      (left, right) =>
        left.family.localeCompare(right.family) || Number(left.sequence) - Number(right.sequence),
    );
}

export type BamFacing = { direction: number; frameIndices: number[] };

export type BamSequence = {
  index: number;
  label: string;
  facings: BamFacing[];
};

/**
 * BAM cycles are stored sequence-major, nine facings per sequence. A file with a cycle count
 * that is not a multiple of nine (the generated five-cycle demo, a single-strip sprite) is
 * not forced into that shape: each cycle becomes its own one-facing sequence, unlabelled.
 */
export function bamSequences(cycles: { frames: number[] }[]): BamSequence[] {
  const usable = cycles.filter((cycle) => cycle.frames.length > 0);
  if (usable.length === 0) return [];
  if (usable.length >= 9 && usable.length % 9 === 0) {
    const out: BamSequence[] = [];
    for (let start = 0; start < usable.length; start += 9) {
      out.push({
        index: out.length,
        label: `Sequence ${out.length + 1}`,
        facings: usable
          .slice(start, start + 9)
          .map((cycle, direction) => ({ direction, frameIndices: [...cycle.frames] })),
      });
    }
    return out;
  }
  return usable.map((cycle, index) => ({
    index,
    label: `Cycle ${index + 1}`,
    facings: [{ direction: 0, frameIndices: [...cycle.frames] }],
  }));
}

/** The chosen facing, or the first one the file actually has. */
export function facingAt<T extends { direction: number }>(facings: T[], direction: number): T | null {
  return facings.find((facing) => facing.direction === direction) ?? facings[0] ?? null;
}

/** Next/previous facing that exists, wrapping. Used by the rotate buttons. */
export function stepFacing<T extends { direction: number }>(facings: T[], current: number, delta: number): number {
  if (facings.length === 0) return current;
  const ordered = [...facings].sort((left, right) => left.direction - right.direction);
  const position = ordered.findIndex((facing) => facing.direction === current);
  const next = (position < 0 ? 0 : position + delta + ordered.length) % ordered.length;
  return ordered[next]?.direction ?? current;
}

/** `Facing 3 / 9` — the card's own orientation number, not a compass bearing. */
export function facingLabel(direction: number, available: number[]): string {
  return `Facing ${direction + 1} / 9${available.includes(direction) ? '' : ' (absent)'}`;
}

export type NamedRef = { name: string };

/** A `.spl` resref matches the card's file by its 8-character stem, case-insensitively. */
export function findCardSpl<T extends NamedRef>(resref: string, spls: T[]): T | null {
  const wanted = `${resref.trim().toLowerCase()}.spl`;
  return spls.find((entry) => entry.name.toLowerCase() === wanted) ?? null;
}

/** The card's cast strips end in `CA`. One predicate, so the filter and the picker cannot drift. */
export function isCastBam(name: string): boolean {
  return /ca\.bam$/i.test(name);
}

/** A cast animation, when the card ships one: the `CA` strip is the cast sequence. */
export function preferredCastBam<T extends NamedRef>(bams: T[]): T | null {
  return bams.find((entry) => isCastBam(entry.name)) ?? null;
}

/**
 * A cast utterance. The card's `*.spl` files name a completion sound (`CAS_M02`), but those
 * WAVs are not in `sounds/`; the `cN` clips that are shipped are animation cast sounds. They
 * are offered as a preview attachment, never claimed to be the spell's own sound.
 */
export function preferredCastSound<T extends NamedRef>(wavs: T[]): T | null {
  const clips = wavs.filter((entry) => /c\d+\.(wav|wavc)$/i.test(entry.name));
  return clips.find((entry) => /c1\./i.test(entry.name)) ?? clips[0] ?? null;
}
