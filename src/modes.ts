/**
 * The screens this build actually has. Placeholder modes that never got a real screen
 * (Connect, Compare, Author, Collaborate) are gone rather than shown as dead ends. Play is
 * the card's animation bench and sound viewer; Bench remains the folder player.
 */
export const MODES = ['Browse', 'Play', 'Bench', 'Forge'] as const;

export type Mode = (typeof MODES)[number];

export const MODE_NOTE: Record<Mode, string> = {
  Browse: '',
  Play: 'Play reads the card',
  Bench: '',
  Forge: '',
};
