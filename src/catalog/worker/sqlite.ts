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
  close(): void;
};

type SqliteModule = {
  oo1: { DB: new (path: string, flags?: string) => RawDb };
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
  return wrap(raw);
}

function wrap(raw: RawDb): SqlDb {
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
