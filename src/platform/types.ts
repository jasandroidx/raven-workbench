/**
 * The platform boundary: how the UI reaches the pack, independent of whether the bytes
 * come from a native folder, a browser folder pick, or a (post-v1) private bucket.
 *
 * Owning this file is the orchestrator's job; lanes implement `AssetSource` behind it and
 * must not widen it without a contract change. Nothing here touches `File`, `URL` or
 * `invoke` directly, so a lane can supply a native source without the UI importing Tauri.
 */

/** A pack-relative path with forward slashes, e.g. `icons/items/CBOW01.png`. */
export type AssetRef = string;

export type AssetStat = {
  exists: boolean;
  /** Bytes on disk; 0 when the file is absent. */
  size: number;
  /** Epoch milliseconds, or `null` when the source does not expose one. */
  mtimeMs: number | null;
};

export type AtlasRect = { x: number; y: number; w: number; h: number };

export type AtlasPoint = { x: number; y: number };

/**
 * One frame inside an atlas page. `center` is the BAM frame's anchor in page pixels and is
 * `null` when the source carries none — a consumer must never invent a centre.
 */
export type AnimationFrame = {
  atlas: AssetRef;
  rect: AtlasRect;
  center: AtlasPoint | null;
  durationMs: number | null;
};

/** One playable animation set, as `art/animations.json` declares it. */
export type AnimationSet = {
  id: string;
  /** The record this set belongs to: a `.cre` or `.spl` stem, uppercase. */
  sourceResref: string;
  kind: 'creature' | 'spell';
  action: string | null;
  direction: number | null;
  frames: AnimationFrame[];
  cycles: number | null;
  loop: boolean;
  blended: boolean | null;
  provenance: string | null;
};

/** A record the pipeline tried to render and could not, with the reason it gives. */
export type MissingArt = {
  kind: 'creature' | 'spell';
  resref: string;
  reason: string;
  source: string;
};

export type PackFileEntry = {
  role: string;
  path: AssetRef;
  sha256: string;
  bytes: number;
  rows: number;
};

export type PackManifest = {
  schemaVersion: number;
  packId: string;
  game: string;
  extractorVersion: string;
  createdAt: string;
  counts: {
    creatures: number;
    items: number;
    spells: number;
    animations: number;
    icons: number;
    animationSets: number;
    frames: number;
  };
  files: PackFileEntry[];
};

export type PackRecordRef = { kind: 'creature' | 'spell'; resref: string };

export type ArtManifest = {
  schemaVersion: number;
  sets: AnimationSet[];
  missing: MissingArt[];
};

/**
 * The one interface the UI uses for pack bytes. Implementations:
 *
 * - `LocalPackSource` (Tauri): native folder + `ravenpack://` URLs.
 * - `BrowserFolderSource`: the existing folder pick, still supported for the web build.
 * - `RemoteSource`: post-v1, private and authenticated; not part of v1.
 */
export interface AssetSource {
  /** Stable id for logs and cache keys; for a native folder, the resolved root path. */
  readonly id: string;
  readonly kind: 'local' | 'browser' | 'remote';

  /**
   * The pack's CSV roles as the unchanged worker import expects them. Each `File.name`
   * is the pack-relative path, not a basename, so the import summary keeps provenance.
   */
  loadPack(): Promise<File[]>;

  stat(ref: AssetRef): Promise<AssetStat>;

  /** Bytes on demand. Callers cache; nothing here caches across calls. */
  readBytes(ref: AssetRef): Promise<Uint8Array>;

  /** A display URL for an icon or atlas page: `ravenpack://` natively, an object URL in the browser. */
  url(ref: AssetRef): Promise<string>;

  manifest(): Promise<PackManifest>;

  /** Sets for one record. Empty when the manifest carries none; never a filename guess. */
  animations(record: PackRecordRef): Promise<AnimationSet[]>;

  /** Every set the pack holds, for the Bench's "All sets" tab. */
  allAnimations(): Promise<AnimationSet[]>;

  /** The pipeline's own gaps, so the UI can show `—` with a reason. */
  missingArt(): Promise<MissingArt[]>;

  /** Optional change notification; returns an unsubscribe function. */
  watch?(onChange: () => void): () => void;

  dispose?(): void;
}
