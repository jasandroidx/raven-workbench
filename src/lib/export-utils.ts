/**
 * Export utilities for game assets.
 *
 * Provides functions to export assets in various formats:
 * - PNG images (single frames, frame sequences)
 * - CRE creature files
 */

import { parseCre, type CreFile } from '@/formats/cre';
import { parseBif } from '@/formats/bif';

/**
 * Sanitize filename to prevent path traversal
 */
function sanitizeFilename(name: string): string {
  // Remove any path components and keep only safe characters
  const basename = name.replace(/^.*[/\\]/, '');
  // Allow alphanumeric, hyphens, underscores, and dots (but not as first char)
  return basename.replace(/[^a-zA-Z0-9_.-]/g, '_').replace(/^[.-]/, '').slice(0, 100);
}

/**
 * Export a canvas to PNG blob
 */
export async function exportPng(canvas: HTMLCanvasElement | null): Promise<Blob | null> {
  if (!canvas) return null;

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

/**
 * Download a blob as a file
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export a parsed CRE file to binary
 */
export function exportCre(cre: CreFile): Uint8Array {
  const { header, knownSpells, memorizedSpells, effects, items, itemSlots } = cre;

  // Calculate sizes
  const knownSpellsSize = knownSpells.length * 2;
  const memorizedSpellsSize = memorizedSpells.length * 6;
  const effectsSize = effects.length * 12;
  const itemsSize = items.length * 13;
  const itemSlotsSize = itemSlots.length * 14;

  const dataSize = 0x56 + knownSpellsSize + memorizedSpellsSize + effectsSize + itemsSize + itemSlotsSize;
  const bytes = new Uint8Array(dataSize);
  bytes.fill(0);

  // Write signature and version
  bytes.set([0x43, 0x52, 0x45, 0x20], 0); // 'CRE '
  bytes.set([0x56, 0x31, 0x2e, 0x30], 4); // 'V1.0'

  // Write header fields
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  view.setUint32(0x08, header.longName, true);
  view.setUint32(0x0c, header.shortName, true);
  view.setUint32(0x10, header.flags, true);
  view.setUint32(0x14, header.xp, true);
  view.setUint32(0x18, header.powerLevel, true);
  view.setUint32(0x1c, header.gold, true);
  view.setUint32(0x20, header.statusFlags, true);
  view.setUint16(0x24, header.currentHp, true);
  view.setUint16(0x26, header.maxHp, true);
  view.setUint32(0x28, header.animationId, true);

  bytes[0x2c] = header.metalColor;
  bytes[0x2d] = header.minorColor;
  bytes[0x2e] = header.majorColor;
  bytes[0x2f] = header.skinColor;
  bytes[0x30] = header.leatherColor;
  bytes[0x31] = header.armorColor;

  view.setUint16(0x32, header.thac0, true);
  view.setUint16(0x34, header.armorClass, true);
  view.setUint16(0x36, header.hitDice, true);
  view.setUint16(0x38, header.hitDiceMod, true);
  view.setUint16(0x3a, header.attacks, true);
  view.setUint16(0x3c, header.damageDice, true);
  view.setUint16(0x3e, header.damageMod, true);

  bytes[0x40] = header.saveDeath;
  bytes[0x41] = header.saveWand;
  bytes[0x42] = header.savePolymorph;
  bytes[0x43] = header.savePetrification;
  bytes[0x44] = header.saveBreath;
  bytes[0x45] = header.saveSpell;

  bytes[0x46] = header.strength;
  bytes[0x47] = header.dexterity;
  bytes[0x48] = header.constitution;
  bytes[0x49] = header.intelligence;
  bytes[0x4a] = header.wisdom;
  bytes[0x4b] = header.charisma;

  // Write count fields
  view.setUint16(0x004c, knownSpells.length, true);
  view.setUint16(0x004e, memorizedSpells.length, true);
  view.setUint16(0x0050, effects.length, true);
  view.setUint16(0x0052, items.length, true);
  view.setUint16(0x0054, itemSlots.length, true);

  // Write section data
  let offset = 0x0056;

  for (const spell of knownSpells) {
    view.setUint16(offset, spell, true);
    offset += 2;
  }

  for (const spell of memorizedSpells) {
    const resrefBytes = new TextEncoder().encode(spell.spellResref.padEnd(4, '\0').substring(0, 4));
    bytes.set(resrefBytes, offset);
    bytes[offset + 4] = spell.level;
    bytes[offset + 5] = spell.sphere ?? 0;
    offset += 6;
  }

  for (const effect of effects) {
    view.setUint16(offset, effect.type, true);
    view.setUint16(offset + 2, effect.parameters[0] ?? 0, true);
    view.setUint16(offset + 4, effect.parameters[1] ?? 0, true);
    view.setUint16(offset + 6, effect.parameters[2] ?? 0, true);
    view.setUint16(offset + 8, effect.parameters[3] ?? 0, true);
    view.setUint16(offset + 10, effect.parameters[4] ?? 0, true);
    offset += 12;
  }

  for (const item of items) {
    const resrefBytes = new TextEncoder().encode(item.resref.padEnd(8, '\0').substring(0, 8));
    bytes.set(resrefBytes, offset);
    bytes[offset + 8] = item.identified ? 1 : 0;
    bytes[offset + 9] = item.quantity;
    if (item.name) {
      const nameBytes = new TextEncoder().encode(item.name);
      bytes[offset + 10] = nameBytes.length;
      bytes.set(nameBytes, offset + 11);
    }
    offset += 13;
  }

  for (const slot of itemSlots) {
    view.setUint16(offset, slot.slotType, true);
    bytes[offset + 2] = slot.item ? 1 : 0;
    if (slot.item) {
      const resrefBytes = new TextEncoder().encode(slot.item.resref.padEnd(8, '\0').substring(0, 8));
      bytes.set(resrefBytes, offset + 3);
      bytes[offset + 11] = slot.item.identified ? 1 : 0;
      bytes[offset + 12] = slot.item.quantity;
    }
    offset += 14;
  }

  return bytes;
}

/**
 * Export options for asset export
 */
export interface ExportOptions {
  /** Output format */
  format: 'png' | 'png-sequence' | 'cre' | 'bif';
  /** Filename (without extension for formats that add it) */
  filename: string;
  /** Additional format-specific options */
  options?: {
    /** For PNG sequence: start frame index */
    startIndex?: number;
    /** For PNG sequence: number of digits for frame numbering */
    digits?: number;
    /** For BIF: resource type filter */
    resourceType?: number;
  };
}

/**
 * Export an asset based on type and options
 */
export async function exportAsset(
  assetType: 'animation' | 'spell' | 'creature' | 'item' | 'sound',
  data: unknown,
  options: ExportOptions
): Promise<{ blobs: Blob[]; filenames: string[] }> {
  const { format, filename, options: formatOptions = {} } = options;
  const blobs: Blob[] = [];
  const filenames: string[] = [];

  switch (format) {
    case 'png': {
      if (assetType !== 'animation' || !(data instanceof HTMLCanvasElement)) {
        throw new Error('PNG export requires an animation canvas');
      }
      const blob = await exportPng(data as HTMLCanvasElement);
      if (blob) {
        const name = sanitizeFilename(filename.endsWith('.png') ? filename : `${filename}.png`);
        const renamedBlob = new Blob([blob], { type: 'image/png' });
        Object.defineProperty(renamedBlob, 'name', { value: name });
        blobs.push(renamedBlob);
        filenames.push(name);
      }
      break;
    }

    case 'png-sequence': {
      if (assetType !== 'animation' || !Array.isArray(data)) {
        throw new Error('PNG sequence export requires an array of canvases');
      }
      const canvases = data as HTMLCanvasElement[];
      const { startIndex = 0, digits = 3 } = formatOptions;

      for (let i = 0; i < canvases.length; i++) {
        const canvas = canvases[i];
        if (!canvas) continue;

        const blob = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((b) => resolve(b), 'image/png');
        });
        if (blob) {
          const name = sanitizeFilename(`${filename}_${String(i + startIndex).padStart(digits, '0')}.png`);
          const renamedBlob = new Blob([blob], { type: 'image/png' });
          Object.defineProperty(renamedBlob, 'name', { value: name });
          blobs.push(renamedBlob);
          filenames.push(name);
        }
      }
      break;
    }

    case 'cre': {
      if (assetType !== 'creature' || !(data instanceof Uint8Array)) {
        throw new Error('CRE export requires creature binary data');
      }
      const creBytes = data as Uint8Array;
      const cre = parseCre(creBytes);
      if (!cre) throw new Error('Failed to parse CRE file');

      const exported = exportCre(cre);
      const blob = new Blob([exported.buffer as ArrayBuffer], { type: 'application/octet-stream' });
      const name = sanitizeFilename(filename.endsWith('.cre') ? filename : `${filename}.cre`);
      const renamedBlob = new Blob([blob], { type: 'application/octet-stream' });
      Object.defineProperty(renamedBlob, 'name', { value: name });
      blobs.push(renamedBlob);
      filenames.push(name);
      break;
    }

    case 'bif': {
      if (!(data instanceof Uint8Array)) {
        throw new Error('BIF export requires binary data');
      }
      const bifBytes = data as Uint8Array;
      const bif = parseBif(bifBytes);
      if (!bif) throw new Error('Failed to parse BIF file');

      // Extract resources based on filter
      const resourceType = formatOptions.resourceType;
      const resources = resourceType
        ? bif.resources.filter((r) => r.type === resourceType)
        : bif.resources;

      const bifResources = resources.map((r) => ({
        type: r.type,
        name: r.name,
        data: bifBytes.slice(r.dataOffset, r.dataOffset + r.dataSize),
      }));

      const archive = createBifArchive(bifResources);
      const blob = new Blob([archive.buffer as ArrayBuffer], { type: 'application/octet-stream' });
      const name = sanitizeFilename(filename.endsWith('.bif') ? filename : `${filename}.bif`);
      const renamedBlob = new Blob([blob], { type: 'application/octet-stream' });
      Object.defineProperty(renamedBlob, 'name', { value: name });
      blobs.push(renamedBlob);
      filenames.push(name);
      break;
    }

    default:
      throw new Error(`Unknown export format: ${format}`);
  }

  return { blobs, filenames };
}

/**
 * Create a BIF archive from resources
 */
function createBifArchive(resources: { type: number; name: string; data: Uint8Array }[]): Uint8Array {
  const resourceCount = resources.length;

  // Calculate sizes
  const headerSize = 8; // signature (4) + count (4)
  const offsetTableSize = resourceCount * 4;
  const resourceEntriesSize = resources.reduce((sum, r) => {
    return sum + 2 + 1 + r.name.length + 1 + r.data.length;
  }, 0);

  const dataSize = headerSize + offsetTableSize + resourceEntriesSize;
  const bytes = new Uint8Array(dataSize);
  bytes.fill(0);

  // Write signature
  bytes.set([0x42, 0x49, 0x46, 0x43], 0); // 'BIFC'

  // Write resource count
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(4, resourceCount, true);

  // Calculate offsets and write resource entries
  let currentOffset = headerSize + offsetTableSize;
  const offsets: number[] = [];

  for (const resource of resources) {
    offsets.push(currentOffset);

    view.setUint16(currentOffset, resource.type, true);
    bytes[currentOffset + 2] = resource.name.length;
    const nameBytes = new TextEncoder().encode(resource.name);
    bytes.set(nameBytes, currentOffset + 3);
    bytes[currentOffset + 3 + nameBytes.length] = 0;
    const dataOffset = currentOffset + 3 + nameBytes.length + 1;
    bytes.set(resource.data, dataOffset);

    currentOffset += 2 + 1 + nameBytes.length + 1 + resource.data.length;
  }

  // Write offset table
  for (let i = 0; i < resourceCount; i++) {
    view.setUint32(headerSize + i * 4, offsets[i], true);
  }

  return bytes;
}
