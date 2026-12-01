/**
 * Which of an item BAM's frames is the inventory icon?
 *
 * The manifest does not say, so the choice is made from the one piece of evidence it does
 * carry: the frame's declared size. The game's inventory slot is 32×32, and across the
 * 1,112 item icons in this extraction the frame that fits it is frame 1 whenever there are
 * two frames — frame 1 fits in 860 of the 984 two-frame sets, frame 0 in 195, and frame 0
 * is the larger render in 961. Every single-frame icon fits too (116 of 128 at exactly 32
 * on the long edge). So: prefer a frame that fits the slot, then the smallest, then the
 * later frame. The plate prints the frame it used, so a surprise is visible, not silent.
 */

const INVENTORY_SLOT = 32;

type IconFrame = {
  frameIndex: number;
  width: number | null;
  height: number | null;
};

export function pickInventoryFrame<T extends IconFrame>(frames: T[]): T | null {
  if (frames.length === 0) return null;

  const measured = frames.filter((frame) => frame.width !== null && frame.height !== null);
  // With no measured sizes there is nothing to compare, so the manifest order decides.
  if (measured.length === 0) return frames[0];

  const fits = measured.filter(fitsSlot);
  const pool = fits.length > 0 ? fits : measured;

  return [...pool].sort(
    (left, right) => area(left) - area(right) || right.frameIndex - left.frameIndex,
  )[0];
}

function area(frame: IconFrame): number {
  return (frame.width ?? 0) * (frame.height ?? 0);
}

function fitsSlot(frame: IconFrame): boolean {
  return (
    frame.width !== null &&
    frame.height !== null &&
    frame.width <= INVENTORY_SLOT &&
    frame.height <= INVENTORY_SLOT
  );
}
