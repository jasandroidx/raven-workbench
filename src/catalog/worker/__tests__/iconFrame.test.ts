import { describe, expect, it } from 'vitest';
import { pickInventoryFrame } from '../iconFrame';

const frame = (frameIndex: number, width: number | null, height: number | null) => ({
  frameIndex,
  width,
  height,
});

describe('inventory frame choice', () => {
  it('prefers the frame that fits the 32×32 slot over the larger ground render', () => {
    expect(pickInventoryFrame([frame(0, 52, 49), frame(1, 32, 30)])?.frameIndex).toBe(1);
  });

  it('picks the smaller frame when both fit', () => {
    expect(pickInventoryFrame([frame(0, 28, 31), frame(1, 27, 32)])?.frameIndex).toBe(1);
  });

  it('breaks an area tie toward the later frame', () => {
    expect(pickInventoryFrame([frame(0, 32, 32), frame(1, 32, 32)])?.frameIndex).toBe(1);
  });

  it('uses a single frame when there is only one', () => {
    expect(pickInventoryFrame([frame(0, 32, 24)])?.frameIndex).toBe(0);
  });

  it('still picks the smallest frame when none fit the slot', () => {
    expect(pickInventoryFrame([frame(0, 61, 60), frame(1, 40, 40)])?.frameIndex).toBe(1);
  });

  it('falls back to manifest order when no size was readable', () => {
    expect(pickInventoryFrame([frame(0, null, null), frame(1, null, null)])?.frameIndex).toBe(0);
  });

  it('returns null when the manifest has no row', () => {
    expect(pickInventoryFrame([])).toBeNull();
  });
});
