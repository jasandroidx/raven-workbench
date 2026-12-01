import type { WorkerErrorCode } from '../protocol';

/** An error with a code the UI can act on. The message is user-facing. */
export class CatalogError extends Error {
  code: WorkerErrorCode;
  detail?: string;

  constructor(code: WorkerErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'CatalogError';
    this.code = code;
    this.detail = detail;
  }
}

export function toWorkerError(error: unknown): {
  code: WorkerErrorCode;
  message: string;
  detail?: string;
} {
  if (error instanceof CatalogError) {
    return { code: error.code, message: error.message, detail: error.detail };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { code: 'sqlite', message: 'The catalog worker failed.', detail: message };
}
