/**
 * A narrow wrapper over the supported sqlite-wasm OO1 API. Everything above this file
 * sees four methods; the wasm init quirks stay here.
 */
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { CatalogError } from './errors';

export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export type SqlStatement = {
  bind(values: SqlValue[]): void;
  step(): void;
  reset(): void;
  finalize(): void;
};

export type SqlDb = {
  exec(sql: string): void;
  select<T extends SqlRow = SqlRow>(sql: string, bind?: SqlValue[]): T[];
  value(sql: string, bind?: SqlValue[]): SqlValue;
  prepare(sql: string): SqlStatement;
  /**
   * The whole database as a SQLite file image, for the app-data cache. The bytes are a
   * snapshot for persisting; they are not the catalog's storage format and never hold
   * image bytes.
   */
  exportBytes(): Uint8Array;
  close(): void;
};

type RawStatement = {
  bind(values: SqlValue[]): unknown;
  step(): unknown;
  reset(): unknown;
  finalize(): void;
};

type RawDb = {
  exec(options: {
    sql: string;
    bind?: SqlValue[];
    rowMode?: string;
    returnValue?: string;
  }): unknown;
  prepare(sql: string): RawStatement;
  /** The wasm pointer sqlite's C API needs for deserialize. */
  pointer: number;
  close(): void;
};

type SqliteModule = {
  oo1: { DB: new (path: string, flags?: string) => RawDb };
  capi: {
    sqlite3_js_db_export(db: RawDb): Uint8Array;
    sqlite3_deserialize(
      db: number,
      schema: string,
      data: number,
      size: number,
      bufferSize: number,
      flags: number,
    ): number;
    SQLITE_DESERIALIZE_FREEONCLOSE: number;
  };
  wasm: { allocFromTypedArray(bytes: Uint8Array): number };
};

let modulePromise: Promise<SqliteModule> | null = null;

async function loadModule(): Promise<SqliteModule> {
  modulePromise ??= (sqlite3InitModule() as unknown) as Promise<SqliteModule>;
  return modulePromise;
}

/**
 * In-memory database. The open flag is `c` only: `t` would install the package's
 * console SQL tracer, and FTS5 is a compile-time feature, not a flag.
 */
export async function openDatabase(): Promise<SqlDb> {
  const sqlite3 = await loadModule();
  let raw: RawDb;
  try {
    raw = new sqlite3.oo1.DB(':memory:', 'c');
  } catch (error) {
    throw new CatalogError('sqlite', 'SQLite could not start in this browser.', String(error));
  }
  return wrap(raw, sqlite3);
}

/**
 * Reopen a database from `exportBytes()`. Used on launch to skip the import; the caller
 * keys the cached bytes on the pack digest and extractor version, so stale bytes are a
 * cache miss, not a corrupt catalog.
 */
export async function openDatabaseFromBytes(bytes: Uint8Array): Promise<SqlDb> {
  if (bytes.byteLength === 0) {
    throw new CatalogError('sqlite', 'The cached catalog is empty.', '0 bytes to restore');
  }
  const sqlite3 = await loadModule();
  let raw: RawDb;
  try {
    raw = new sqlite3.oo1.DB(':memory:', 'c');
  } catch (error) {
    throw new CatalogError('sqlite', 'SQLite could not start in this browser.', String(error));
  }
  // FREEONCLOSE hands the buffer to sqlite: it is freed when the database closes, so the
  // bytes are copied off the JS heap once and not held twice.
  const buffer = sqlite3.wasm.allocFromTypedArray(bytes);
  const rc = sqlite3.capi.sqlite3_deserialize(
    raw.pointer,
    'main',
    buffer,
    bytes.byteLength,
    bytes.byteLength,
    sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE,
  );
  if (rc !== 0) {
    raw.close();
    throw new CatalogError(
      'sqlite',
      'The cached catalog could not be restored.',
      `sqlite3_deserialize returned ${rc}`,
    );
  }
  return wrap(raw, sqlite3);
}

function wrap(raw: RawDb, sqlite3: SqliteModule): SqlDb {
  const select = <T extends SqlRow = SqlRow>(sql: string, bind: SqlValue[] = []): T[] => {
    const rows = raw.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' }) as T[];
    return rows ?? [];
  };

  return {
    exec(sql) {
      raw.exec({ sql });
    },
    select,
    value(sql, bind = []) {
      const rows = select(sql, bind);
      const first = rows[0];
      if (!first) return null;
      const values = Object.values(first);
      return values.length > 0 ? values[0] : null;
    },
    prepare(sql) {
      const statement = raw.prepare(sql);
      return {
        bind(values) {
          statement.bind(values);
        },
        step() {
          statement.step();
        },
        reset() {
          statement.reset();
        },
        finalize() {
          statement.finalize();
        },
      };
    },
    exportBytes() {
      return sqlite3.capi.sqlite3_js_db_export(raw);
    },
    close() {
      raw.close();
    },
  };
}

export function runInTransaction(db: SqlDb, work: () => void): void {
  db.exec('BEGIN');
  try {
    work();
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // The database is discarded on failure; a failed rollback is not the story.
    }
    throw error;
  }
}
