/**
 * zlib inflation through the platform's own `DecompressionStream`.
 *
 * Two formats in this repo wrap their payload in zlib — `BAMC` and `PVRZ` — so the call
 * lives here rather than in either decoder. A runtime without the stream says so plainly
 * instead of pretending the payload is corrupt.
 */
export async function inflateZlib(payload: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('this environment has no DecompressionStream, so a zlib stream cannot be inflated');
  }
  const stream = new Blob([payload as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
