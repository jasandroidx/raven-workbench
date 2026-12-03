/** Canvas rendering for the Forge. Browser-only; nothing here runs in the test suite. */
import { sheetLayoutFor } from './spriteDoc';
import type { DocFrame, SpriteDoc } from './types';

export function frameCanvas(frame: DocFrame): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('this browser has no 2D canvas context');
  const data = new ImageData(frame.width, frame.height);
  data.data.set(frame.rgba);
  context.putImageData(data, 0, 0);
  return canvas;
}

/** The whole sequence packed on one transparent sheet, plus the layout that placed it. */
export function sheetCanvas(doc: SpriteDoc, sequenceIndex: number): { canvas: HTMLCanvasElement; width: number; height: number } {
  const { layout, frames } = sheetLayoutFor(doc, sequenceIndex);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('this browser has no 2D canvas context');
  context.imageSmoothingEnabled = false;
  layout.cells.forEach((cell, index) => {
    const frame = frames[index];
    if (!frame) return;
    const source = frameCanvas(frame);
    context.drawImage(source, cell.frameX, cell.frameY);
  });
  return { canvas, width: layout.width, height: layout.height };
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('the browser could not encode this canvas as PNG'));
    }, 'image/png');
  });
}
