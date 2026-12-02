/**
 * The native `AssetSource`: the pack folder the user chose, read through Tauri commands and
 * `ravenpack://`.
 *
 * `loadPack()` returns `File[]` with pack-relative names so the existing catalog worker
 * imports it unchanged — the Tauri path adds a folder dialog and real URLs, not a second
 * parser. Art and manifests are read on demand; nothing here caches bytes.
 */
import { invoke } from '@tauri-apps/api/core';

import type {
  AnimationSet,
  ArtManifest,
  AssetRef,
  AssetSource,
  AssetStat,
  MissingArt,
  PackManifest,
  PackRecordRef,
} from '../types';
import { parsePackManifest } from './manifest';
import { packUrl } from './ravenpack';

export type PackRoleHit = { role: string; file: string; columns: number };

export type PackValidation = {
  root: string;
  ok: boolean;
  roles: PackRoleHit[];
  missing: string[];
  problems: string[];
};

export type PackStatus = { root: string | null; validation: PackValidation | null };

export type PackFileBytes = { name: string; bytes: number[] };

/** Open the native folder picker. An invalid folder is returned with its problems. */
export async function choosePackFolder(): Promise<PackValidation> {
  return invoke<PackValidation>('choose_pack_folder');
}

/** What the shell remembers, and whether that folder still validates. */
export async function packStatus(): Promise<PackStatus> {
  return invoke<PackStatus>('pack_status');
}

export async function validatePackFolder(path: string): Promise<PackValidation> {
  return invoke<PackValidation>('validate_pack_folder', { path });
}

/** The validated pack's role CSVs (plus the icon manifest), with pack-relative names. */
export async function loadPackFileBytes(): Promise<PackFileBytes[]> {
  return invoke<PackFileBytes[]>('load_pack_files');
}

/** The pack's own identity for the catalog cache: packId and extractorVersion. */
export async function readPackManifest(): Promise<PackManifest> {
  const bytes = await invoke<number[]>('read_pack_file', { ref: 'manifest.json' });
  const text = new TextDecoder().decode(new Uint8Array(bytes));
  return parsePackManifest(text);
}

export class TauriPackSource implements AssetSource {
  readonly kind = 'local' as const;
  readonly id: string;
  private artCache: Promise<ArtManifest> | null = null;

  constructor(root: string) {
    this.id = root;
  }

    async loadPack(): Promise<File[]> {
    const files = await loadPackFileBytes();
    return files.map(
      (file) => new File([new Uint8Array(file.bytes)], file.name, { type: 'text/csv' }),
    );
  }

  async stat(ref: AssetRef): Promise<AssetStat> {
    return invoke<AssetStat>('stat_pack_file', { ref });
  }

  async readBytes(ref: AssetRef): Promise<Uint8Array> {
    const bytes = await invoke<number[]>('read_pack_file', { ref });
    return new Uint8Array(bytes);
  }

  async url(ref: AssetRef): Promise<string> {
    return packUrl(ref);
  }

  async manifest(): Promise<PackManifest> {
    return this.json<PackManifest>('manifest.json');
  }

  async animations(record: PackRecordRef): Promise<AnimationSet[]> {
    const sets = (await this.art()).sets;
    const resref = record.resref.toUpperCase();
    return sets.filter((set) => set.kind === record.kind && set.sourceResref.toUpperCase() === resref);
  }

  async allAnimations(): Promise<AnimationSet[]> {
    return (await this.art()).sets;
  }

  async missingArt(): Promise<MissingArt[]> {
    return (await this.art()).missing;
  }

  private art(): Promise<ArtManifest> {
    this.artCache ??= this.json<ArtManifest>('art/animations.json');
    return this.artCache;
  }

  private async json<T>(ref: AssetRef): Promise<T> {
    const response = await fetch(packUrl(ref));
    if (!response.ok) throw new Error(`${ref}: HTTP ${response.status}`);
    return (await response.json()) as T;
  }
}
