import { describe, expect, it } from 'vitest';
import { sheetLayout } from '@/lib/sheet';

describe('sheetLayout', () => {
  it('lays one frame out as a single packed cell', () => {
    const layout = sheetLayout([{ width: 32, height: 48 }]);
    expect(layout).toMatchObject({ width: 32, height: 48, columns: 1, rows: 1, cellWidth: 32, cellHeight: 48 });
    expect(layout.cells[0]).toMatchObject({ x: 0, y: 0, frameX: 0, frameY: 0 });
  });

  it('wraps rows and centres a short frame inside the tallest cell', () => {
    const layout = sheetLayout(
      [
        { width: 64, height: 96 },
        { width: 64, height: 96 },
        { width: 64, height: 96 },
        { width: 32, height: 32 },
        { width: 64, height: 96 },
      ],
      { maxWidth: 128 },
    );
    expect(layout.columns).toBe(2);
    expect(layout.rows).toBe(3);
    expect(layout.width).toBe(128);
    expect(layout.height).toBe(288);
    const fourth = layout.cells[3]!;
    expect(fourth).toMatchObject({ x: 64, y: 96, frameW: 32, frameH: 32 });
    expect(fourth.frameX).toBe(64 + 16);
    expect(fourth.frameY).toBe(96 + 32);
  });

  it('applies padding as a gutter around and between cells', () => {
    const layout = sheetLayout(
      [
        { width: 10, height: 10 },
        { width: 10, height: 10 },
      ],
      { padding: 2, maxWidth: 26 },
    );
    expect(layout.width).toBe(2 + 10 + 2 + 10 + 2);
    expect(layout.height).toBe(2 + 10 + 2);
    expect(layout.cells[1]).toMatchObject({ x: 14, y: 2 });
  });

  it('never returns zero columns for a frame wider than the ceiling', () => {
    const layout = sheetLayout([{ width: 300, height: 20 }], { maxWidth: 64 });
    expect(layout.columns).toBe(1);
    expect(layout.width).toBe(300);
  });

  it('rejects empty input and empty frames', () => {
    expect(() => sheetLayout([])).toThrow(/at least one frame/);
    expect(() => sheetLayout([{ width: 0, height: 4 }])).toThrow(/empty/);
  });
});
