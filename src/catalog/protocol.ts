/** The single contract between the main thread and the catalog worker. */

/**
 * A lane in the ledger. `weapon` is a partition of `item`, not a separate record type: every
 * weapon is an ITM row, so the catalog still stores it as kind 'item' and the query layer
 * splits the two lanes by ITEMTYPE code. Doing it here rather than at import means a cached
 * catalog gains the lane without a re-import or a schema bump.
 */
export type Kind = 'creature' | 'item' | 'weapon' | 'spell' | 'animation';

export type Row = Record<string, string | number | null>;

export type Filters = {
  classes: string[];
  races: string[];
  alignments: string[];
  itemTypes: number[];
  enchants: number[];
  spellTypes: number[];
  schools: number[];
  spellLevels: number[];
  named: 'any' | 'named' | 'unnamed';
};

export const EMPTY_FILTERS: Filters = {
  classes: [],
  races: [],
  alignments: [],
  itemTypes: [],
  enchants: [],
  spellTypes: [],
  schools: [],
  spellLevels: [],
  named: 'any',
};

export type Sort = { key: string; dir: 'asc' | 'desc' };

/** The sort a kind falls back to when nothing in the URL says otherwise. */
export const DEFAULT_SORT: Record<Kind, Sort> = {
  creature: { key: 'name', dir: 'asc' },
  item: { key: 'name', dir: 'asc' },
  weapon: { key: 'name', dir: 'asc' },
  spell: { key: 'name', dir: 'asc' },
  animation: { key: 'frames', dir: 'desc' },
};

export type QueryRequest = {
  queryId: number;
  kind: Kind;
  text: string;
  filters: Filters;
  sort: Sort;
  offset: number;
  limit: number;
};

export type FacetBucket = { value: string | number; label: string; count: number };

export type QueryResponse = {
  queryId: number;
  /** Echoed so the screen never draws one kind's rows under another kind's columns. */
  kind: Kind;
  rows: Row[];
  total: number;
  facets: Record<string, FacetBucket[]>;
  ms: number;
};

export type ImportFile = { name: string; bytes: ArrayBuffer };

/**
 * The two cache operations travel over the same worker channel as imports and queries: the
 * database never leaves the worker except as `export`ed bytes, and those bytes re-enter it
 * only through `restore`.
 */
export type WorkerCacheOp = 'export' | 'restore';

export type WorkerRequest =
  | {
      type: 'import';
      files: ImportFile[];
      /** The pack's own extractorVersion when the caller read `manifest.json`. */
      extractorVersion?: string | null;
      /** The manifest's stable packId, stored so a restored image proves which pack it is. */
      manifestId?: string | null;
    }
  | { type: 'export' }
  | {
      type: 'restore';
      bytes: ArrayBuffer;
      /** When set, the worker refuses an image whose summary names another pack. */
      expectManifestId?: string | null;
    }
  | { type: 'query'; request: QueryRequest }
  | { type: 'record'; kind: Kind; resref: string };

export type WorkerErrorCode =
  | 'not-a-pack'
  | 'ambiguous-file'
  | 'ambiguous-role'
  | 'incomplete-pack'
  | 'row-rejected'
  | 'sqlite'
  | 'not-imported'
  | 'bad-request'
  /** The cached database was built by another schema; import must run again. */
  | 'stale-cache';

export type WorkerError = {
  code: WorkerErrorCode;
  message: string;
  detail?: string;
};

export type ImportSummary = {
  pack: {
    id: string;
    game: string;
    label: string;
    schemaVersion: number;
    inputDigest: string;
    importedAt: string;
    extractorVersion: string | null;
    /** The manifest digest this catalog was imported from; null when the pick had none. */
    manifestId: string | null;
  };
  files: {
    role: string;
    fileName: string;
    sha256: string;
    rowsRead: number;
    rowsImported: number;
    rowsRejected: number;
    headerSize: number;
    header: string;
  }[];
  counts: Record<Kind, number>;
  unnamed: Record<'creature' | 'item' | 'spell', number>;
  duplicateNames: Record<
    'creature' | 'item' | 'spell',
    { rows: number; distinct: number }
  >;
  normalization: {
    signedThac0Rows: number;
    signedResistanceRows: number;
    sentinelAttacksRows: number;
    acVsNatDifferingRows: number;
  };
  animationTotals: { frames: number; cycles: number };
  /**
   * Icon coverage. `rows` is every manifest row kept; inventorySources are distinct item
   * files the manifest draws, joined on `source` (the .itm), never on `resref`.
   */
  icons: {
    rows: number;
    inventorySources: number;
    itemsCovered: number;
    spellsCovered: number;
  };
  gaps: {
    minLevelAllZero: boolean;
    itemsWithoutDamage: number;
    spellsWithoutEffects: number;
    animationsWithoutSignature: number;
    itemsWithoutTypeLabel: number;
  };
  timings: { parseMs: number; insertMs: number; indexMs: number; totalMs: number };
  rejected: { role: string; line: number; reason: string }[];
};

export type WorkerResponse =
  | { type: 'progress'; phase: 'parsing' | 'hashing' | 'inserting' | 'indexing'; done: number; total: number }
  | { type: 'imported'; summary: ImportSummary }
  | { type: 'exported'; bytes: ArrayBuffer }
  | { type: 'restored'; summary: ImportSummary }
  | { type: 'failed'; error: WorkerError }
  | { type: 'rows'; response: QueryResponse }
  | {
      type: 'record';
      record: { resource: Record<string, unknown>; nameCount: number; icon: RecordIcon | null };
    }
  | { type: 'error'; queryId?: number; op?: WorkerCacheOp; error: WorkerError };

/** One icon-manifest row, as the inspector and the plate need it. */
export type RecordIcon = {
  pngPath: string;
  bamResref: string;
  frameIndex: number;
  frames: number;
  width: number | null;
  height: number | null;
};
