import { describe, expect, it } from 'vitest';
import {
  parseBif,
  extractResource,
  extractResourceByType,
  listResourcesByType,
  getResourceTypeName,
  BIF_RESOURCE_TYPE,
} from '@/formats/bif';

/**
 * Create a minimal valid BIF file for testing
 */
function createTestBifFile(options: {
  resourceCount?: number;
  resources?: { type: number; name: string; data: Uint8Array }[];
} = {}): Uint8Array {
  const { resourceCount = 0, resources = [] } = options;

  // Calculate sizes
  const headerSize = 8; // signature (4) + count (4)
  const offsetTableSize = resourceCount * 4;
  const resourceEntriesSize = resources.reduce((sum, r) => {
    return sum + 2 + 1 + r.name.length + 1 + r.data.length; // type (2) + nameLen (1) + name + null + data
  }, 0);

  const dataSize = headerSize + offsetTableSize + resourceEntriesSize;
  const bytes = new Uint8Array(dataSize);
  bytes.fill(0);

  // Set signature
  bytes.set([0x42, 0x49, 0x46, 0x43], 0); // 'BIFC'

  // Set resource count
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(4, resourceCount, true);

  // Write offset table and resource entries
  let currentOffset = headerSize + offsetTableSize;

  // Write resource entries first to calculate offsets
  const resourceOffsets: number[] = [];
  for (let i = 0; i < resources.length; i++) {
    resourceOffsets.push(currentOffset);
    const resource = resources[i];

    // Resource type (2 bytes)
    view.setUint16(currentOffset, resource.type, true);

    // Name length (1 byte)
    bytes[currentOffset + 2] = resource.name.length;

    // Name (variable)
    const nameBytes = new TextEncoder().encode(resource.name);
    bytes.set(nameBytes, currentOffset + 3);

    // Null terminator
    bytes[currentOffset + 3 + nameBytes.length] = 0;

    // Data
    bytes.set(resource.data, currentOffset + 3 + nameBytes.length + 1);

    currentOffset += 2 + 1 + nameBytes.length + 1 + resource.data.length;
  }

  // Write offset table entries
  for (let i = 0; i < resources.length; i++) {
    const offset = headerSize + i * 4;
    view.setUint32(offset, resourceOffsets[i], true);
  }

  return bytes;
}

describe('BIF Parser', () => {
  describe('parseBif', () => {
    it('returns null for empty array', () => {
      expect(parseBif(new Uint8Array(0))).toBeNull();
    });

    it('returns null for invalid signature', () => {
      const invalidBytes = Uint8Array.from([
        0x00, 0x00, 0x00, 0x00, // Invalid signature
        0x00, 0x00, 0x00, 0x00, // Resource count = 0
      ]);
      expect(parseBif(invalidBytes)).toBeNull();
    });

    it('returns null for too short data', () => {
      const shortBytes = Uint8Array.from([0x42, 0x49, 0x46, 0x43]); // 'BIFC' but no count
      expect(parseBif(shortBytes)).toBeNull();
    });

    it('parses empty BIF correctly', () => {
      const bifBytes = createTestBifFile({ resourceCount: 0 });
      const bif = parseBif(bifBytes);

      expect(bif).not.toBeNull();
      if (bif) {
        expect(bif.signature).toBe('BIFC');
        expect(bif.resourceCount).toBe(0);
        expect(bif.resources).toHaveLength(0);
      }
    });

    it('parses single resource BIF correctly', () => {
      const resourceData = Uint8Array.from([0x01, 0x02, 0x03, 0x04]);
      const bifBytes = createTestBifFile({
        resourceCount: 1,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'TEST', data: resourceData },
        ],
      });

      const bif = parseBif(bifBytes);

      expect(bif).not.toBeNull();
      if (bif) {
        expect(bif.signature).toBe('BIFC');
        expect(bif.resourceCount).toBe(1);
        expect(bif.resources).toHaveLength(1);

        const resource = bif.resources[0];
        expect(resource.type).toBe(BIF_RESOURCE_TYPE.BAM);
        expect(resource.name).toBe('TEST');
        expect(resource.size).toBe(resourceData.length + 2 + 1 + 4 + 1); // type + nameLen + name + null + data
      }
    });

    it('parses multiple resources correctly', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 3,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM01', data: Uint8Array.from([0x01, 0x02]) },
          { type: BIF_RESOURCE_TYPE.SPL, name: 'SPELL01', data: Uint8Array.from([0x03, 0x04, 0x05]) },
          { type: BIF_RESOURCE_TYPE.CRE, name: 'CRE01', data: Uint8Array.from([0x06]) },
        ],
      });

      const bif = parseBif(bifBytes);

      expect(bif).not.toBeNull();
      if (bif) {
        expect(bif.resourceCount).toBe(3);
        expect(bif.resources).toHaveLength(3);

        expect(bif.resources[0].type).toBe(BIF_RESOURCE_TYPE.BAM);
        expect(bif.resources[0].name).toBe('ANIM01');

        expect(bif.resources[1].type).toBe(BIF_RESOURCE_TYPE.SPL);
        expect(bif.resources[1].name).toBe('SPELL01');

        expect(bif.resources[2].type).toBe(BIF_RESOURCE_TYPE.CRE);
        expect(bif.resources[2].name).toBe('CRE01');
      }
    });

    it('parses resources with empty names', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 1,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: '', data: Uint8Array.from([0x01]) },
        ],
      });

      const bif = parseBif(bifBytes);

      expect(bif).not.toBeNull();
      if (bif) {
        expect(bif.resources[0].name).toBe('resource_0');
      }
    });
  });

  describe('extractResource', () => {
    it('returns null for null BIF', () => {
      expect(extractResource(null, 0)).toBeNull();
    });

    it('returns null for invalid index', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 1,
        resources: [{ type: BIF_RESOURCE_TYPE.BAM, name: 'TEST', data: Uint8Array.from([0x01]) }],
      });
      const bif = parseBif(bifBytes);

      expect(extractResource(bif!, -1)).toBeNull();
      expect(extractResource(bif!, 1)).toBeNull();
    });

    it('extracts resource data correctly', () => {
      const originalData = Uint8Array.from([0xAA, 0xBB, 0xCC, 0xDD]);
      const bifBytes = createTestBifFile({
        resourceCount: 1,
        resources: [{ type: BIF_RESOURCE_TYPE.BAM, name: 'TEST', data: originalData }],
      });
      const bif = parseBif(bifBytes);

      const extracted = extractResource(bif!, 0);

      expect(extracted).not.toBeNull();
      if (extracted) {
        expect(extracted.length).toBe(originalData.length);
        expect(extracted).toEqual(originalData);
      }
    });
  });

  describe('extractResourceByType', () => {
    it('returns null for null BIF', () => {
      expect(extractResourceByType(null, BIF_RESOURCE_TYPE.BAM)).toBeNull();
    });

    it('returns null when type not found', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 1,
        resources: [{ type: BIF_RESOURCE_TYPE.BAM, name: 'TEST', data: Uint8Array.from([0x01]) }],
      });
      const bif = parseBif(bifBytes);

      expect(extractResourceByType(bif!, BIF_RESOURCE_TYPE.SPL)).toBeNull();
    });

    it('extracts first resource of type correctly', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 3,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM01', data: Uint8Array.from([0x01]) },
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM02', data: Uint8Array.from([0x02]) },
          { type: BIF_RESOURCE_TYPE.SPL, name: 'SPELL01', data: Uint8Array.from([0x03]) },
        ],
      });
      const bif = parseBif(bifBytes);

      const extracted = extractResourceByType(bif!, BIF_RESOURCE_TYPE.BAM, 0);

      expect(extracted).not.toBeNull();
      if (extracted) {
        expect(extracted[0]).toBe(0x01);
      }
    });

    it('extracts second resource of type correctly', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 3,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM01', data: Uint8Array.from([0x01]) },
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM02', data: Uint8Array.from([0x02]) },
          { type: BIF_RESOURCE_TYPE.SPL, name: 'SPELL01', data: Uint8Array.from([0x03]) },
        ],
      });
      const bif = parseBif(bifBytes);

      const extracted = extractResourceByType(bif!, BIF_RESOURCE_TYPE.BAM, 1);

      expect(extracted).not.toBeNull();
      if (extracted) {
        expect(extracted[0]).toBe(0x02);
      }
    });
  });

  describe('listResourcesByType', () => {
    it('returns empty array for null BIF', () => {
      expect(listResourcesByType(null, BIF_RESOURCE_TYPE.BAM)).toEqual([]);
    });

    it('filters resources by type correctly', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 4,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM01', data: Uint8Array.from([0x01]) },
          { type: BIF_RESOURCE_TYPE.SPL, name: 'SPELL01', data: Uint8Array.from([0x02]) },
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM02', data: Uint8Array.from([0x03]) },
          { type: BIF_RESOURCE_TYPE.CRE, name: 'CRE01', data: Uint8Array.from([0x04]) },
        ],
      });
      const bif = parseBif(bifBytes);

      const bams = listResourcesByType(bif!, BIF_RESOURCE_TYPE.BAM);

      expect(bams).toHaveLength(2);
      expect(bams[0].name).toBe('ANIM01');
      expect(bams[1].name).toBe('ANIM02');
    });

    it('returns empty array when no resources match type', () => {
      const bifBytes = createTestBifFile({
        resourceCount: 2,
        resources: [
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM01', data: Uint8Array.from([0x01]) },
          { type: BIF_RESOURCE_TYPE.BAM, name: 'ANIM02', data: Uint8Array.from([0x02]) },
        ],
      });
      const bif = parseBif(bifBytes);

      const spls = listResourcesByType(bif!, BIF_RESOURCE_TYPE.SPL);

      expect(spls).toHaveLength(0);
    });
  });

  describe('getResourceTypeName', () => {
    it('returns name for known types', () => {
      expect(getResourceTypeName(BIF_RESOURCE_TYPE.BAM)).toBe('BAM');
      expect(getResourceTypeName(BIF_RESOURCE_TYPE.SPL)).toBe('SPL');
      expect(getResourceTypeName(BIF_RESOURCE_TYPE.CRE)).toBe('CRE');
    });

    it('returns Unknown for unrecognized types', () => {
      expect(getResourceTypeName(0x9999)).toBe('Unknown');
    });
  });

  describe('BIF resource type constants', () => {
    it('has correct values for common types', () => {
      expect(BIF_RESOURCE_TYPE.BAM).toBe(0x03e8);
      expect(BIF_RESOURCE_TYPE.SPL).toBe(0x03ee);
      expect(BIF_RESOURCE_TYPE.CRE).toBe(0x03e9);
      expect(BIF_RESOURCE_TYPE.ITM).toBe(0x03ea);
      expect(BIF_RESOURCE_TYPE.WAV).toBe(0x03ed);
      expect(BIF_RESOURCE_TYPE.DA2).toBe(0x03f0);
    });
  });
});
