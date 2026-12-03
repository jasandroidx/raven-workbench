/**
 * Sprite-sheet layout: where each frame of a sequence goes on one PNG.
 *
 * Pure geometry, no canvas: the studio draws with these rectangles and writes the same
 * numbers into the exported JSON, so a consumer never has to re-derive the packing. Cells
 * are uniform (the largest frame's size) and every frame is centred in its cell, because a
 * game engine's sheet importer wants one stride, not per-frame offsets.
 */

export type SheetFrameSize = { width: number; height: number };

export type SheetOptions = {
  /** Sheet width ceiling in pixels. Defaults to 2048. */
  maxWidth?: number;
  /** Transparent gutter around and between cells. Defaults to 0 for pixel art. */
  padding?: number;
};

export type SheetCell = {
  /** Index into the `frames` array passed in. */
  index: number;
  /** Top-left of the cell, gutter included. */
  x: number;
  y: number;
  /** Cell size (the largest frame), not the frame's own size. */
  w: number;
  h: number;
  /** Where the frame itself sits inside the cell, centred. */
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
};

export type SheetLayout = {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  padding: number;
  cells: SheetCell[];
};

export function sheetLayout(frames: SheetFrameSize[], options: SheetOptions = {}): SheetLayout {
  if (frames.length === 0) throw new Error('sheetLayout: at least one frame is required');
  const padding = Math.max(0, Math.floor(options.padding ?? 0));
  const maxWidth = Math.max(1, Math.floor(options.maxWidth ?? 2048));

  let cellWidth = 0;
  let cellHeight = 0;
  for (const [index, frame] of frames.entries()) {
    if (!Number.isInteger(frame.width) || !Number.isInteger(frame.height)) {
      throw new Error(`sheetLayout: frame ${index} has a non-integer size`);
    }
    if (frame.width <= 0 || frame.height <= 0) {
      throw new Error(`sheetLayout: frame ${index} is empty (${frame.width}x${frame.height})`);
    }
    cellWidth = Math.max(cellWidth, frame.width);
    cellHeight = Math.max(cellHeight, frame.height);
  }

  // At least one column even when a single frame is wider than the ceiling: shrinking it
  // would silently resample pixel art.
  const stride = cellWidth + padding;
  // Never more columns than frames: a sheet of two 64px frames is 128px wide, not the
  // 2048px ceiling's worth of empty cells.
  const columns = Math.max(1, Math.min(frames.length, Math.floor((maxWidth + padding) / stride)));
  const rows = Math.ceil(frames.length / columns);
  const width = columns * cellWidth + (columns + 1) * padding;
  const height = rows * cellHeight + (rows + 1) * padding;

  const cells: SheetCell[] = frames.map((frame, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = padding + column * (cellWidth + padding);
    const y = padding + row * (cellHeight + padding);
    return {
      index,
      x,
      y,
      w: cellWidth,
      h: cellHeight,
      frameX: x + Math.floor((cellWidth - frame.width) / 2),
      frameY: y + Math.floor((cellHeight - frame.height) / 2),
      frameW: frame.width,
      frameH: frame.height,
    };
  });

  return { width, height, columns, rows, cellWidth, cellHeight, padding, cells };
}
