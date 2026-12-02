import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogClient } from '@/catalog/client';
import type { ImportSummary } from '@/catalog/protocol';
import { readPickManifest, restoreDesktopCatalog } from '../catalogBoot';

const shell = vi.hoisted(() => ({
  readCachedCatalog: vi.fn(),
  writeCachedCatalog: vi.fn(),
  packStatus: vi.fn(),
  loadPackFileBytes: vi.fn(),
  readPackManifest: vi.fn(),
}));

vi.mock('@/platform/tauri/runtime', () => ({ isTauriRuntime: () => true }));
vi.mock('@/platform/tauri/catalogCache', () => ({
  readCachedCatalog: shell.readCachedCatalog,
  writeCachedCatalog: shell.writeCachedCatalog,
}));
vi.mock('@/platform/tauri/source', () => ({
  packStatus: shell.packStatus,
  loadPackFileBytes: shell.loadPackFileBytes,
  readPackManifest: shell.readPackManifest,
}));

function file(path: string, body: string): File {
  const created = new File([body], path.split('/').pop() ?? path, { type: 'application/json' });
  Object.defineProperty(created, 'webkitRelativePath', { value: path });
  return created;
}

function manifest(packId: string, extractorVersion = '1.0.0'): string {
  return JSON.stringify({ packId, extractorVersion });
}

const summary = { pack: { manifestId: 'pack' } } as unknown as ImportSummary;

function fakeClient(overrides: Partial<Record<keyof CatalogClient, unknown>> = {}) {
  return {
    restoreDatabase: vi.fn().mockRejectedValue(new Error('stale cache')),
    import: vi.fn().mockResolvedValue(summary),
    exportDatabase: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    ...overrides,
  } as unknown as CatalogClient;
}

function bootOptions(overrides: { isCurrent?: () => boolean } = {}) {
  return {
    onImportStart: vi.fn(),
    onImportEnd: vi.fn(),
    isCurrent: overrides.isCurrent ?? (() => true),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  shell.packStatus.mockResolvedValue({ root: '/pack', validation: { ok: true } });
  shell.readPackManifest.mockResolvedValue({ packId: 'pack', extractorVersion: '1.0.0' });
  shell.readCachedCatalog.mockResolvedValue(null);
  shell.loadPackFileBytes.mockResolvedValue([
    { name: 'creatures.csv', bytes: new ArrayBuffer(2) },
  ]);
  shell.writeCachedCatalog.mockResolvedValue(undefined);
});

describe('restoreDesktopCatalog', () => {
  it('restores a matching image without importing or writing', async () => {
    const image = new ArrayBuffer(8);
    shell.readCachedCatalog.mockResolvedValue(image);
    const client = fakeClient({ restoreDatabase: vi.fn().mockResolvedValue(summary) });
    const options = bootOptions();

    expect(await restoreDesktopCatalog(client, options)).toBe(summary);
    expect(client.restoreDatabase).toHaveBeenCalledWith(image, 'pack');
    expect(client.import).not.toHaveBeenCalled();
    expect(shell.writeCachedCatalog).not.toHaveBeenCalled();
    expect(options.onImportStart).not.toHaveBeenCalled();
  });

  it('falls through to an import when the image is stale, then caches the new one', async () => {
    shell.readCachedCatalog.mockResolvedValue(new ArrayBuffer(8));
    const client = fakeClient();
    const options = bootOptions();

    expect(await restoreDesktopCatalog(client, options)).toBe(summary);
    expect(client.restoreDatabase).toHaveBeenCalled();
    expect(client.import).toHaveBeenCalledWith(
      [{ name: 'creatures.csv', bytes: expect.any(ArrayBuffer) }],
      '1.0.0',
      'pack',
    );
    expect(shell.writeCachedCatalog).toHaveBeenCalledWith('pack', '1.0.0', new Uint8Array([1, 2, 3]));
    expect(options.onImportStart).toHaveBeenCalledTimes(1);
    expect(options.onImportEnd).toHaveBeenCalledTimes(1);
  });

  it('imports without a cache key when the pack has no readable manifest', async () => {
    shell.readPackManifest.mockRejectedValue(new Error('no manifest'));
    const client = fakeClient();

    expect(await restoreDesktopCatalog(client, bootOptions())).toBe(summary);
    expect(shell.readCachedCatalog).not.toHaveBeenCalled();
    expect(client.restoreDatabase).not.toHaveBeenCalled();
    expect(client.import).toHaveBeenCalledWith(expect.any(Array), null, null);
    expect(shell.writeCachedCatalog).not.toHaveBeenCalled();
  });

  it('does not import when a pick supersedes the launch while the files load', async () => {
    // First check passes, the re-check after loading the pack does not.
    const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const client = fakeClient();
    const options = bootOptions({ isCurrent });

    expect(await restoreDesktopCatalog(client, options)).toBeNull();
    expect(client.import).not.toHaveBeenCalled();
    expect(shell.writeCachedCatalog).not.toHaveBeenCalled();
    expect(options.onImportEnd).toHaveBeenCalledTimes(1);
  });
});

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
