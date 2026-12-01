import { useCallback, useEffect, useRef, useState } from 'react';
import { CatalogClient, type RecordResponse } from '@/catalog/client';
import { installPerf } from '@/catalog/perf';
import type {
  ImportSummary,
  Kind,
  QueryRequest,
  QueryResponse,
} from '@/catalog/protocol';

export type ImportProgressState = {
  phase: 'parsing' | 'inserting' | 'indexing';
  done: number;
  total: number;
};

export type CatalogHandle = {
  summary: ImportSummary | null;
  importing: boolean;
  progress: ImportProgressState | null;
  importError: string | null;
  loadFiles: (files: File[]) => Promise<void>;
  query: (request: Omit<QueryRequest, 'queryId'>) => Promise<QueryResponse | null>;
  loadRecord: (kind: Kind, resref: string) => Promise<RecordResponse | null>;
  /**
   * The picked file behind a manifest PNG path, or null when the folder did not include
   * it. These are the browser's File handles: bytes are read only when the plate draws
   * one, and nothing is copied into the database or the repository.
   */
  readIcon: (pngPath: string) => File | null;
};

export function useCatalog(): CatalogHandle {
  const clientRef = useRef<CatalogClient | null>(null);
  const querySequence = useRef(0);
  const recordSequence = useRef(0);
  const iconFiles = useRef<Map<string, File>>(new Map());

  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgressState | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const client = new CatalogClient();
    clientRef.current = client;
    client.onProgress = (next) => setProgress(next);
    client.onError = (error) => setImportError(error.message);
    installPerf(client);
    return () => {
      clientRef.current = null;
      client.destroy();
    };
  }, []);

  const loadFiles = useCallback(async (files: File[]) => {
    const client = clientRef.current;
    if (!client) return;
    iconFiles.current = collectIconFiles(files);
    // A pack folder holds thousands of PNGs; only text manifests are candidates.
    // If nothing looks like a CSV, keep every file so a renamed extract still imports
    // and the header contract, not the extension, decides the role.
    const csvOnly = files.filter((file) => /\.csv$/i.test(file.name) || /\.csv$/i.test(file.webkitRelativePath));
    const candidates = csvOnly.length > 0 ? csvOnly : files;
    if (candidates.length === 0) return;
    setImporting(true);
    setImportError(null);
    setProgress(null);
    try {
      const payload = await Promise.all(
        candidates.map(async (file) => ({
          name: file.webkitRelativePath || file.name,
          bytes: await file.arrayBuffer(),
        })),
      );
      const next = await client.import(payload);
      setSummary(next);
    } catch (error) {
      setSummary(null);
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
      setProgress(null);
    }
  }, []);

  const query = useCallback(async (request: Omit<QueryRequest, 'queryId'>) => {
    const client = clientRef.current;
    if (!client) return null;
    const sequence = ++querySequence.current;
    try {
      const response = await client.query(request);
      if (sequence !== querySequence.current) return null;
      return response;
    } catch (error) {
      if (error instanceof Error && error.message === 'superseded') return null;
      throw error;
    }
  }, []);

  /**
   * A failed read rejects: returning null here would make "no row is selected" and "the
   * row could not be read" indistinguishable in the inspector.
   */
  const loadRecord = useCallback(async (kind: Kind, resref: string) => {
    const client = clientRef.current;
    if (!client) return null;
    const sequence = ++recordSequence.current;
    const record = await client.record(kind, resref);
    if (sequence !== recordSequence.current) return null;
    return record;
  }, []);

  const readIcon = useCallback((pngPath: string) => {
    return iconFiles.current.get(iconPathKey(pngPath)) ?? null;
  }, []);

  return { summary, importing, progress, importError, loadFiles, query, loadRecord, readIcon };
}

function iconPathKey(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase();
}

/**
 * The manifest's `png` column is relative to the icon folder (`items/ISW1H01_f1.png`),
 * while the picker reports `baldur/icons/items/ISW1H01_f1.png`. Key both spellings, and
 * key every file rather than filtering by extension: the manifest already named the file.
 */
function collectIconFiles(files: File[]): Map<string, File> {
  const byPath = new Map<string, File>();
  for (const file of files) {
    const path = iconPathKey(file.webkitRelativePath || file.name);
    byPath.set(path, file);
    const marker = path.lastIndexOf('icons/');
    if (marker >= 0) byPath.set(path.slice(marker + 'icons/'.length), file);
  }
  return byPath;
}
