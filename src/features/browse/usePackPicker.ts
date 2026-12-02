/**
 * One owner for "what did the last folder pick contain".
 *
 * Discovery, the chosen folder and the frame-pick receipt used to live in BrowseScreen's
 * body, which meant the Bench could trigger a pick and have nothing render the answer.
 * The state belongs to the shell, not to one mode, so it lives here and both modes read it.
 */
import { useRef, useState } from 'react';
import {
  autoCandidate,
  bestCandidate,
  discover,
  filesInRoot,
  pickLabel,
  pickLabelOfFiles,
  readDescriptors,
  rolePaths,
  scanPick,
  type FileDescriptor,
  type PackCandidate,
  type PickDiscovery,
} from '@/catalog/discover';
import type { AssetPick, AssetPickCounts } from './useCatalog';

export type DetectedPack = { root: string; label: string; icons: boolean };

type Options = {
  /** True when a pack is already loaded: a new pick must be confirmed, not applied. */
  hasPack: boolean;
  loadFiles: (files: File[], importPaths?: string[]) => Promise<boolean>;
  loadAssetFiles: (files: File[]) => Promise<AssetPickCounts | null>;
  clearImportError: () => void;
};

export type PackPicker = {
  discovery: PickDiscovery | null;
  detected: DetectedPack | null;
  showDetected: boolean;
  assetPick: AssetPick | null;
  /** True when the last import of a found folder failed, so Retry makes sense. */
  canRetry: boolean;
  readPack: (files: File[]) => Promise<void>;
  readAssets: (files: File[]) => Promise<void>;
  applyCandidate: (candidate: PackCandidate) => Promise<void>;
  retry: () => void;
  dismissDiscovery: () => void;
  dismissDetected: () => void;
  dismissAssetPick: () => void;
};

export function usePackPicker({
  hasPack,
  loadFiles,
  loadAssetFiles,
  clearImportError,
}: Options): PackPicker {
  const pickedFiles = useRef<File[]>([]);
  /** Read-then-apply is async; a newer pick must win over a slow older one. */
  const pickSequence = useRef(0);
  const [discovery, setDiscovery] = useState<PickDiscovery | null>(null);
  const [detected, setDetected] = useState<DetectedPack | null>(null);
  const [showDetected, setShowDetected] = useState(true);
  const [assetPick, setAssetPick] = useState<AssetPick | null>(null);
  /** The folder whose import failed, so the card can offer the same one again. */
  const [failed, setFailed] = useState<PackCandidate | null>(null);

  async function readPack(files: File[]) {
    if (files.length === 0) return;
    const sequence = ++pickSequence.current;
    pickedFiles.current = files;
    setDiscovery(null);
    setDetected(null);
    setShowDetected(true);
    setFailed(null);
    clearImportError();

    let descriptors: FileDescriptor[] = [];
    try {
      descriptors = await readDescriptors(files);
    } catch {
      descriptors = [];
    }
    // A second pick landed while this one was reading headers; it owns the screen now.
    if (sequence !== pickSequence.current) return;

    const candidates = discover(descriptors);
    // One complete folder and nothing loaded: just use it. With a pack already open,
    // replacing it is the user's decision, so the card offers the folder instead.
    const automatic = autoCandidate(candidates, hasPack);
    if (automatic) {
      await applyCandidate(automatic, files);
      return;
    }
    setDiscovery({
      pick: pickLabel(descriptors),
      candidates,
      best: bestCandidate(candidates),
      scan: scanPick(descriptors),
    });
  }

  async function applyCandidate(candidate: PackCandidate, files = pickedFiles.current) {
    if (files.length === 0) return;
    setDiscovery(null);
    setFailed(null);
    clearImportError();
    setDetected({
      root: candidate.root,
      label: candidate.label || pickLabelOfFiles(files) || 'the pack',
      icons: Boolean(candidate.icons),
    });
    // The worker reads only the role files; the library still sees the whole subtree, so
    // the icons and frames beside the CSVs keep working.
    const ok = await loadFiles(filesInRoot(files, candidate.root), rolePaths(candidate));
    // Keep the folder on screen when the import fails: "we found it, the worker refused it"
    // is more useful than falling back to "choose a folder" and losing the path.
    if (!ok) setFailed(candidate);
  }

  function retry() {
    if (failed) void applyCandidate(failed, pickedFiles.current);
  }

  async function readAssets(files: File[]) {
    if (files.length === 0) return;
    setFailed(null);
    clearImportError();
    const counts = await loadAssetFiles(files);
    if (counts) setAssetPick({ ...counts, label: pickLabelOfFiles(files) || 'the picked folder' });
  }

  return {
    discovery,
    detected,
    showDetected,
    assetPick,
    canRetry: failed !== null,
    readPack,
    readAssets,
    applyCandidate,
    retry,
    dismissDiscovery: () => {
      setDiscovery(null);
      setFailed(null);
    },
    dismissDetected: () => setShowDetected(false),
    dismissAssetPick: () => setAssetPick(null),
  };
}
