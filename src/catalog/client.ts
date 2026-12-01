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
  WorkerRequest,
  WorkerResponse,
} from './protocol';

type ImportProgress = {
  phase: 'parsing' | 'inserting' | 'indexing';
  done: number;
  total: number;
};

export type RecordResponse = {
  resource: Record<string, unknown>;
  raw: string;
  nameCount: number;
};

type Deferred<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};

export class CatalogClient {
  private worker: Worker;
  private nextQueryId = 1;
  private pending = new Map<number, Deferred<QueryResponse>>();
  private importWaiter: Deferred<ImportSummary> | null = null;
  private recordWaiter: Deferred<RecordResponse> | null = null;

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
      this.onError?.(new Error(event.message || 'The catalog worker crashed.'));
    };
  }

  import(files: ImportFile[]): Promise<ImportSummary> {
    if (this.importWaiter) {
      this.importWaiter.reject(new Error('A new import replaced the previous one.'));
    }
    const waiter: Deferred<ImportSummary> = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    const promise = new Promise<ImportSummary>((resolve, reject) => {
      waiter.resolve = resolve;
      waiter.reject = reject;
    });
    this.importWaiter = waiter;
    this.send({ type: 'import', files });
    return promise;
  }

  query(request: Omit<QueryRequest, 'queryId'>): Promise<QueryResponse> {
    const queryId = this.nextQueryId++;
    const promise = new Promise<QueryResponse>((resolve, reject) => {
      this.pending.set(queryId, { resolve, reject });
    });
    this.send({ type: 'query', request: { ...request, queryId } });
    return promise;
  }

  /** Drops any in-flight query; used when a newer query supersedes it. */
  supersede(queryId: number): void {
    const waiter = this.pending.get(queryId);
    if (waiter) {
      this.pending.delete(queryId);
      waiter.reject(new Error('superseded'));
    }
  }

  record(kind: Kind, resref: string): Promise<RecordResponse> {
    if (this.recordWaiter) this.recordWaiter.reject(new Error('superseded'));
    const waiter: Deferred<RecordResponse> = {
      resolve: () => undefined,
      reject: () => undefined,
    };
    const promise = new Promise<RecordResponse>((resolve, reject) => {
      waiter.resolve = resolve;
      waiter.reject = reject;
    });
    this.recordWaiter = waiter;
    this.send({ type: 'record', kind, resref });
    return promise;
  }

  destroy(): void {
    this.worker.terminate();
    for (const waiter of this.pending.values()) {
      waiter.reject(new Error('The catalog client was destroyed.'));
    }
    this.pending.clear();
  }

  private send(request: WorkerRequest): void {
    if (request.type === 'import') {
      const transfers = request.files.map((file) => file.bytes);
      this.worker.postMessage(request, transfers);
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
