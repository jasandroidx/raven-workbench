/**
 * Synthetic PVRZ pages and BAM v2 files for the decoder tests.
 *
 * No v2 BAM or PVRZ exists on this machine's card (every real BAM there is `V1`), so the
 * fixtures are written from the documented layout: a PVR v3 header around DXT blocks, and a
 * BAM v2 whose frame entries name runs of data blocks. Checking the decoder against bytes a
 * test builds from the spec is weaker than checking it against a shipped file, and the test
 * names say so; it is not a substitute for a real EE asset.
 */

/** Pack an 8-bit colour into the 5:6:5 word a DXT block stores. */
export function colour565(red: number, green: number, blue: number): number {
  return ((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3);
}

/** One BC1 block: two 5:6:5 endpoints and sixteen 2-bit palette indices, LSB first. */
export function packBlock(c0: number, c1: number, indices: number[]): Uint8Array {
  const block = new Uint8Array(8);
  const view = new DataView(block.buffer);
  view.setUint16(0, c0, true);
  view.setUint16(2, c1, true);
  let bits = 0;
  for (let pixel = 0; pixel < 16; pixel += 1) bits |= ((indices[pixel] ?? 0) & 0x03) << (pixel * 2);
  view.setUint32(4, bits >>> 0, true);
  return block;
}

/** One BC3 block: an alpha endpoint pair with 3-bit indices, then a BC1 colour block. */
export function packBc3Block(
  a0: number,
  a1: number,
  alphaIndices: number[],
  c0: number,
  c1: number,
  indices: number[],
): Uint8Array {
  const block = new Uint8Array(16);
  block[0] = a0;
  block[1] = a1;
  let alpha = 0n;
  for (let pixel = 0; pixel < 16; pixel += 1) {
    alpha |= BigInt((alphaIndices[pixel] ?? 0) & 0x07) << BigInt(pixel * 3);
  }
  for (let byte = 0; byte < 6; byte += 1) {
    block[2 + byte] = Number((alpha >> BigInt(byte * 8)) & 0xffn);
  }
  block.set(packBlock(c0, c1, indices), 8);
  return block;
}

/** A page of solid-colour 4x4 blocks, all the same colour. */
export function solidBlocks(width: number, height: number, red: number, green: number, blue: number): Uint8Array {
  const c0 = colour565(red, green, blue);
  const c1 = c0 > 0 ? c0 - 1 : 0;
  const block = packBlock(c0, c1, Array.from({ length: 16 }, () => 0));
  const count = Math.ceil(width / 4) * Math.ceil(height / 4);
  const out = new Uint8Array(count * block.length);
  for (let index = 0; index < count; index += 1) out.set(block, index * block.length);
  return out;
}

/** A PVR v3 header followed by already-encoded blocks. */
export function pvrPage(options: {
  width: number;
  height: number;
  pixelFormat?: number;
  blocks: Uint8Array;
  flags?: number;
  version?: number;
}): Uint8Array {
  const header = 0x34;
  const out = new Uint8Array(header + options.blocks.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, options.version ?? 0x0352_5650, true);
  view.setUint32(4, options.flags ?? 0, true);
  view.setUint32(8, options.pixelFormat ?? 7, true);
  view.setUint32(12, 0, true);
  view.setUint32(0x18, options.height, true);
  view.setUint32(0x1c, options.width, true);
  view.setUint32(0x20, 1, true);
  view.setUint32(0x24, 1, true);
  view.setUint32(0x28, 1, true);
  view.setUint32(0x2c, 1, true);
  view.setUint32(0x30, 0, true);
  out.set(options.blocks, header);
  return out;
}

/** zlib-compress a PVR into the bytes a `.pvrz` file holds. */
export async function zlib(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(
    await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer(),
  );
}

export type V2FrameSpec = {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  startBlock: number;
  blockCount: number;
};

export type V2BlockSpec = {
  page: number;
  srcX: number;
  srcY: number;
  width: number;
  height: number;
  dstX: number;
  dstY: number;
};

/** A BAM v2 header, frame entries, cycle entries and data blocks, laid out by the spec. */
export function bamV2(frames: V2FrameSpec[], cycles: number[][], blocks: V2BlockSpec[]): Uint8Array {
  const header = 0x20;
  const frameOffset = header;
  const cycleOffset = frameOffset + frames.length * 12;
  const blockOffset = cycleOffset + cycles.length * 4;
  const out = new Uint8Array(blockOffset + blocks.length * 28);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode('BAM '), 0);
  out.set(new TextEncoder().encode('V2  '), 4);
  view.setUint32(8, frames.length, true);
  view.setUint32(12, cycles.length, true);
  view.setUint32(16, blocks.length, true);
  view.setUint32(20, frameOffset, true);
  view.setUint32(24, cycleOffset, true);
  view.setUint32(28, blockOffset, true);

  frames.forEach((frame, index) => {
    const at = frameOffset + index * 12;
    view.setUint16(at, frame.width, true);
    view.setUint16(at + 2, frame.height, true);
    view.setInt16(at + 4, frame.centerX, true);
    view.setInt16(at + 6, frame.centerY, true);
    view.setUint16(at + 8, frame.startBlock, true);
    view.setUint16(at + 10, frame.blockCount, true);
  });

  let lookup = 0;
  cycles.forEach((cycle, index) => {
    const at = cycleOffset + index * 4;
    view.setUint16(at, cycle.length, true);
    view.setUint16(at + 2, cycle[0] ?? 0, true);
    lookup += cycle.length;
  });
  if (lookup !== cycles.reduce((sum, cycle) => sum + cycle.length, 0)) {
    throw new Error('cycle lookup accounting is inconsistent');
  }

  blocks.forEach((block, index) => {
    const at = blockOffset + index * 28;
    view.setUint32(at, block.page, true);
    view.setUint32(at + 4, block.srcX, true);
    view.setUint32(at + 8, block.srcY, true);
    view.setUint32(at + 12, block.width, true);
    view.setUint32(at + 16, block.height, true);
    view.setUint32(at + 20, block.dstX, true);
    view.setUint32(at + 24, block.dstY, true);
  });

  return out;
}
