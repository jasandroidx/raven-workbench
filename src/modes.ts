export const MODES = ['Browse', 'Bench', 'Connect', 'Compare', 'Author', 'Play', 'Collaborate'] as const;

export type Mode = (typeof MODES)[number];

export const MODE_NOTE: Record<Mode, string> = {
  Browse: '',
  Bench: '',
  Connect: 'Relationship mapping is a later milestone; nothing here is connected yet.',
  Compare: 'Side-by-side comparison is a later milestone; no comparison has been run.',
  Author: 'Authoring is a later milestone; this build cannot write a creature or an item.',
  Play: 'The combat lab is a later milestone; no simulation runs in this build.',
  Collaborate: 'Collaboration is a later milestone; this build has no accounts and no sharing.',
};
