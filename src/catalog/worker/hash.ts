/** SHA-256 of each input file, and a pack digest over the sorted name/hash pairs. */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(digest);
}

export async function packDigest(files: { name: string; sha256: string }[]): Promise<string> {
  const material = files
    .map((file) => `${file.name}\0${file.sha256}`)
    .sort()
    .join('\n');
  const bytes = new TextEncoder().encode(material);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(digest);
}

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}
