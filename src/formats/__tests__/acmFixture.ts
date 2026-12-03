/**
 * A tiny, self-contained Interplay ACM stream plus the PCM its reference decoder produces.
 *
 * 14-byte ACM header: version 1, 32 interleaved values, stereo, 22050 Hz, level 1 (2
 * columns), 8 rows; then two blocks of `pwr=2, val=1` with a linear 3-bit filler in each
 * column. The expected samples below were produced by libacm's own CLI (the ISC reference
 * implementation) and match this app's TypeScript decoder sample for sample, so the suite
 * exercises the codec without needing the game card.
 */
export const SYNTHETIC_ACM_HEX =
  '9728030120000000020022568100120030aa871ec60fa8b104000c4463fd81c7ea08';

export const SYNTHETIC_ACM_PCM = [
  1, 0, 3, -5, 4, 4, -4, 1, -5, 3, -1, 3, 2, 0, -5, -3, -2, -3, -7, -2, 1, -2, -4, 0, 2, 0, -1,
  2, 3, 2, 2, 4,
];

export function syntheticAcm(): Uint8Array {
  return Uint8Array.from(SYNTHETIC_ACM_HEX.match(/../g)!.map((pair) => parseInt(pair, 16)));
}

/** The same stream inside the classic 28-byte WAVC wrapper, whose channel field says mono. */
export function syntheticWavc(): Uint8Array {
  const payload = syntheticAcm();
  const header = [
    0x57, 0x41, 0x56, 0x43, // WAVC
    0x56, 0x31, 0x2e, 0x30, // V1.0
    0, 0, 0, 0, // uncompressed size (not used for decoding)
    0, 0, 0, 0, // compressed size
    28, 0, 0, 0, // header size
    1, 0, // channels: deliberately wrong, the ACM header is authoritative
    16, 0, // bits
    0x22, 0x56, // 22050 Hz
    0, 0,
  ];
  const out = new Uint8Array(header.length + payload.length);
  out.set(header, 0);
  out.set(payload, header.length);
  return out;
}
