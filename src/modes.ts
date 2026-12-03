/**
 * The screens this build actually has. Modes that were once placeholders — Connect,
 * Compare, Author, Play, Collaborate — are gone rather than shown as dead ends; the Forge
 * covers the authoring and playback the mission needed.
 */
export const MODES = ['Browse', 'Bench', 'Forge'] as const;

export type Mode = (typeof MODES)[number];

export const MODE_NOTE: Record<Mode, string> = {
  Browse: '',
  Bench: '',
  Forge: '',
};
