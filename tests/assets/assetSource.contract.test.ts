/**
 * The `AssetSource` contract, run against two fakes: one that behaves like the native
 * folder source (`ravenpack://` URLs) and one like the browser folder source (object URLs).
 *
 * The point is to fail any implementation that guesses. A record with no set must come back
 * empty, a gap must carry the pipeline's reason, and a pack file must keep its
 * pack-relative name so the unchanged CSV import can still tell which role came from where.
 * Both real sources (Tauri and browser) are expected to satisfy this suite unchanged.
 */
import { describe, expect, it } from 'vitest';
import type {
  AnimationSet,
  AssetSource,
  ArtManifest,
  MissingArt,
  PackManifest,
  PackRecordRef,
} from '../../src/platform/types';
import { miniPackFiles, textOf } from '../../scripts/mini-pack.mjs';

const pack = new Map(miniPackFiles().map((file) => [file.path, file.bytes]));

const readJson = <T,>(path: string): T => {
  const bytes = pack.get(path);
  if (!bytes) throw new Error(`mini-pack is missing ${path}`);
  return JSON.parse(textOf({ path, bytes })) as T;
};

/** Same promises, different transport: `url()` is the only thing that differs. */
class FixtureSource implements AssetSource {
  readonly id: string;
  readonly kind: 'local' | 'browser';

  constructor(kind: 'local' | 'browser') {
    this.kind = kind;
    this.id = `fixture:${kind}`;
  }

  async loadPack(): Promise<File[]> {
    return [...pack.keys()]
      .filter((path) => path.endsWith('.csv'))
      .map((path) => new File([Uint8Array.from(pack.get(path)!)], path, { type: 'text/csv' }));
  }

  async stat(ref: string) {
    const bytes = pack.get(ref);
    return { exists: Boolean(bytes), size: bytes?.length ?? 0, mtimeMs: null };
  }

  async readBytes(ref: string): Promise<Uint8Array> {
    const bytes = pack.get(ref);
    if (!bytes) throw new Error(`no such pack file: ${ref}`);
    return new Uint8Array(bytes);
  }

  async url(ref: string): Promise<string> {
    return this.kind === 'local' ? `ravenpack://localhost/${ref}` : `blob:fixture/${ref}`;
  }

  async manifest(): Promise<PackManifest> {
    return readJson<PackManifest>('manifest.json');
  }

  private art(): ArtManifest {
    return readJson<ArtManifest>('art/animations.json');
  }

  async animations(record: PackRecordRef): Promise<AnimationSet[]> {
    return this.art().sets.filter(
      (set) => set.kind === record.kind && set.sourceResref === record.resref.toUpperCase(),
    );
  }

  async allAnimations(): Promise<AnimationSet[]> {
    return this.art().sets;
  }

  async missingArt(): Promise<MissingArt[]> {
    return this.art().missing;
  }
}

describe.each([['local'], ['browser']] as const)('AssetSource contract (%s)', (kind) => {
  const source = new FixtureSource(kind);

  it('loads pack files under their pack-relative names, never basenames', async () => {
    const names = (await source.loadPack()).map((file) => file.name);

    expect(names).toContain('icons/manifest.csv');
    expect(names).not.toContain('manifest.csv');
    expect(names.slice().sort()).toEqual(
      [...pack.keys()].filter((path) => path.endsWith('.csv')).sort(),
    );
  });

  it('gives each ref its own stable url', async () => {
    const first = await source.url('icons/items/raventest.png');
    const second = await source.url('icons/spells/ravenbolt.png');

    expect(first).not.toBe(second);
    expect(await source.url('icons/items/raventest.png')).toBe(first);
    expect(first).toContain('icons/items/raventest.png');
    expect(first.startsWith(kind === 'local' ? 'ravenpack://' : 'blob:')).toBe(true);
  });

  it('answers a record without a set with an empty list, not a guess', async () => {
    expect(await source.animations({ kind: 'spell', resref: 'RAVENMIS' })).toEqual([]);
    expect(await source.animations({ kind: 'creature', resref: 'NOSUCHCRE' })).toEqual([]);

    const known = await source.animations({ kind: 'creature', resref: 'RAVENTST' });
    expect(known).toHaveLength(1);
    expect(known[0].frames).toHaveLength(1);
    expect(known[0].provenance).toBe('bam:RAVENTST.bam');
  });

  it("reports the pipeline's reason for missing art", async () => {
    const missing = await source.missingArt();
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ kind: 'spell', resref: 'RAVENMIS' });
    expect(missing[0].reason).toMatch(/PRO|VVC/);
  });

  it('agrees with itself about stat and readBytes', async () => {
    const stat = await source.stat('atlases/page-0001.png');
    expect(stat.exists).toBe(true);
    expect(stat.size).toBe(pack.get('atlases/page-0001.png')!.length);
    expect((await source.readBytes('atlases/page-0001.png')).length).toBe(stat.size);

    expect(await source.stat('icons/items/nope.png')).toEqual({
      exists: false,
      size: 0,
      mtimeMs: null,
    });
  });

  it('publishes the manifest counts the pack actually supports', async () => {
    const manifest = await source.manifest();
    expect(manifest.counts.creatures).toBe(1);
    expect(manifest.counts.animationSets).toBe((await source.allAnimations()).length);
    expect(manifest.packId).toMatch(/^[0-9a-f]{64}$/);
  });
});
