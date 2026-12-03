/**
 * Clean-room Infinity Engine BIF archive parser.
 *
 * Written from the IESDP BIF file format specification:
 * https://iesdp-rst.readthedocs.io/en/latest/ie_formats/bif.html
 *
 * Parses BIFC archive structure: header, offset table, and resource entries.
 * Provides functions to extract and list resources by type.
 */

/** BIF file signature */
const BIF_SIGNATURE = 'BIFC';

/** Common resource type constants from IESDP */
export const BIF_RESOURCE_TYPE = {
  BAM: 0x03e8,
  SPL: 0x03ee,
  CRE: 0x03e9,
  ITM: 0x03ea,
  ANC: 0x03ec,
  WAV: 0x03ed,
  DA2: 0x03f0, // 2DA file
  HID: 0x03e7,
  EGG: 0x03f2,
} as const;

// Header offsets (from IESDP)
const OFFSET_SIGNATURE = 0x0000;
const OFFSET_RESOURCE_COUNT = 0x0004;
const OFFSET_OFFSET_TABLE = 0x0008;

// Resource entry structure
const RESOURCE_TYPE_SIZE = 2;
const RESOURCE_NAME_LENGTH_SIZE = 1;

export class BifError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BifError';
  }
}

/**
 * A BIF archive file
 */
export interface BifFile {
  signature: string;
  resourceCount: number;
  resources: ResourceInfo[];
  data: Uint8Array;
}

/**
 * Information about a resource in a BIF archive
 */
export interface ResourceInfo {
  type: number;
  offset: number; // Offset to resource entry (type field)
  dataOffset: number; // Offset to resource data (after type, name length, name, null terminator)
  size: number; // Total size of resource entry
  dataSize: number; // Size of resource data only
  name: string;
}

/**
 * Helper function to read a null-terminated string from binary data
 */
function readString(data: Uint8Array, offset: number, maxLength: number = 256): string {
  let text = '';
  for (let i = 0; i < maxLength && offset + i < data.length; i++) {
    const code = data[offset + i];
    if (code === 0) break;
    text += String.fromCharCode(code);
  }
  return text;
}

function validateOffset(data: Uint8Array, offset: number, size: number, fieldName: string): void {
  if (offset < 0 || size < 0 || offset + size > data.length) {
    throw new BifError(
      `${fieldName} lies outside the file: needs ${size} bytes at offset 0x${offset.toString(16).toUpperCase()}, file is ${data.length} bytes`
    );
  }
}

/**
 * Parse a BIF archive from binary data
 *
 * @param bytes - The binary data of the BIF file
 * @returns A BifFile object if valid, null otherwise
 */
export function parseBif(bytes: Uint8Array): BifFile | null {
  try {
    // Validate minimum size (signature + count)
    if (bytes.length < 8) {
      return null;
    }

    // Validate signature
    const signature = bytes.slice(OFFSET_SIGNATURE, OFFSET_SIGNATURE + 4).reduce(
      (acc, byte) => acc + String.fromCharCode(byte),
      ''
    );
    if (signature !== BIF_SIGNATURE) {
      return null;
    }

    // Read resource count
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const resourceCount = view.getUint32(OFFSET_RESOURCE_COUNT, true);

    // Validate offset table exists
    const offsetTableSize = resourceCount * 4;
    validateOffset(bytes, OFFSET_OFFSET_TABLE, offsetTableSize, 'offset table');

    // Read offset table
    const offsetTable: number[] = [];
    for (let i = 0; i < resourceCount; i++) {
      const offset = OFFSET_OFFSET_TABLE + i * 4;
      offsetTable.push(view.getUint32(offset, true));
    }

    // Parse each resource
    const resources: ResourceInfo[] = [];
    for (let i = 0; i < resourceCount; i++) {
      const dataOffset = offsetTable[i];

      // Validate resource data offset
      if (dataOffset < OFFSET_OFFSET_TABLE + offsetTableSize || dataOffset >= bytes.length) {
        throw new BifError(
          `Resource ${i} has invalid offset 0x${dataOffset.toString(16).toUpperCase()}`
        );
      }

      // Read resource type (2 bytes)
      const resourceType = view.getUint16(dataOffset, true);

      // Read resource name
      const nameLength = bytes[dataOffset + RESOURCE_TYPE_SIZE] ?? 0;
      const nameOffset = dataOffset + RESOURCE_TYPE_SIZE + RESOURCE_NAME_LENGTH_SIZE;
      const name = nameLength > 0
        ? readString(bytes, nameOffset, nameLength)
        : `resource_${i}`;

      // Calculate resource size (from offset table or next resource)
      let resourceSize: number;
      if (i < resourceCount - 1) {
        const nextOffset = offsetTable[i + 1];
        resourceSize = nextOffset - dataOffset;
      } else {
        // Last resource: from its offset to end of file
        resourceSize = bytes.length - dataOffset;
      }

      // Calculate data offset (after type, name length, name, null terminator)
      const dataOffsetActual = dataOffset + RESOURCE_TYPE_SIZE + RESOURCE_NAME_LENGTH_SIZE + nameLength + 1; // +1 for null terminator

      // Calculate data size
      const dataSize = resourceSize - (dataOffsetActual - dataOffset);

      // Validate resource data fits within file
      validateOffset(bytes, dataOffsetActual, dataSize, `resource ${i} data`);

      resources.push({
        type: resourceType,
        offset: dataOffset,
        dataOffset: dataOffsetActual,
        size: resourceSize,
        dataSize,
        name,
      });
    }

    return {
      signature,
      resourceCount,
      resources,
      data: bytes,
    };
  } catch (error) {
    if (error instanceof BifError) {
      throw error;
    }
    return null;
  }
}

/**
 * Extract a specific resource from a BIF file
 *
 * @param bif - The parsed BIF file
 * @param resourceIndex - Index of the resource to extract (0-based)
 * @returns The resource data as Uint8Array, or null if not found
 */
export function extractResource(bif: BifFile | null, resourceIndex: number): Uint8Array | null {
  if (!bif || resourceIndex < 0 || resourceIndex >= bif.resourceCount) {
    return null;
  }

  const resource = bif.resources[resourceIndex];
  return bif.data.slice(resource.dataOffset, resource.dataOffset + resource.dataSize);
}

/**
 * Extract a resource by type and index
 *
 * @param bif - The parsed BIF file
 * @param resourceType - The resource type to match (e.g., BIF_RESOURCE_TYPE.BAM)
 * @param typeIndex - Index among resources of that type (0-based)
 * @returns The resource data as Uint8Array, or null if not found
 */
export function extractResourceByType(
  bif: BifFile | null,
  resourceType: number,
  typeIndex: number = 0
): Uint8Array | null {
  if (!bif) {
    return null;
  }

  const matchingResources = bif.resources.filter(r => r.type === resourceType);
  if (typeIndex < 0 || typeIndex >= matchingResources.length) {
    return null;
  }

  const resource = matchingResources[typeIndex];
  return bif.data.slice(resource.dataOffset, resource.dataOffset + resource.dataSize);
}

/**
 * List resources of a specific type
 *
 * @param bif - The parsed BIF file
 * @param resourceType - The resource type to filter by
 * @returns Array of ResourceInfo objects matching the type
 */
export function listResourcesByType(bif: BifFile | null, resourceType: number): ResourceInfo[] {
  if (!bif) {
    return [];
  }

  return bif.resources.filter(r => r.type === resourceType);
}

/**
 * Get the name of a resource type
 *
 * @param type - The resource type number
 * @returns Human-readable type name, or 'Unknown' if not recognized
 */
export function getResourceTypeName(type: number): string {
  for (const [name, value] of Object.entries(BIF_RESOURCE_TYPE)) {
    if (value === type) {
      return name;
    }
  }
  return 'Unknown';
}
