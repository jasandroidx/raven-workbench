/**
 * The one module that talks to the worker. Requests carry a monotonic id; a response
 * for an older query is dropped by the caller, not cancelled here.
 */
import type {
  ImportFile,
  ImportSummary,
  Kind,
  QueryRequest,
  QueryResponse,
  RecordIcon,
  WorkerRequest,
  WorkerResponse,
} from './protocol';

type ImportProgress = {
  phase: 'parsing' | 'hashing' | 'inserting' | 'indexing';
  done: number;
  total: number;
};

export type RecordResponse = {
  resource: Record<string, unknown>;
  nameCount: number;
  /** The inventory icon the manifest resolved, if any; null for kinds without one. */
  icon: RecordIcon | null;
};

type Pending<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};

type Deferred<T> = Pending<T> & { promise: Promise<T> };

function deferred<T>(): Deferred<T> {
  const waiter: Deferred<T> = {
    promise: Promise.resolve() as Promise<T>,
    resolve: () => undefined,
    reject: () => undefined,
  };
  waiter.promise = new Promise<T>((resolve, reject) => {
    waiter.resolve = resolve;
    waiter.reject = reject;
  });
  return waiter;
}

export class CatalogClient {
  private worker: Worker;
  private nextQueryId = 1;
  private pending = new Map<number, Pending<QueryResponse>>();
  private importWaiter: Deferred<ImportSummary> | null = null;
  private recordWaiter: Deferred<RecordResponse> | null = null;
  private exportWaiter: Deferred<Uint8Array> | null = null;
  private restoreWaiter: Deferred<ImportSummary> | null = null;

  onProgress: ((progress: ImportProgress) => void) | null = null;
  onError: ((error: Error) => void) | null = null;

  constructor() {
    this.worker = new Worker(new URL('./worker/catalog.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      this.receive(event.data);
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'The catalog worker crashed.');
      // A dead worker will never answer; failing every waiter is what keeps the launch
      // gate and the UI from waiting forever.
      this.failAll(error);
      this.onError?.(error);
    };
  }

  import(
    files: ImportFile[],
    extractorVersion: string | null = null,
    manifestId: string | null = null,
  ): Promise<ImportSummary> {
    if (this.importWaiter) {
      this.importWaiter.reject(new Error('A new import replaced the previous one.'));
    }
    const waiter = deferred<ImportSummary>();
    this.importWaiter = waiter;
    this.send({ type: 'import', files, extractorVersion, manifestId });
    return waiter.promise;
  }

  /**
   * The loaded catalog as a SQLite file image. The caller owns the bytes: they are copied
   * out of the worker and can be written to the shell's cache.
   */
  exportDatabase(): Promise<Uint8Array> {
    this.exportWaiter?.reject(new Error('A newer export replaced the previous one.'));
    const waiter = deferred<Uint8Array>();
    this.exportWaiter = waiter;
    this.send({ type: 'export' });
    return waiter.promise;
  }

  /** Reopen a cached database and return the summary it was imported with. */
  restoreDatabase(
    bytes: ArrayBuffer,
    expectManifestId: string | null = null,
  ): Promise<ImportSummary> {
    this.restoreWaiter?.reject(new Error('A newer restore replaced the previous one.'));
    const waiter = deferred<ImportSummary>();
    this.restoreWaiter = waiter;
    this.send({ type: 'restore', bytes, expectManifestId });
    return waiter.promise;
  }

  query(request: Omit<QueryRequest, 'queryId'>): Promise<QueryResponse> {
    const queryId = this.nextQueryId++;
    const promise = new Promise<QueryResponse>((resolve, reject) => {
      this.pending.set(queryId, { resolve, reject });
    });
    this.send({ type: 'query', request: { ...request, queryId } });
    return promise;
  }

  record(kind: Kind, resref: string): Promise<RecordResponse> {
    if (this.recordWaiter) this.recordWaiter.reject(new Error('superseded'));
    const waiter = deferred<RecordResponse>();
    this.recordWaiter = waiter;
    this.send({ type: 'record', kind, resref });
    return waiter.promise;
  }

  destroy(): void {
    this.worker.terminate();
    this.failAll(new Error('The catalog client was destroyed.'));
  }

  private failAll(error: Error): void {
    for (const waiter of this.pending.values()) waiter.reject(error);
    this.pending.clear();
    this.importWaiter?.reject(error);
    this.importWaiter = null;
    this.recordWaiter?.reject(error);
    this.recordWaiter = null;
    this.exportWaiter?.reject(error);
    this.exportWaiter = null;
    this.restoreWaiter?.reject(error);
    this.restoreWaiter = null;
  }

  private send(request: WorkerRequest): void {
    if (request.type === 'import') {
      const transfers = request.files.map((file) => file.bytes);
      this.worker.postMessage(request, transfers);
      return;
    }
    if (request.type === 'restore') {
      // The cached image is used once; hand it over rather than structured-cloning it.
      this.worker.postMessage(request, [request.bytes]);
      return;
    }
    this.worker.postMessage(request);
  }

  private receive(message: WorkerResponse): void {
    switch (message.type) {
      case 'progress':
        this.onProgress?.(message);
        return;
      case 'imported': {
        const waiter = this.importWaiter;
        this.importWaiter = null;
        waiter?.resolve(message.summary);
        return;
      }
      case 'exported': {
        const waiter = this.exportWaiter;
        this.exportWaiter = null;
        waiter?.resolve(new Uint8Array(message.bytes));
        return;
      }
      case 'restored': {
        const waiter = this.restoreWaiter;
        this.restoreWaiter = null;
        waiter?.resolve(message.summary);
        return;
      }
      case 'failed': {
        const error = new Error(message.error.message);
        if (this.importWaiter) {
          const waiter = this.importWaiter;
          this.importWaiter = null;
          waiter.reject(error);
        } else {
          this.onError?.(error);
        }
        return;
      }
      case 'rows': {
        const waiter = this.pending.get(message.response.queryId);
        if (!waiter) return;
        this.pending.delete(message.response.queryId);
        waiter.resolve(message.response);
        return;
      }
      case 'record': {
        const waiter = this.recordWaiter;
        this.recordWaiter = null;
        waiter?.resolve(message.record);
        return;
      }
      case 'error': {
        const error = new Error(message.error.message);
        // Route by the operation the worker names, not by whichever waiter happens to be
        // pending: a failed export must not reject an unrelated record read.
        if (message.op === 'export') {
          const waiter = this.exportWaiter;
          this.exportWaiter = null;
          waiter?.reject(error);
          return;
        }
        if (message.op === 'restore') {
          const waiter = this.restoreWaiter;
          this.restoreWaiter = null;
          waiter?.reject(error);
          return;
        }
        if (message.queryId !== undefined) {
          const waiter = this.pending.get(message.queryId);
          this.pending.delete(message.queryId);
          waiter?.reject(error);
          return;
        }
        if (this.recordWaiter) {
          const waiter = this.recordWaiter;
          this.recordWaiter = null;
          waiter.reject(error);
          return;
        }
        this.onError?.(error);
        return;
      }
    }
  }
}
