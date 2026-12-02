import { describe, expect, it } from 'vitest';
import { readPickManifest } from '../catalogBoot';

function file(path: string, body: string): File {
  const created = new File([body], path.split('/').pop() ?? path, { type: 'application/json' });
  Object.defineProperty(created, 'webkitRelativePath', { value: path });
  return created;
}

function manifest(packId: string, extractorVersion = '1.0.0'): string {
  return JSON.stringify({ packId, extractorVersion });
}

describe('readPickManifest', () => {
  it('takes the manifest beside the chosen candidate, not the shallowest in the pick', async () => {
    const files = [
      file('alpha/manifest.json', manifest('alpha')),
      file('alpha/creatures.csv', 'file,name\n'),
      file('beta/manifest.json', manifest('beta')),
      file('beta/creatures.csv', 'file,name\n'),
    ];

    expect(await readPickManifest(files, ['beta/creatures.csv'])).toEqual({
      packId: 'beta',
      extractorVersion: '1.0.0',
    });
    expect(await readPickManifest(files, ['alpha/creatures.csv'])).toEqual({
      packId: 'alpha',
      extractorVersion: '1.0.0',
    });
  });

  it('refuses a pick whose role files name more than one root', async () => {
    const files = [
      file('alpha/manifest.json', manifest('alpha')),
      file('beta/manifest.json', manifest('beta')),
    ];
    expect(
      await readPickManifest(files, ['alpha/creatures.csv', 'beta/creatures.csv']),
    ).toBeNull();
  });

  it('falls back to the shallowest manifest for a CSV-only pick', async () => {
    const files = [
      file('baldur/art/manifest.json', manifest('nested-art')),
      file('baldur/manifest.json', manifest('pack')),
    ];
    expect(await readPickManifest(files)).toEqual({
      packId: 'pack',
      extractorVersion: '1.0.0',
    });
  });

  it('ignores a manifest with no packId and a corrupt one', async () => {
    expect(await readPickManifest([file('pack/manifest.json', '{}')])).toBeNull();
    expect(await readPickManifest([file('pack/manifest.json', '{not json')])).toBeNull();
  });
});
