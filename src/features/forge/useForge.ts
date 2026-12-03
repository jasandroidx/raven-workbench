/**
 * The Forge's asset state: what the user has opened, decoded, and what could not be read.
 *
 * Files are classified by their own bytes first (BAM/BAMC magic, RIFF/WAVC/OggS, PNG
 * signature) and by extension only when the bytes say nothing. Every failure is reported
 * per file and named, because "could not load" over a folder pick leaves someone guessing.
 */
import { useCallback, useRef, useState } from 'react';
import { decodeBamAsync, inspectBam, type DecodeOptions } from '@/formats/bam';
import {
  decodeAudio,
  inspectAudio,
  toAudioBuffer,
  type AudioDescription,
  type DecodedAudio,
} from '@/formats/wav';
import { decodeSpl } from '@/formats/spl';
import { SAMPLE_SPELL } from '@/lib/samples';
import { audioContext } from './audioEngine';
import { DEMO_SOUNDS, DEMO_SPRITES, demoPath } from './demo';
import { docFromBam, docsFromPngFiles } from './spriteDoc';
import type { SoundDoc, SpellFile, SpriteDoc } from './types';

export type ForgeHandle = {
  docs: SpriteDoc[];
  sounds: SoundDoc[];
  spells: SpellFile[];
  busy: boolean;
  progress: string | null;
  problems: string[];
  addFiles: (files: File[]) => Promise<void>;
  loadDemo: () => Promise<void>;
  updateDoc: (doc: SpriteDoc) => void;
  removeDoc: (id: string) => void;
  removeSound: (id: string) => void;
  removeSpell: (id: string) => void;
  clearProblems: () => void;
};

type FileKind = 'bam' | 'audio' | 'png' | 'pvrz' | 'spl' | 'skip';

/** The page number in `MOS1000.PVRZ` (any four digits before the extension), or null. */
function pageFromName(name: string): number | null {
  const match = /(\d{4})\.pvrz$/i.exec(name);
  return match ? Number(match[1]) : null;
}

export function useForge(): ForgeHandle {
  const [docs, setDocs] = useState<SpriteDoc[]>([]);
  const [sounds, setSounds] = useState<SoundDoc[]>([]);
  const [spells, setSpells] = useState<SpellFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const docsRef = useRef<SpriteDoc[]>([]);
  const soundsRef = useRef<SoundDoc[]>([]);
  const spellsRef = useRef<SpellFile[]>([]);
  docsRef.current = docs;
  soundsRef.current = sounds;
  spellsRef.current = spells;

  const addFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    setProblems([]);
    const failures: string[] = [];
    const pngEntries: { fileName: string; file: File }[] = [];
    const nextDocs: SpriteDoc[] = [];
    const nextSounds: SoundDoc[] = [];
    const nextSpells: SpellFile[] = [];
    const knownDocs = new Set(docsRef.current.map((doc) => doc.fileName.toLowerCase()));
    const knownSounds = new Set(soundsRef.current.map((sound) => sound.fileName.toLowerCase()));

    // A BAM v2 holds no pixels: each frame is cut from a `<MOSxxxx>.PVRZ` page that travels
    // beside it. The page number is the four digits in the name, and the pages arrive in the
    // same file or folder pick, so they are indexed before any BAM is decoded.
    const pageFiles = new Map<number, File>();
    for (const file of files) {
      const page = pageFromName(file.name);
      if (page !== null) pageFiles.set(page, file);
    }
    const readPage = async (page: number) => {
      const pageFile = pageFiles.get(page);
      if (!pageFile) {
        throw new Error(
          `this frame is cut from PVRZ page ${page}, but no MOS${String(page).padStart(4, '0')}.PVRZ was in the pick`,
        );
      }
      return new Uint8Array(await pageFile.arrayBuffer());
    };
    let sawV2 = false;

    for (const [index, file] of files.entries()) {
      setProgress(`${index + 1} / ${files.length} · ${file.name}`);
      try {
        const kind = await classify(file);
        // A PVRZ page is consumed by the BAM v2 that names it, not opened on its own.
        if (kind === 'pvrz') continue;
        if (kind === 'skip') {
          failures.push(`${file.name}: not a BAM, PVRZ, WAV/WAVC/Ogg or PNG; skipped.`);
          continue;
        }
        const path = file.webkitRelativePath || file.name;
        if (kind === 'bam') {
          if (knownDocs.has(path.toLowerCase())) continue;
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (inspectBam(bytes).kind === 'bam-v2') sawV2 = true;
          const doc = await docFromBamFileBytes(path, file.name, bytes, readPage);
          knownDocs.add(path.toLowerCase());
          nextDocs.push(doc);
        } else if (kind === 'png') {
          pngEntries.push({ fileName: path, file });
        } else if (kind === 'spl') {
          // An exported copy usually keeps the source file's name, so the same name is not a
          // duplicate: identical bytes are, a changed header is a new document.
          const bytes = new Uint8Array(await file.arrayBuffer());
          const existing = spellsRef.current.find(
            (spell) => spell.fileName.toLowerCase() === path.toLowerCase(),
          );
          if (existing && sameBytes(existing.bytes, bytes)) continue;
          nextSpells.push(spellFromBytes(path, bytes));
        } else {
          if (knownSounds.has(path.toLowerCase())) continue;
          const bytes = new Uint8Array(await file.arrayBuffer());
          const sound = await soundFromBytes(path.split('/').pop() ?? path, bytes, 'file');
          knownSounds.add(path.toLowerCase());
          nextSounds.push(sound);
        }
      } catch (error) {
        failures.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (!sawV2 && pageFiles.size > 0) {
      const names = [...pageFiles.values()].map((file) => file.name);
      failures.push(
        `${names.join(', ')}: PVRZ texture page(s) with no BAM v2 in this pick; open the BAM that references them.`,
      );
    }

    if (pngEntries.length > 0) {
      setProgress(`Decoding ${pngEntries.length} PNG${pngEntries.length === 1 ? '' : 's'}`);
      try {
        const pngDocs = await docsFromPngFiles(pngEntries);
        if (pngDocs.length === 0) failures.push('No PNG in the pick decoded as an image.');
        for (const doc of pngDocs) {
          if (knownDocs.has(doc.fileName.toLowerCase())) continue;
          knownDocs.add(doc.fileName.toLowerCase());
          nextDocs.push(doc);
        }
      } catch (error) {
        failures.push(`PNG frames: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (nextDocs.length > 0) setDocs((current) => [...current, ...nextDocs]);
    if (nextSounds.length > 0) setSounds((current) => [...current, ...nextSounds]);
    if (nextSpells.length > 0) setSpells((current) => [...current, ...nextSpells]);
    setProblems(failures);
    setBusy(false);
    setProgress(null);
  }, []);

  const loadDemo = useCallback(async () => {
    setBusy(true);
    setProblems([]);
    const failures: string[] = [];
    const nextDocs: SpriteDoc[] = [];
    const nextSounds: SoundDoc[] = [];
    const nextSpells: SpellFile[] = [];
    const knownDocs = new Set(docsRef.current.map((doc) => doc.fileName.toLowerCase()));
    const knownSounds = new Set(soundsRef.current.map((sound) => sound.fileName.toLowerCase()));
    const knownSpells = new Set(spellsRef.current.map((spell) => spell.fileName.toLowerCase()));
    // A v2 sample is cut from a page that travels beside it; fetch it once per page name.
    const pageCache = new Map<string, Promise<Uint8Array>>();
    const readPage = (file: string) => {
      let pending = pageCache.get(file);
      if (!pending) {
        pending = (async () => {
          const response = await fetch(demoPath(file));
          if (!response.ok) throw new Error(`HTTP ${response.status} for ${demoPath(file)}`);
          return new Uint8Array(await response.arrayBuffer());
        })();
        pageCache.set(file, pending);
      }
      return pending;
    };

    for (const sprite of DEMO_SPRITES) {
      if (knownDocs.has(sprite.fileName)) continue;
      setProgress(`Loading ${sprite.label}`);
      try {
        const response = await fetch(demoPath(sprite.fileName));
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${demoPath(sprite.fileName)}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const bam = await decodeBamAsync(
          bytes,
          sprite.pages.length > 0
            ? {
                pvrzPage: (page) => {
                  const file =
                    sprite.pages.find((name) => name.includes(String(page).padStart(4, '0'))) ?? sprite.pages[0]!;
                  return readPage(file);
                },
              }
            : {},
        );
        nextDocs.push(
          docFromBam(bam, {
            label: sprite.label,
            fileName: sprite.fileName,
            origin: 'demo',
            bytes: bytes.length,
            cycleLabels: sprite.cycleLabels,
          }),
        );
        knownDocs.add(sprite.fileName);
      } catch (error) {
        failures.push(`${sprite.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    for (const sound of DEMO_SOUNDS) {
      if (knownSounds.has(sound.fileName)) continue;
      setProgress(`Loading ${sound.label}`);
      try {
        const response = await fetch(demoPath(sound.fileName));
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${demoPath(sound.fileName)}`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const doc = await soundFromBytes(sound.fileName, bytes, 'demo', sound.label);
        nextSounds.push({ ...doc, id: `sound-${sound.id}` });
        knownSounds.add(sound.fileName);
      } catch (error) {
        failures.push(`${sound.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (!knownSpells.has(SAMPLE_SPELL.file)) {
      setProgress(`Loading ${SAMPLE_SPELL.label}`);
      try {
        const response = await fetch(demoPath(SAMPLE_SPELL.file));
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${demoPath(SAMPLE_SPELL.file)}`);
        nextSpells.push(spellFromBytes(SAMPLE_SPELL.file, new Uint8Array(await response.arrayBuffer())));
        knownSpells.add(SAMPLE_SPELL.file);
      } catch (error) {
        failures.push(`${SAMPLE_SPELL.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (nextDocs.length > 0) setDocs((current) => [...current, ...nextDocs]);
    if (nextSounds.length > 0) setSounds((current) => [...current, ...nextSounds]);
    if (nextSpells.length > 0) setSpells((current) => [...current, ...nextSpells]);
    setProblems(failures);
    setBusy(false);
    setProgress(null);
  }, []);

  const updateDoc = useCallback((doc: SpriteDoc) => {
    setDocs((current) => current.map((entry) => (entry.id === doc.id ? doc : entry)));
  }, []);

  const removeDoc = useCallback((id: string) => {
    setDocs((current) => current.filter((entry) => entry.id !== id));
  }, []);

  const removeSound = useCallback((id: string) => {
    setSounds((current) => current.filter((entry) => entry.id !== id));
  }, []);

  const removeSpell = useCallback((id: string) => {
    setSpells((current) => current.filter((entry) => entry.id !== id));
  }, []);

  return {
    docs,
    sounds,
    spells,
    busy,
    progress,
    problems,
    addFiles,
    loadDemo,
    updateDoc,
    removeDoc,
    removeSound,
    removeSpell,
    clearProblems: () => setProblems([]),
  };
}

/** One opened `.spl` as the editor's document; the bytes stay for a patched export. */
function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let at = 0; at < left.length; at += 1) if (left[at] !== right[at]) return false;
  return true;
}

function spellFromBytes(path: string, bytes: Uint8Array): SpellFile {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const decoded = decodeSpl(bytes);
  let hash = 0;
  for (const byte of bytes) hash = (hash * 31 + byte) >>> 0;
  return {
    id: `spell-${fileName.toLowerCase()}-${hash.toString(16)}`,
    fileName,
    label: fileName.replace(/\.[^.]+$/, '').toUpperCase(),
    bytes: decoded.bytes,
    fields: decoded.fields,
    warnings: decoded.warnings,
  };
}

async function docFromBamFileBytes(
  path: string,
  fileName: string,
  bytes: Uint8Array,
  pvrzPage?: DecodeOptions['pvrzPage'],
): Promise<SpriteDoc> {
  const bam = await decodeBamAsync(bytes, pvrzPage ? { pvrzPage } : {});
  const stem = fileName.replace(/\.[^.]+$/, '');
  return docFromBam(bam, {
    label: stem.toUpperCase(),
    fileName: path,
    origin: 'bam',
    bytes: bytes.length,
  });
}

async function classify(file: File): Promise<FileKind> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...head.subarray(0, 4));
  if (tag === 'BAM ' || tag === 'BAMC') return 'bam';
  if (head[0] === 0x97 && head[1] === 0x28 && head[2] === 0x03 && head[3] === 0x01) return 'audio';
  if (tag === 'RIFF' || tag === 'WAVC' || tag === 'OggS') return 'audio';
  if (head[0] === 0x89 && tag.slice(1) === 'PNG') return 'png';
  if (tag === 'SPL ') return 'spl';
  const extension = file.name.toLowerCase().split('.').pop() ?? '';
  // PVRZ is a zlib stream, so its own bytes say nothing; only the extension does.
  if (extension === 'pvrz') return 'pvrz';
  if (extension === 'spl') return 'spl';
  if (extension === 'bam' || extension === 'bamc') return 'bam';
  if (['wav', 'wavc', 'ogg', 'mp3', 'flac', 'webm', 'acm'].includes(extension)) return 'audio';
  if (extension === 'png') return 'png';
  return 'skip';
}

export async function soundFromBytes(
  fileName: string,
  bytes: Uint8Array,
  origin: 'file' | 'demo',
  label?: string,
): Promise<SoundDoc> {
  let info = inspectAudio(bytes);
  let buffer: AudioBuffer | null = null;
  let error: string | null = null;
  let decodeFailure: string | null = null;

  try {
    const decoded = decodeAudio(bytes);
    info = describeDecoded(decoded);
    buffer = toAudioBuffer(audioContext(), decoded);
  } catch (caught) {
    decodeFailure = caught instanceof Error ? caught.message : String(caught);
  }

  if (!buffer) {
    // Ogg Vorbis, MP3 and FLAC are not RIFF, so our decoder cannot see them; the browser
    // may still have a native codec. Try it before declaring the clip unplayable.
    try {
      const copy = bytes.slice().buffer;
      buffer = await audioContext().decodeAudioData(copy);
    } catch {
      error = decodeFailure ?? 'this browser could not decode the clip';
    }
  }

  return {
    id: `sound-${fileName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label: label ?? fileName.replace(/\.[^.]+$/, '').toUpperCase(),
    fileName,
    origin,
    bytes,
    info,
    buffer,
    durationMs: buffer ? Math.round(buffer.duration * 1000) : info.durationMs,
    error,
  };
}

function describeDecoded(decoded: DecodedAudio): AudioDescription {
  return {
    container: decoded.info.container,
    codec: decoded.info.format,
    formatTag: decoded.info.formatTag,
    channels: decoded.info.channels,
    sampleRate: decoded.info.sampleRate,
    bitsPerSample: decoded.info.bitsPerSample,
    samples: decoded.info.samples,
    durationMs: decoded.info.durationMs,
    dataBytes: decoded.info.dataBytes,
  };
}
