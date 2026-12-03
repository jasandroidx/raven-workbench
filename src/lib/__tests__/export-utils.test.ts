import { describe, expect, it } from 'vitest';
import { parseCre } from '@/formats/cre';
import { exportCre, exportAsset } from '@/lib/export-utils';

describe('export-utils', () => {
  describe('exportCre', () => {
    it('exports a parsed CRE file to binary', () => {
      // Create a minimal CRE file
      const creBytes = new Uint8Array(0x56);
      creBytes.fill(0);
      creBytes.set([0x43, 0x52, 0x45, 0x20], 0); // 'CRE '
      creBytes.set([0x56, 0x31, 0x2e, 0x30], 4); // 'V1.0'

      const cre = parseCre(creBytes);
      expect(cre).not.toBeNull();

      if (cre) {
        const exported = exportCre(cre);
        expect(exported).toBeInstanceOf(Uint8Array);
        expect(exported.length).toBeGreaterThanOrEqual(0x56);

        // Verify signature and version are preserved
        expect(exported[0]).toBe(0x43);
        expect(exported[1]).toBe(0x52);
        expect(exported[2]).toBe(0x45);
        expect(exported[3]).toBe(0x20);
        expect(exported[4]).toBe(0x56);
        expect(exported[5]).toBe(0x31);
        expect(exported[6]).toBe(0x2e);
        expect(exported[7]).toBe(0x30);
      }
    });

    it('exports CRE with known spells', () => {
      const creBytes = new Uint8Array(0x56 + 4); // header + 2 spells
      creBytes.fill(0);
      creBytes.set([0x43, 0x52, 0x45, 0x20], 0);
      creBytes.set([0x56, 0x31, 0x2e, 0x30], 4);

      // Set known spells count
      const view = new DataView(creBytes.buffer);
      view.setUint16(0x004c, 2, true);
      view.setUint16(0x0056, 100, true);
      view.setUint16(0x0058, 200, true);

      const cre = parseCre(creBytes);
      expect(cre).not.toBeNull();

      if (cre) {
        expect(cre.knownSpells).toHaveLength(2);
        const exported = exportCre(cre);
        expect(exported).toBeInstanceOf(Uint8Array);
        expect(exported.length).toBe(0x56 + 4);
      }
    });
  });

  describe('exportAsset', () => {
    it('throws for unknown format', async () => {
      await expect(
        exportAsset('animation', null as unknown, { format: 'unknown' as any, filename: 'test' })
      ).rejects.toThrow('Unknown export format');
    });

    it('throws for wrong asset type', async () => {
      await expect(
        exportAsset('creature', new Uint8Array(0), {
          format: 'png',
          filename: 'test.png',
        })
      ).rejects.toThrow('PNG export requires an animation canvas');
    });

    it('exports CRE file successfully', async () => {
      const creBytes = new Uint8Array(0x56);
      creBytes.fill(0);
      creBytes.set([0x43, 0x52, 0x45, 0x20], 0);
      creBytes.set([0x56, 0x31, 0x2e, 0x30], 4);

      const result = await exportAsset('creature', creBytes, {
        format: 'cre',
        filename: 'test-cre',
      });

      expect(result.blobs).toHaveLength(1);
      expect(result.filenames).toEqual(['test-cre.cre']);
      expect(result.blobs[0].type).toBe('application/octet-stream');
    });
  });
});
