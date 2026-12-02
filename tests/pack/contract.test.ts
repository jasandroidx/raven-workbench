/**
 * The mini-pack must satisfy the *real* record contracts, so every expectation here is
 * derived from `CONTRACTS` in `src/catalog/worker/parse.ts` rather than restated. If the
 * pipeline's emitter drifts from the contract, these tests fail; if the contract grows a
 * required column, the generator fails to satisfy it and the same tests say which column.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CONTRACTS, identifyRole, parsePack, type IconRecord, type Role } from '../../src/catalog/worker/parse';
import { PACK_HEADERS, miniPackFiles, textOf } from '../../scripts/mini-pack.mjs';

const headerFor = (role: Role): string[] => PACK_HEADERS[role];

const packCsvs = () =>
  miniPackFiles()
    .filter((file) => file.path.endsWith('.csv'))
    .map((file) => ({ name: file.path, text: textOf(file) }));

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const entry = (path: string) => {
  const file = miniPackFiles().find((candidate) => candidate.path === path);
  if (!file) throw new Error(`mini-pack is missing ${path}`);
  return file;
};

describe('mini-pack vs the record contracts', () => {
  it('emits every required column, and only the contract header size', () => {
    for (const contract of CONTRACTS) {
      const header = headerFor(contract.role);
      expect(new Set(header).size, `${contract.role} repeats a column`).toBe(header.length);
      expect(header.length, `${contract.role} header size`).toBe(contract.headerSize);
      for (const column of contract.required) {
        expect(header, `${contract.role} is missing "${column}"`).toContain(column);
      }
    }
  });

  it('is recognised by header, for every role, with no filename involved', () => {
    for (const contract of CONTRACTS) {
      expect(identifyRole(headerFor(contract.role))).toBe(contract.role);
    }
  });

  it('stops recognising a role when any single required column is dropped', () => {
    for (const contract of CONTRACTS) {
      for (const dropped of contract.required) {
        const header = headerFor(contract.role).filter((column) => column !== dropped);
        let identified: Role | null = null;
        try {
          identified = identifyRole(header);
        } catch {
          // `ambiguous-file` is a refusal too: the header no longer names one role.
          identified = null;
        }
        expect(identified, `${contract.role} still matched without "${dropped}"`).not.toBe(
          contract.role,
        );
      }
    }
  });

  it('imports through parsePack with nothing rejected', () => {
    const pack = parsePack(packCsvs());
    expect(pack.rejected).toEqual([]);
    for (const file of pack.files) expect(file.rejected, file.role).toEqual([]);

    const counts = Object.fromEntries(pack.files.map((file) => [file.role, file.rows.length]));
    expect(counts).toEqual({ creature: 1, item: 1, spell: 2, animation: 1, icon: 2 });
  });

  it('joins icons on their source record, not on the BAM resref', () => {
    const icons = parsePack(packCsvs()).files.find((file) => file.role === 'icon');
    if (!icons) throw new Error('no icon file');
    const rows = icons.rows as IconRecord[];

    expect(rows.map((row) => row.sourceResref)).toEqual(['RAVENTST', 'RAVENBOL']);
    expect(rows.map((row) => row.pngPath)).toEqual([
      'icons/items/raventest.png',
      'icons/spells/ravenbolt.png',
    ]);
    // The BAM name is not the record: joining on it would miss both rows above.
    expect(rows.map((row) => row.resref)).not.toContain('RAVENTST');
  });

  it('describes every frame inside its atlas page', () => {
    const art = JSON.parse(textOf(entry('art/animations.json')));
    const sidecar = JSON.parse(textOf(entry('atlases/page-0001.json')));

    expect(sidecar.page).toBe('atlases/page-0001.png');
    for (const set of art.sets) {
      for (const frame of set.frames) {
        expect(frame.atlas).toBe(sidecar.page);
        expect(frame.rect.x + frame.rect.w).toBeLessThanOrEqual(sidecar.size.width);
        expect(frame.rect.y + frame.rect.h).toBeLessThanOrEqual(sidecar.size.height);
      }
    }
  });

  it('reports its gaps in the art manifest instead of staying silent', () => {
    const art = JSON.parse(textOf(entry('art/animations.json')));
    const spellRows = parsePack(packCsvs())
      .files.find((file) => file.role === 'spell')
      ?.rows.map((row) => row.resref);

    expect(art.missing).toHaveLength(1);
    expect(art.missing[0]).toMatchObject({ kind: 'spell', resref: 'RAVENMIS' });
    expect(art.missing[0].reason.length).toBeGreaterThan(0);
    expect(spellRows).toContain('RAVENMIS');
  });

  it('is deterministic and hashes what it emitted', () => {
    const first = miniPackFiles();
    const second = miniPackFiles();

    expect(second.map((file) => file.path)).toEqual(first.map((file) => file.path));
    for (let index = 0; index < first.length; index += 1) {
      expect(
        Buffer.compare(Buffer.from(first[index].bytes), Buffer.from(second[index].bytes)),
        `${first[index].path} is not byte-deterministic`,
      ).toBe(0);
    }

    const manifest = JSON.parse(textOf(entry('manifest.json')));
    for (const listed of manifest.files) {
      const actual = entry(listed.path);
      expect(listed.sha256, `${listed.path} hash`).toBe(sha256(actual.bytes));
      expect(listed.bytes, `${listed.path} size`).toBe(actual.bytes.length);
    }

    // The pack id follows from the listed files, not from `createdAt`.
    const digest = createHash('sha256')
      .update(
        `${
          manifest.files
            .slice()
            .sort((left: { path: string }, right: { path: string }) =>
              left.path < right.path ? -1 : 1,
            )
            .map((file: { path: string; sha256: string }) => `${file.path}:${file.sha256}`)
            .join('\n')
        }\n`,
      )
      .digest('hex');
    expect(manifest.packId).toBe(digest);
  });
});
