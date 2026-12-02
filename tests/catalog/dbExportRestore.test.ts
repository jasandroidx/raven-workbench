/**
 * The persistence slice: a catalog built by the worker must survive a process restart.
 *
 * This targets the API the orchestrator is adding to `src/catalog/worker/sqlite.ts`:
 *
 *   db.exportBytes(): Uint8Array
 *   openDatabaseFromBytes(bytes: Uint8Array): Promise<SqlDb>
 *
 * Neither exists in this branch and this lane does not own production files, so the test is
 * red on purpose. It is written against the real module with no stubbed production
 * functions, so the merge either turns it green or says exactly what is missing.
 */
import { describe, expect, it } from 'vitest';
import * as sqliteModule from '../../src/catalog/worker/sqlite';
import { openDatabase, type SqlDb } from '../../src/catalog/worker/sqlite';

type PendingDb = SqlDb & { exportBytes?: () => Uint8Array };
type PendingModule = typeof sqliteModule & {
  openDatabaseFromBytes?: (bytes: Uint8Array) => Promise<SqlDb>;
};

const pending = sqliteModule as PendingModule;

describe('catalog DB export and restore', () => {
  it('round-trips an inserted row through exported bytes', async () => {
    expect(
      typeof pending.openDatabaseFromBytes,
      'pending merge: openDatabaseFromBytes is not exported by src/catalog/worker/sqlite.ts yet',
    ).toBe('function');

    const db = (await openDatabase()) as PendingDb;
    try {
      expect(
        typeof db.exportBytes,
        'pending merge: SqlDb.exportBytes is not on src/catalog/worker/sqlite.ts yet',
      ).toBe('function');

      db.exec('CREATE TABLE catalog (resref TEXT PRIMARY KEY, name TEXT)');
      db.exec("INSERT INTO catalog (resref, name) VALUES ('RAVENTST', 'Fixture Creature')");

      const bytes = db.exportBytes!();
      expect(bytes.length).toBeGreaterThan(0);

      const restored = await pending.openDatabaseFromBytes!(bytes);
      try {
        expect(restored.value("SELECT name FROM catalog WHERE resref = 'RAVENTST'")).toBe(
          'Fixture Creature',
        );
        // The export is the whole database, not just the rows: the schema came back too.
        expect(restored.value("SELECT count(*) FROM sqlite_master WHERE name = 'catalog'")).toBe(1);
      } finally {
        restored.close();
      }
    } finally {
      db.close();
    }
  });
});
