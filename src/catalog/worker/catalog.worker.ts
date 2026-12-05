/**
 * The only place SQL runs. One database handle, one message switch, no DOM.
 */
import type {
  FacetBucket,
  ImportFile,
  Kind,
  QueryRequest,
  QueryResponse,
  RecordIcon,
  WorkerRequest,
  WorkerResponse,
} from '../protocol';
import { CatalogError, toWorkerError } from './errors';
import { pickInventoryFrame } from './iconFrame';
import { importPack } from './import';
import {
  buildPredicate,
  combine,
  countSql,
  facetSql,
  facetSpecs,
  iconSql,
  kindPartition,
  nameCountSql,
  namedFacetSql,
  recordSql,
  rowsSql,
  type Predicate,
} from './query';
import { restorePack } from './restore';
import { analyzeQuery, longestToken } from './search';
import { openDatabase, type SqlDb } from './sqlite';

let db: SqlDb | null = null;
let imported = false;
let triReady = false;

/**
 * Imports and restores mutate the same database handle, and both await. Run them one at a
 * time, and let a newer mutation supersede an older one: the older result is closed and
 * never swapped or posted, so a slow completion cannot overwrite the pack the user just
 * chose. Queries keep reading the loaded database while a mutation is in flight.
 */
let mutationSeq = 0;
let mutationChain: Promise<void> = Promise.resolve();

function enqueueMutation(work: (token: number) => Promise<void>): Promise<void> {
  const token = ++mutationSeq;
  const run = mutationChain.then(async () => {
    if (token !== mutationSeq) return;
    await work(token);
  });
  mutationChain = run.catch(() => undefined);
  return run;
}

const post = (message: WorkerResponse, transfer: Transferable[] = []): void => {
  (globalThis as unknown as {
    postMessage: (m: WorkerResponse, t?: Transferable[]) => void;
  }).postMessage(message, transfer);
};

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

scope.onmessage = (event) => {
  void handle(event.data);
};

async function handle(request: WorkerRequest): Promise<void> {
  try {
    switch (request.type) {
      case 'import':
        await enqueueMutation((token) =>
          handleImport(
            request.files,
            request.extractorVersion ?? null,
            request.manifestId ?? null,
            token,
          ),
        );
        break;
      case 'export':
        handleExport();
        break;
      case 'restore':
        await enqueueMutation((token) =>
          handleRestore(request.bytes, request.expectManifestId ?? null, token),
        );
        break;
      case 'query':
        handleQuery(request.request);
        break;
      case 'record':
        handleRecord(request.kind, request.resref);
        break;
      default:
        throw new CatalogError('bad-request', 'Unknown request.');
    }
  } catch (error) {
    const workerError = toWorkerError(error);
    if (request.type === 'import') {
      post({ type: 'failed', error: workerError });
    } else if (request.type === 'query') {
      post({ type: 'error', queryId: request.request.queryId, error: workerError });
    } else if (request.type === 'export' || request.type === 'restore') {
      post({ type: 'error', op: request.type, error: workerError });
    } else {
      post({ type: 'error', error: workerError });
    }
  }
}

async function handleImport(
  files: ImportFile[],
  extractorVersion: string | null,
  manifestId: string | null,
  token: number,
): Promise<void> {
  // Build the new catalog beside the loaded one. Closing the old database first meant a
  // failed re-pick destroyed a working catalog; the swap is now the last step and needs no
  // rollback, and queries keep answering from the old catalog while this one imports.
  const database = await openDatabase();
  try {
    const summary = await importPack(
      database,
      files,
      (phase, done, total) => {
        post({ type: 'progress', phase, done, total });
      },
      extractorVersion,
      manifestId,
    );
    if (token !== mutationSeq) {
      database.close();
      return;
    }
    const previous = db;
    db = database;
    imported = true;
    triReady = true;
    previous?.close();
    post({ type: 'imported', summary });
  } catch (error) {
    database.close();
    // A superseded import's failure is not the user's story; the newer one owns the UI.
    if (token === mutationSeq) throw error;
  }
}

/**
 * Snapshot the loaded catalog for the shell's cache. The bytes are transferred, not copied
 * into the worker's reply heap, because the app writes the same buffer it gets here.
 */
function handleExport(): void {
  const database = requireDb();
  const bytes = database.exportBytes();
  const buffer =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : (bytes.slice().buffer as ArrayBuffer);
  post({ type: 'exported', bytes: buffer }, [buffer]);
}

/** Swap in a cached database. The swap is last, like import: a bad cache never closes a
 * catalog that is already answering queries. */
async function handleRestore(
  bytes: ArrayBuffer,
  expectManifestId: string | null,
  token: number,
): Promise<void> {
  try {
    const restored = await restorePack(new Uint8Array(bytes), expectManifestId);
    if (token !== mutationSeq) {
      restored.db.close();
      return;
    }
    const previous = db;
    db = restored.db;
    imported = true;
    triReady = true;
    previous?.close();
    post({ type: 'restored', summary: restored.summary });
  } catch (error) {
    if (token === mutationSeq) throw error;
  }
}

function requireDb(): SqlDb {
  if (!db || !imported) {
    throw new CatalogError('not-imported', 'No pack is loaded yet.');
  }
  return db;
}

function handleQuery(request: QueryRequest): void {
  const database = requireDb();
  // The ledger virtualizes the whole filtered set, so the ceiling is the dataset size,
  // not a page size. 5,000 covers every kind in this extraction.
  const limit = Math.max(1, Math.min(5000, Math.floor(request.limit || 100)));
  const offset = Math.max(0, Math.floor(request.offset || 0));
  const analyzed = analyzeQuery(request.text);
  const start = performance.now();

  let mode: 'fts' | 'trigram' = 'fts';
  let triToken: string | null = null;

  // Every count, page and facet carries the lane split, so the item and weapon lanes can
  // never share a row.
  const partition = kindPartition(request.kind);
  const whereFor = (omit?: Parameters<typeof buildPredicate>[2]): Predicate => {
    if (mode === 'trigram' && triToken) {
      const base = buildPredicate('', request.filters, omit);
      const where = base.binds.length
        ? `r.id IN (SELECT rowid FROM resource_tri WHERE resource_tri MATCH ?) AND ${base.where}`
        : 'r.id IN (SELECT rowid FROM resource_tri WHERE resource_tri MATCH ?)';
      return combine({ where, binds: [triToken, ...base.binds] }, partition);
    }
    return combine(buildPredicate(request.text, request.filters, omit), partition);
  };

  let predicate = whereFor();
  let total = count(database, request.kind, predicate);

  if (total === 0 && analyzed.ftsMatch) {
    const token = longestToken(analyzed.tokens);
    if (token && token.length >= 3) {
      ensureTrigram(database);
      triToken = token;
      mode = 'trigram';
      const triPredicate = whereFor();
      const triTotal = count(database, request.kind, triPredicate);
      if (triTotal > 0) {
        predicate = triPredicate;
        total = triTotal;
      } else {
        mode = 'fts';
        triToken = null;
        predicate = whereFor();
      }
    }
  }

  const rows = database.select(
    rowsSql(request.kind, predicate.where, request.sort),
    [...predicate.binds, limit, offset],
  );

  const facets: Record<string, FacetBucket[]> = {};
  if (request.kind !== 'animation') {
    for (const spec of facetSpecs(request.kind)) {
      const facetPredicate = whereFor(spec.key);
      facets[spec.key] = database.select(
        facetSql(request.kind, spec, facetPredicate.where),
        facetPredicate.binds,
      ) as FacetBucket[];
    }
    const namedPredicate = whereFor('named');
    facets.named = database.select(
      namedFacetSql(request.kind, namedPredicate.where),
      namedPredicate.binds,
    ) as FacetBucket[];
  }

  const response: QueryResponse = {
    queryId: request.queryId,
    kind: request.kind,
    rows: rows as QueryResponse['rows'],
    total,
    facets,
    ms: Math.round((performance.now() - start) * 100) / 100,
  };
  post({ type: 'rows', response });
}

function count(database: SqlDb, kind: Kind, predicate: Predicate): number {
  return Number(database.value(countSql(kind, predicate.where), predicate.binds) ?? 0);
}

function ensureTrigram(database: SqlDb): void {
  if (triReady) return;
  const started = performance.now();
  database.exec(`INSERT INTO resource_tri(resource_tri) VALUES('rebuild')`);
  triReady = true;
  console.info(
    `[catalog] trigram index built in ${Math.round(performance.now() - started)} ms`,
  );
}

function handleRecord(kind: Kind, resref: string): void {
  const database = requireDb();
  // A weapon is stored as kind 'item'; the lane only decides which rows the record can come
  // from, so the resource lookup still names the stored kind.
  const storedKind = kind === 'weapon' ? 'item' : kind;
  const partition = kindPartition(kind);
  const resource = database.select(recordSql(kind, partition.where), [
    storedKind,
    resref,
    ...partition.binds,
  ])[0];
  if (!resource) {
    throw new CatalogError('bad-request', `No ${kind} named ${resref} in this pack.`);
  }
  const nameCount = Number(
    database.value(nameCountSql(), [storedKind, storedKind, resref]) ?? 1,
  );
  // The manifest draws items and spells; creatures have no plate image in this extraction.
  const icon =
    storedKind === 'item'
      ? pickInventoryFrame(readIcons(database, resref, 'item-inventory'))
      : kind === 'spell'
        ? (readIcons(database, resref, 'spell')[0] ?? null)
        : null;
  post({
    type: 'record',
    record: { resource, nameCount: Math.max(1, nameCount), icon },
  });
}

/** SQL columns are snake_case; the plate and the inspector take the camelCase shape. */
function readIcons(database: SqlDb, resref: string, iconKind: string): RecordIcon[] {
  return database.select(iconSql(), [iconKind, resref]).map((row) => ({
    pngPath: String(row.png_path ?? ''),
    bamResref: String(row.bam_resref ?? ''),
    frameIndex: Number(row.frame_index ?? 0),
    frames: Number(row.frames ?? 0),
    width: row.width == null ? null : Number(row.width),
    height: row.height == null ? null : Number(row.height),
  }));
}
