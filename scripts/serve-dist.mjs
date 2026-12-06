#!/usr/bin/env node
/**
 * Serves the built workbench for the tailnet deployment.
 *
 * This is deliberately not `vite preview`: it is the long-lived process behind
 * `tailscale serve`, so it needs an SPA fallback, the wasm MIME type, a path check that
 * cannot leave `dist/`, and a `/health` answer that names the build and says whether the
 * default pack folder is present.
 *
 * It also exposes the game library that lives beside the app — the record CSVs, icon
 * frames, BAM animations and voice clips on the machine — so the published build opens
 * real content instead of asking for a folder pick. Those bytes come from configured
 * roots only, resolved through realpath, and are never listed by directory.
 *
 * `/health`, `/api/library` and `/api/frames` all answer from one index, rebuilt whenever the
 * directories it was read from change, so no pair of them can describe different cards.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { constants, inflateSync } from 'node:zlib';
import { open, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);

const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.csv', 'text/csv; charset=utf-8'],
  ['.bam', 'application/octet-stream'],
  ['.wav', 'audio/wav'],
  ['.ogg', 'audio/ogg'],
  ['.mp3', 'audio/mpeg'],
  ['.flac', 'audio/flac'],
]);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

/** Text and wasm compress; fonts, PNG/WebP and other already-compressed bytes do not. */
const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.map',
  '.svg',
  '.wasm',
  '.txt',
  '.csv',
]);
const MIN_COMPRESS_BYTES = 1024;

/** A 1x1 transparent PNG in this extraction is 70 bytes; real creature frames are larger. */
const FILLED_FRAME_MIN_BYTES = 128;

/**
 * The record roles the Browse import needs. `animations.csv` is the frozen contract's
 * name; `manifest-cd2.csv` is the extraction on this machine. Either satisfies the role.
 */
const PACK_ROLES = [
  { role: 'creature', files: ['creatures.csv'] },
  { role: 'item', files: ['items.csv'] },
  { role: 'spell', files: ['spells.csv'] },
  { role: 'animation', files: ['animations.csv', 'manifest-cd2.csv'] },
];

/**
 * The card the BG2 extraction lives on. A machine without it simply has no library.
 * Every root can be overridden, which is what the tests and a second install do.
 */
const CARD_LABEL = 'RAVENBENCH';

function listOf(value) {
  return (value || '')
    .split(':')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

async function findCardRoot() {
  // An explicit setting wins even when empty: `RAVEN_CARD_DIR=` is how a deployment (or a
  // test) says "no card on this machine", and must not fall back to auto-detection.
  if ('RAVEN_CARD_DIR' in process.env) {
    const configured = process.env.RAVEN_CARD_DIR.trim();
    if (!configured) return null;
    try {
      if ((await stat(configured)).isDirectory()) return configured;
    } catch {
      // Configured but not mounted: fall through to the default pack.
    }
    return null;
  }
  const media = '/run/media';
  let users = [];
  try {
    users = await readdir(media);
  } catch {
    return null;
  }
  for (const user of users) {
    const candidate = path.join(media, user, CARD_LABEL, 'bg2');
    try {
      if ((await stat(candidate)).isDirectory()) return candidate;
    } catch {
      // The next mount point may be the card.
    }
  }
  return null;
}

let cardRoot = await findCardRoot();
let packDir = null;
let iconDir = null;
let bamDirs = [];
let wavDirs = [];
let frameDirs = [];
let splDirs = [];
let indexRoots = [];
let watchedFiles = [];
let signaturePaths = [];

/**
 * The directories a card root implies. The card's own extraction is the pack whenever the
 * card is mounted; a machine without the card uses the override or the folder this workbench
 * was originally built against. Every folder can be overridden, which is what the tests and a
 * second install do.
 */
function rootsFor(card) {
  const pack = card
    ? path.join(card, 'baldur-pack')
    : process.env.RAVEN_PACK_DIR || path.join(homedir(), 'Downloads', 'baldur');
  const icons = process.env.RAVEN_ICON_DIR || (card ? path.join(card, 'icons') : null);
  const bams = process.env.RAVEN_BAM_DIRS
    ? listOf(process.env.RAVEN_BAM_DIRS)
    : card
      ? [path.join(card, 'game', 'override'), path.join(card, 'extracted')]
      : [];
  const wavs = process.env.RAVEN_WAV_DIRS
    ? listOf(process.env.RAVEN_WAV_DIRS)
    : card
      ? [path.join(card, 'game', 'override-soa-backup'), path.join(card, 'sounds')]
      : [];
  // Creature animations were extracted as `<stem>_f<frame>.png` sets, split by CD folder.
  // They are not BAMs, so they need their own index; the counts are whatever this card holds.
  // The server groups them and hands the browser one set at a time.
  const frames = process.env.RAVEN_FRAME_DIRS
    ? listOf(process.env.RAVEN_FRAME_DIRS)
    : card
      ? ['creatures', 'creatures-cd3', 'creatures-cd4'].map((name) =>
          path.join(card, 'icons', name),
        )
      : [];
  // Spell files are the other editable resource on the card; the Card panel lists them so a
  // visitor can open one without a file picker. They live beside the override BAMs.
  const spls = process.env.RAVEN_SPL_DIRS
    ? listOf(process.env.RAVEN_SPL_DIRS)
    : card
      ? [path.join(card, 'game', 'override')]
      : [];
  return { pack, icons, bams, wavs, frames, spls };
}

/** Point every scan, the asset jail and the signature at one card root's directories. */
async function assignRoots(card) {
  const roots = rootsFor(card);
  packDir = roots.pack;
  // The index is written beside the pack so a restart can answer before the scan finishes.
  // Its signature travels with it; a changed card invalidates it for free.
  indexCachePath = packDir ? path.join(path.dirname(packDir), '.raven-index.json') : null;
  indexCache = null;
  iconDir = roots.icons;
  bamDirs = roots.bams;
  wavDirs = roots.wavs;
  frameDirs = roots.frames;
  splDirs = roots.spls;
  /** Every directory the scans below read; a change in any of them invalidates the index. */
  indexRoots = [
    packDir,
    path.join(packDir, 'icons'),
    iconDir,
    ...bamDirs,
    ...wavDirs,
    ...splDirs,
    ...frameDirs,
  ].filter((dir, at, all) => typeof dir === 'string' && all.indexOf(dir) === at);
  /**
   * Files whose replacement does not move a directory's mtime — a manifest rewritten in
   * place, a record CSV copied over another. Watching only the directories would call that no
   * change and keep reporting the old row count. Media files are deliberately not here: a
   * rewritten BAM keeps its name and URL, so the listing stays servable and only its header
   * facts can lag until the directory next moves. 237 `stat`s per request is not worth that.
   */
  watchedFiles = [
    path.join(packDir, 'icons', 'manifest.csv'),
    ...(iconDir ? [path.join(iconDir, 'manifest.csv')] : []),
    ...PACK_ROLES.flatMap((role) => role.files.map((name) => path.join(packDir, name))),
  ];
  signaturePaths = [...indexRoots, ...watchedFiles];
  // The jail is part of the roots, not a side effect of the next scan: a card that mounts
  // after startup can restore its index from cache, and a stale jail would answer every
  // /api/file for the new card with 403. Resolving here keeps the two in one step.
  await resolveAssetRoots();
}

const startedAt = new Date();
let buildHash = null;
let buildError = null;
let realDist = dist;
/** Resolved asset roots: a request path must sit under one of these real directories. */
let assetRoots = [];

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('[serve] PORT must be an integer between 1 and 65535.');
  process.exit(1);
}

async function loadBuild() {
  try {
    const html = await readFile(path.join(dist, 'index.html'));
    buildHash = createHash('sha256').update(html).digest('hex').slice(0, 12);
    buildError = null;
  } catch {
    buildHash = null;
    buildError = 'dist/index.html is missing; run `npm run build`.';
  }
}

async function resolveAssetRoots() {
  // Every directory the index can advertise, not just the ones it lists files from: a SPL or
  // frame root configured on its own must be servable, or the listing points at 403s.
  const candidates = [packDir, iconDir, ...bamDirs, ...wavDirs, ...splDirs, ...frameDirs].filter(
    Boolean,
  );
  const resolved = [];
  for (const candidate of candidates) {
    try {
      const real = await realpath(candidate);
      if ((await stat(real)).isDirectory() && !resolved.includes(real)) resolved.push(real);
    } catch {
      // A root that is not mounted is simply not offered.
    }
  }
  assetRoots = resolved;
}

/** True when `file` is strictly inside one of the configured asset roots. */
function insideAssetRoots(realFile) {
  return assetRoots.some((realRoot) => realFile === realRoot || realFile.startsWith(realRoot + path.sep));
}

function assetUrl(file) {
  return `/api/file?path=${encodeURIComponent(file)}`;
}

async function fileBytes(file, length) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Read just the header a listing needs: BAM magic/version/counts, or a WAV magic. */
async function bamFacts(file, size) {
  // One open carries the header and, for BAMC, the compressed stream's first frames: at
  // 10,245 files the second open was half the cold scan. 512 bytes is enough — every one of
  // 200 sampled files inflated past the 12-byte header from 256, and the read is the cost.
  const head = await fileBytes(file, 512);
  const signature = head.subarray(0, 4).toString('latin1');
  // BAMC is zlib-compressed BAM: 'BAMC', 'V1  ', the uncompressed size, then the stream.
  // CD1's 9,441 creature animations and CD2's 827 are all BAMC, and returning null for
  // them kept the whole card out of the library — the decoder reads them, the index did not.
  if (signature === 'BAMC') return bamcFacts(head, size);
  if (signature !== 'BAM ') return null;
  const version = head.subarray(4, 8).toString('latin1').trim();
  if (version !== 'V1' && version !== 'V2') return null;
  // v1 packs the frame count into a word and the cycle count into a byte; v2 uses dwords.
  const v2 = version === 'V2';
  return {
    version,
    frames: v2 ? head.readUInt32LE(8) : head.length >= 10 ? head.readUInt16LE(8) : 0,
    cycles: v2 ? head.readUInt32LE(12) : head.length >= 12 ? head.readUInt16LE(10) : 0,
    bytes: size,
  };
}

function bamcFacts(head, size) {
  if (head.length < 12) return null;
  const declared = head.readUInt32LE(8);
  // Inflating the whole file for a listing would double the work; a 4 KiB slice with
  // Z_SYNC_FLUSH yields the first frames, which is all the header needs.
  try {
    const raw = inflateSync(head.subarray(12), { finishFlush: constants.Z_SYNC_FLUSH });
    const startsWithSignature = raw.length >= 12 && raw.subarray(0, 4).toString('latin1') === 'BAM ';
    const startsWithVersion = raw.length >= 8 && raw.subarray(0, 4).toString('latin1') === 'V1  ';
    if (startsWithSignature) {
      return { version: 'BAMC', frames: raw.readUInt16LE(8), cycles: raw.readUInt16LE(10), bytes: size, declared };
    }
    if (startsWithVersion) {
      return { version: 'BAMC', frames: raw.readUInt16LE(4), cycles: raw.readUInt16LE(6), bytes: size, declared };
    }
  } catch {
    // A truncated or corrupt stream still belongs in the listing; the decoder will say why.
  }
  return { version: 'BAMC', frames: 0, cycles: 0, bytes: size, declared };
}

async function wavFormat(file) {
  const head = await fileBytes(file, 4);
  const tag = head.toString('latin1');
  if (tag === 'WAVC') return 'acm';
  if (tag === 'RIFF') return 'riff';
  return null;
}

async function listDir(dir, extensions, mapper) {
  const entries = [];
  let names;
  try {
    names = await readdir(dir, { withFileTypes: true });
  } catch {
    return entries;
  }
  for (const entry of names) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!extensions.has(ext)) continue;
    const file = path.join(dir, entry.name);
    try {
      const info = await stat(file);
      const mapped = await mapper(file, info);
      if (mapped) entries.push({ ...mapped, name: entry.name, path: file, url: assetUrl(file) });
    } catch {
      // A file that vanished between readdir and stat is not in the library.
    }
  }
  return entries;
}

/** Rows one listing may carry; the counts still report the total and `truncated` says so. */
const LIST_LIMIT = (() => {
  const configured = Number(process.env.RAVEN_LIST_LIMIT);
  // 5,000 was below what the card holds: 10,329 BAMs (10,245 BAMC in extracted/ plus
  // override's 84), so half the library sorted past the cut and never reached the app.
  return Number.isInteger(configured) && configured > 0 ? configured : 20000;
})();

/**
 * One index of everything the card holds, shared by /health, /api/library and /api/frames.
 *
 * These three kept separate caches: the pack was re-checked on every /health, while the
 * library and the frame sets were indexed once and never looked at again. A card that went
 * away underneath them left the server advertising a complete pack over files that answered
 * 404, and nothing short of a restart brought the two back together.
 *
 * So there is one index and one signature. Every API request fingerprints the directories and
 * the few files the index was read from; if one is gone, new, or has a different mtime, the
 * index is rebuilt before it answers, and all three endpoints read that same object. A build
 * is used only if the world still matches after it finishes, so a card pulled mid-scan costs
 * a second pass instead of an answer full of files that have just vanished. Only a change
 * costs a scan — a steady state costs a `stat` per path.
 *
 * The frame count has one meaning: frames inside the `<stem>_f<frame>.png` sets that
 * /api/frames serves. The recursive PNG count it replaces (every plate under `icons/`, capped
 * at 100,000 entries) was a different number under the same name, and it silently
 * under-reported on a large extraction.
 */
let indexCache = null;
let indexCachePath = null;
let indexBuild = null;
/** Chosen preview frame per card index snapshot and stem; null means "no filled frame". */
const thumbCache = new WeakMap();

await assignRoots(cardRoot);

/** How often a missing card is looked for again; FAT mtimes move in the same steps. */
const CARD_PROBE_MS = 1000;
let lastCardProbe = 0;

/**
 * Notice a card that mounts after this process started. The unit starts at boot, so the card
 * can arrive after the first scan; with roots fixed at load time the fallback pack would
 * answer until a restart. A present card costs one `stat`, a missing one is looked for at
 * most once a second.
 */
async function refreshCardRoot() {
  if (cardRoot) {
    try {
      if ((await stat(cardRoot)).isDirectory()) return;
    } catch {
      // Unmounted: look for a card below.
    }
  }
  if (Date.now() - lastCardProbe < CARD_PROBE_MS) return;
  lastCardProbe = Date.now();
  const found = await findCardRoot();
  if (!found || found === cardRoot) return;
  cardRoot = found;
  await assignRoots(cardRoot);
  console.log(`[serve] card mounted at ${cardRoot}; indexing ${packDir}`);
}

/**
 * A cheap stand-in for "is this the same card?". A directory's mtime moves when an entry is
 * added, removed or renamed, and an unmounted card has no stat at all; both are what a swap
 * or an unplug looks like. Reading the tree itself would cost the scan this exists to avoid.
 */
function readIndexCache(signature) {
  return readFile(indexCachePath, 'utf8')
    .then((raw) => {
      const parsed = JSON.parse(raw);
      if (parsed?.signature !== signature || !parsed.index) return null;
      const index = parsed.index;
      const entries = index.frames?.byStem;
      // The cache is only worth restoring if it can still resolve a stem to its frames. A
      // cache written before this stored the Map as `{}`, and serving that answers every
      // /api/thumb and /api/frames?set= with a 500 — a rescan is far cheaper than that.
      if (!Array.isArray(entries)) return null;
      index.frames.byStem = new Map(entries);
      indexCache = index;
      return indexCache;
    })
    .catch(() => null);
}

async function writeIndexCache(value) {
  if (!indexCachePath) return;
  try {
    // `byStem` is a Map and JSON.stringify writes a Map as `{}`, which is how a restored
    // index used to answer every stem lookup with "byStem.get is not a function". Its
    // entries survive as an array and readIndexCache puts them back into a Map.
    const { frames } = value;
    const index = { ...value, frames: { ...frames, byStem: [...frames.byStem] } };
    await writeFile(indexCachePath, JSON.stringify({ signature: value.signature, index }));
  } catch {
    // A read-only card still serves; it just pays the scan on every start.
  }
}

async function rootsSignature() {
  await refreshCardRoot();
  const parts = [];
  for (const target of signaturePaths) {
    try {
      // Bigint, so the signature carries the nanosecond mtime rather than a rounded float.
      // Inode numbers are left out on purpose: exFAT hands out fresh ones for unchanged
      // directories, which rebuilt a 35 s index on every start of this card.
      const info = await stat(target, { bigint: true });
      parts.push(`${target}\t${info.dev}\t${info.size}\t${info.mtimeNs}`);
    } catch {
      parts.push(`${target}\tabsent`);
    }
  }
  return parts.join('\n');
}

/** One pass over PACK_ROLES: the same answer feeds /health's state and /api/library's urls. */
async function scanPack(iconManifest) {
  const missing = [];
  const files = {};
  for (const role of PACK_ROLES) {
    let found = null;
    for (const name of role.files) {
      const file = path.join(packDir, name);
      try {
        if ((await stat(file)).isFile()) {
          found = file;
          break;
        }
      } catch {
        // Try the next accepted name for this role.
      }
    }
    if (found) files[role.role] = assetUrl(found);
    else missing.push(role.files.join(' or '));
  }
  // The manifest `scanIconManifest` counted, so the advertised icons and the count are one
  // file. No manifest is a pack without icons, not a missing pack.
  if (iconManifest) files.icons = assetUrl(iconManifest);
  const state = { present: missing.length === 0, missing, icons: Boolean(iconManifest) };
  return { state, pack: state.present ? { label: path.basename(packDir), files } : null };
}

async function scanLists() {
  const bams = [];
  const wavs = [];
  const spls = [];
  for (const dir of bamDirs) {
    bams.push(
      ...(await listDir(dir, new Set(['.bam']), async (file, info) => bamFacts(file, info.size))).map(
        (entry) => ({ ...entry, group: path.basename(dir) }),
      ),
    );
  }
  for (const dir of wavDirs) {
    wavs.push(
      // .wavc is the compressed clip the card actually ships (9,313 of them across three
      // discs); the browser decodes ACM, and VoiceShelf already branches on the extension.
      ...(await listDir(dir, new Set(['.wav', '.wavc', '.ogg', '.mp3', '.flac']), async (file, info) => {
        const format = await wavFormat(file);
        return format ? { format, bytes: info.size } : null;
      })),
    );
  }
  for (const dir of splDirs) {
    spls.push(
      ...(await listDir(dir, new Set(['.spl']), async (file, info) => ({ bytes: info.size }))),
    );
  }
  bams.sort((a, b) => a.name.localeCompare(b.name));
  wavs.sort((a, b) => a.name.localeCompare(b.name));
  spls.sort((a, b) => a.name.localeCompare(b.name));
  return { bams, wavs, spls };
}

/**
 * The icon manifest `/api/library` hands Browse, and its row count. The pack's own copy wins,
 * because that is the file the importer reads; a pack that ships none uses the card-wide
 * `icons/manifest.csv`. One file is both advertised and counted, so `counts.icons`,
 * `pack.files.icons` and the icons the browser loads cannot describe different manifests.
 */
async function scanIconManifest() {
  const candidates = [
    path.join(packDir, 'icons', 'manifest.csv'),
    iconDir ? path.join(iconDir, 'manifest.csv') : null,
  ].filter(Boolean);
  let firstEmpty = null;
  for (const manifest of candidates) {
    let text;
    try {
      text = await readFile(manifest, 'utf8');
    } catch {
      continue;
    }
    const rows = text.trim();
    const count = rows ? Math.max(0, rows.split(/\r?\n/).length - 1) : 0;
    if (count > 0) return { file: manifest, rows: count };
    firstEmpty ??= { file: manifest, rows: 0 };
  }
  return firstEmpty ?? { file: null, rows: 0 };
}

/**
 * Every `<stem>_f<frame>.png` set the card holds, grouped by stem. A stem repeated in another
 * CD folder keeps the copy with the most frames, so frame numbers stay contiguous.
 */
async function scanFrames() {
  const byStem = new Map();
  for (const dir of frameDirs) {
    let names;
    try {
      names = await readdir(dir);
    } catch {
      continue;
    }
    const groups = new Map();
    for (const name of names) {
      const match = /^(.*)_f(\d+)\.png$/i.exec(name);
      if (!match) continue;
      const stem = match[1].toUpperCase();
      const group = groups.get(stem) ?? { dir, frames: [] };
      group.frames.push({ index: Number(match[2]), name });
      groups.set(stem, group);
    }
    for (const [stem, group] of groups) {
      const current = byStem.get(stem);
      if (!current || group.frames.length > current.frames.length) byStem.set(stem, group);
    }
  }
  const sets = [...byStem.entries()]
    .map(([stem, group]) => {
      return {
        stem,
        frames: group.frames.length,
        dir: path.basename(group.dir),
        // The first frame is often a 1x1 placeholder in a 108-slot creature BAM. The preview
        // endpoint finds a filled frame on demand, so the index itself stays a name scan.
        thumb: `/api/thumb?set=${encodeURIComponent(stem)}`,
      };
    })
    .sort((left, right) => left.stem.localeCompare(right.stem));
  const frames = [...byStem.values()].reduce((sum, group) => sum + group.frames.length, 0);
  return { byStem, sets, counts: { sets: sets.length, frames } };
}

async function buildIndex(signature) {
  // A directory that appeared or vanished changes what /api/file may serve without moving the
  // card root, so a fresh scan also republishes the jail from the same roots it read.
  await resolveAssetRoots();
  // Counted and advertised from one file: `counts.icons`, `pack.files.icons` and the rows the
  // browser imports cannot disagree.
  const icons = await scanIconManifest();
  const pack = await scanPack(icons.file);
  const { bams, wavs, spls } = await scanLists();
  const frames = await scanFrames();
  return {
    signature,
    pack,
    bams,
    wavs,
    spls,
    frames,
    counts: {
      bams: bams.length,
      wavs: wavs.length,
      spls: spls.length,
      frames: frames.counts.frames,
      icons: icons.rows,
    },
    available: Boolean(pack.pack) || bams.length + wavs.length + spls.length + frames.counts.sets > 0,
  };
}

/** The card could not be read into one answer: changing under the scan, or not answering. */
class UnstableLibraryError extends Error {
  constructor(message = 'the card changed faster than it could be scanned') {
    super(message);
    this.name = 'UnstableLibraryError';
  }
}

const MAX_INDEX_ATTEMPTS = 3;

/** A card that stalls must answer "unknown", not hold the API open until the mount returns. */
const INDEX_DEADLINE_MS = (() => {
  const configured = Number(process.env.RAVEN_INDEX_DEADLINE_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 5000;
})();

/** Reject as unknown when the index does not answer in time; the scan may still finish. */
function withDeadline(promise) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new UnstableLibraryError('the card did not answer in time')),
      INDEX_DEADLINE_MS,
    );
    timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * The current world, rebuilt only when the paths behind it have changed.
 *
 * Two rules keep a scan from answering for a card that is no longer mounted. A build installs
 * its index only if no newer build has replaced it in the meantime, so a slow scan of the old
 * card cannot overwrite a fast scan of the new one. And a build's result is returned only when
 * the signature still matches afterwards: if the card moved while it was being read, that
 * result is discarded and the new world is scanned, which is why a removal can never be
 * answered from a listing taken before it.
 */
async function currentIndex() {
  for (let attempt = 0; attempt < MAX_INDEX_ATTEMPTS; attempt += 1) {
    const signature = await rootsSignature();
    if (indexCache && indexCache.signature === signature) return indexCache;
    if (!indexCache && indexCachePath) {
      const restored = await readIndexCache(signature);
      if (restored) return restored;
    }
    if (!indexBuild || indexBuild.signature !== signature) {
      const build = { signature, promise: buildIndex(signature) };
      indexBuild = build;
      void build.promise
        .then((value) => {
          if (indexBuild === build) indexCache = value;
          void writeIndexCache(value);
        })
        .catch(() => {})
        .finally(() => {
          if (indexBuild === build) indexBuild = null;
        });
    }
    const value = await indexBuild.promise;
    // `attempt` buys a second scan for a card that changed under the first one; a card being
    // rewritten continuously is a genuinely unstable world and should say so, not guess.
    if (value.signature === (await rootsSignature())) return value;
  }
  throw new UnstableLibraryError();
}

function cacheControl(file) {
  const relative = path.relative(dist, file);
  if (relative.split(path.sep).includes('assets')) {
    return 'public, max-age=31536000, immutable';
  }
  if (file.endsWith('.html')) return 'no-cache';
  return 'public, max-age=3600';
}

function sendText(req, res, status, text) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : text);
}

function sendJson(req, res, status, body, headers = null) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : text);
}

/**
 * The frames in a set that carry pixels. Creature BAMs often reserve 108 slots for nine
 * directions and fill only one; the rest are 1x1 transparent PNGs. Returned in frame order.
 */
async function filledFrames(group, limit = Number.POSITIVE_INFINITY) {
  const out = [];
  const ordered = [...group.frames].sort((left, right) => left.index - right.index);
  for (const frame of ordered) {
    let size = 0;
    try {
      size = (await stat(path.join(group.dir, frame.name))).size;
    } catch {
      continue;
    }
    if (size > FILLED_FRAME_MIN_BYTES) {
      out.push(frame);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * The one way an index failure leaves the API. A card that will not settle is "unknown, ask
 * again" — 503 and a retry delay, the same answer `/health` gives in prose. Anything else is a
 * real failure. Neither is allowed to look like an empty library.
 */
function sendIndexFailure(req, res, error) {
  if (error instanceof UnstableLibraryError) {
    sendJson(req, res, 503, { error: error.message, unstable: true }, { 'Retry-After': '1' });
    return;
  }
  sendJson(req, res, 500, { error: error instanceof Error ? error.message : String(error) });
}

/** RFC 9110: gzip is acceptable only when its q-value is absent or greater than zero. */
function acceptsGzip(header = '') {
  let wildcard = false;
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().split(';');
    const coding = name.trim().toLowerCase();
    const qParam = params.find((param) => param.trim().toLowerCase().startsWith('q='));
    const q = qParam ? Number(qParam.split('=')[1]) : 1;
    const accepted = Number.isFinite(q) && q > 0;
    if (coding === 'gzip') return accepted;
    if (coding === '*') wildcard = accepted;
  }
  return wildcard;
}

async function sendFile(req, res, file, info, headers = null) {
  const ext = path.extname(file).toLowerCase();
  const compressible = COMPRESSIBLE.has(ext);
  const compress = compressible && acceptsGzip(req.headers['accept-encoding']) && info.size >= MIN_COMPRESS_BYTES;
  const out = headers
    ? { ...SECURITY_HEADERS, ...headers }
    : { ...SECURITY_HEADERS, 'Content-Type': MIME.get(ext) || 'application/octet-stream', 'Cache-Control': cacheControl(file) };
  // A cache keyed only on the URL must not mix compressed and plain bodies.
  if (compressible) out.Vary = 'Accept-Encoding';
  if (compress) out['Content-Encoding'] = 'gzip';
  else out['Content-Length'] = info.size;
  res.writeHead(200, out);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  if (compress) {
    const gzip = createGzip();
    gzip.on('error', () => res.destroy());
    stream.pipe(gzip).pipe(res);
  } else {
    stream.pipe(res);
  }
}

/** Decode and resolve one request path under `dist`; null means refuse it. */
function resolveRequestPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const relative = decoded.replace(/^\/+/, '');
  const resolved = path.resolve(dist, relative || 'index.html');
  if (resolved !== dist && !resolved.startsWith(dist + path.sep)) return null;
  return resolved;
}

/** A symlink inside dist that points outside it is not inside dist. */
async function isInside(file) {
  try {
    const real = await realpath(file);
    return real === realDist || real.startsWith(realDist + path.sep);
  } catch {
    return false;
  }
}

/** Only extensionless, non-asset paths fall back to index.html. */
function isAppRoute(pathname) {
  if (pathname === '/assets' || pathname.startsWith('/assets/')) return false;
  if (pathname === '/api' || pathname.startsWith('/api/')) return false;
  return path.extname(pathname) === '';
}

async function health(req, res) {
  // One snapshot for both halves of the answer: the pack state and the library come from the
  // same scan, so a health response cannot say "no pack" while the library offers 107 BAMs.
  let index = null;
  let checked = 'filenames';
  let indexError = null;
  try {
    index = await withDeadline(currentIndex());
  } catch (error) {
    // A card being rewritten is not an empty card. Saying "unknown" is the only honest answer
    // the API can share, and /api/library and /api/frames say it with a 503 to match.
    checked = error instanceof UnstableLibraryError ? 'unstable' : 'error';
    indexError = error instanceof Error ? error.message : String(error);
  }
  // Unknown, not empty: an empty `missing` list next to `present: null` would read as "nothing
  // is missing" when the truth is that the card could not be read.
  const pack = index ? index.pack.state : { present: null, missing: null, icons: null };
  const summary = index
    ? {
        available: index.available,
        bams: index.counts.bams,
        wavs: index.counts.wavs,
        frames: index.counts.frames,
      }
    : null;
  // `status` and `ready` both describe the deployment: ok/true only when the build is
  // servable and the default pack is complete. The HTTP status stays 200 while the server
  // itself is up; 503 means there is no build to serve.
  const ready = Boolean(buildHash) && pack.present === true;
  const body = {
    status: ready ? 'ok' : 'degraded',
    ready,
    build: buildHash,
    startedAt: startedAt.toISOString(),
    uptimeSec: Math.round(process.uptime()),
    pack: { ...pack, checked },
    library: summary,
    ...(buildError ? { error: buildError } : {}),
    ...(indexError ? { indexError } : {}),
  };
  res.writeHead(buildHash ? 200 : 503, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(JSON.stringify(body, null, 2)),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body, null, 2));
}

/**
 * Serve one library file. The query names an absolute path; it is only served when its
 * realpath sits under a configured asset root, so a request cannot read anything else on
 * the machine, and a symlink out of a root is refused too.
 */
async function serveAsset(req, res, url) {
  const raw = url.searchParams.get('path');
  if (!raw) {
    sendText(req, res, 400, 'A path is required.');
    return;
  }
  if (raw.includes('\0') || raw.includes('\\')) {
    sendText(req, res, 403, 'Forbidden.');
    return;
  }
  const resolved = path.resolve(raw);
  let real;
  try {
    real = await realpath(resolved);
  } catch {
    sendText(req, res, 404, 'Not found.');
    return;
  }
  if (!insideAssetRoots(real)) {
    sendText(req, res, 403, 'Forbidden.');
    return;
  }
  let info;
  try {
    info = await stat(real);
  } catch {
    sendText(req, res, 404, 'Not found.');
    return;
  }
  if (!info.isFile()) {
    sendText(req, res, 404, 'Not found.');
    return;
  }
  await sendFile(req, res, real, info, {
    'Content-Type': MIME.get(path.extname(real).toLowerCase()) || 'application/octet-stream',
    'Cache-Control': 'private, max-age=300',
  });
}

const server = createServer(async (req, res) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(req, res, 405, 'Method not allowed.');
    return;
  }

  // Refuse a raw traversal before the URL parser collapses `..` into a different path;
  // the decoded form is checked again in resolveRequestPath.
  const rawPath = (req.url || '/').split('?')[0];
  if (
    rawPath.includes('\0') ||
    rawPath.includes('\\') ||
    /(^|\/)\.\.(\/|$)/.test(rawPath)
  ) {
    sendText(req, res, 403, 'Forbidden.');
    return;
  }

  let url;
  let pathname;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = url.pathname;
  } catch {
    sendText(req, res, 400, 'Bad request.');
    return;
  }

  if (pathname === '/health' || pathname === '/health/') {
    await health(req, res);
    return;
  }
  if (pathname === '/api/library' || pathname === '/api/library/') {
    try {
      const data = await withDeadline(currentIndex());
      const bams = data.bams.slice(0, LIST_LIMIT);
      const wavs = data.wavs.slice(0, LIST_LIMIT);
      const spls = data.spls.slice(0, LIST_LIMIT);
      sendJson(req, res, 200, {
        available: data.available,
        pack: data.pack.pack,
        bams,
        wavs,
        spls,
        counts: data.counts,
        // A count larger than its list is not a lie when it says so.
        truncated: {
          bams: bams.length < data.bams.length,
          wavs: wavs.length < data.wavs.length,
          spls: spls.length < data.spls.length,
        },
      });
    } catch (error) {
      sendIndexFailure(req, res, error);
    }
    return;
  }
  if (pathname === '/api/frames' || pathname === '/api/frames/') {
    try {
      const data = (await withDeadline(currentIndex())).frames;
      const requested = url.searchParams.get('set');
      if (requested) {
        const stem = requested.trim().toUpperCase();
        const group = data.byStem.get(stem);
        if (!group) {
          sendJson(req, res, 404, { error: `No frame set '${requested}'.` });
          return;
        }
        const onlyFilled = url.searchParams.get('filled') === '1';
        const selected = onlyFilled
          ? await filledFrames(group)
          : [...group.frames].sort((left, right) => left.index - right.index);
        if (onlyFilled && selected.length === 0) {
          sendJson(req, res, 404, { error: `No filled frames in '${stem}'.` });
          return;
        }
        sendJson(req, res, 200, {
          stem,
          frames: selected.map((frame) => ({
            index: frame.index,
            name: frame.name,
            url: assetUrl(path.join(group.dir, frame.name)),
          })),
        });
        return;
      }
      const sets = data.sets.slice(0, LIST_LIMIT);
      sendJson(req, res, 200, {
        sets,
        counts: data.counts,
        truncated: { sets: sets.length < data.sets.length },
      });
    } catch (error) {
      sendIndexFailure(req, res, error);
    }
    return;
  }
  if (pathname === '/api/thumb' || pathname === '/api/thumb/') {
    try {
      const data = (await withDeadline(currentIndex())).frames;
      const requested = url.searchParams.get('set');
      const stem = (requested || '').trim().toUpperCase();
      const group = stem ? data.byStem.get(stem) : null;
      if (!group) {
        sendJson(req, res, 404, { error: `No frame set '${requested ?? ''}'.` });
        return;
      }
      // One lookup per set per index snapshot: scrolling past the same tile again must not
      // re-stat 108 placeholder frames.
      let cache = thumbCache.get(data);
      if (!cache) {
        cache = new Map();
        thumbCache.set(data, cache);
      }
      if (!cache.has(stem)) {
        const [first] = await filledFrames(group, 1);
        cache.set(stem, first ?? null);
      }
      const frame = cache.get(stem);
      if (!frame) {
        sendJson(req, res, 404, { error: `No filled frame in '${stem}'.` });
        return;
      }
      res.writeHead(302, {
        ...SECURITY_HEADERS,
        Location: assetUrl(path.join(group.dir, frame.name)),
        'Cache-Control': 'private, max-age=300',
      });
      res.end();
    } catch (error) {
      sendIndexFailure(req, res, error);
    }
    return;
  }
  if (pathname === '/api/file' || pathname === '/api/file/') {
    await serveAsset(req, res, url);
    return;
  }
  if (pathname === '/api' || pathname === '/api/' || pathname.startsWith('/api/')) {
    sendText(req, res, 404, 'Not found.');
    return;
  }
  if (!buildHash) {
    sendText(req, res, 503, buildError || 'No build found.');
    return;
  }

  const file = resolveRequestPath(pathname);
  if (!file) {
    sendText(req, res, 403, 'Forbidden.');
    return;
  }

  try {
    const info = await stat(file);
    if (info.isFile()) {
      if (!(await isInside(file))) {
        sendText(req, res, 403, 'Forbidden.');
        return;
      }
      await sendFile(req, res, file, info);
      return;
    }
  } catch {
    // Not a file: an app route may still fall back to index.html.
  }

  if (isAppRoute(pathname)) {
    const index = path.join(dist, 'index.html');
    try {
      const info = await stat(index);
      await sendFile(req, res, index, info);
      return;
    } catch {
      // The build existed at startup but the file is gone now.
    }
  }

  sendText(req, res, 404, 'Not found.');
});

server.on('error', (error) => {
  console.error(`[serve] ${error.message}`);
  process.exit(1);
});

process.on('unhandledRejection', (error) => {
  console.error('[serve] unhandled rejection:', error);
});
process.on('uncaughtException', (error) => {
  console.error('[serve] uncaught exception:', error);
  process.exit(1);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log(`[serve] ${signal}; shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

await loadBuild();
try {
  realDist = await realpath(dist);
} catch {
  realDist = dist;
}

server.listen(port, host, () => {
  console.log(`[serve] build=${buildHash ?? 'none'} http://${host}:${port}`);
  console.log(`[serve] dist=${dist}`);
  console.log(`[serve] pack=${packDir}`);
  console.log(`[serve] library roots=${assetRoots.length ? assetRoots.join(', ') : 'none'}`);
  if (buildError) console.error(`[serve] ${buildError}`);
  // Warm the index while the first visitor is still loading the app shell. It is rebuilt only
  // when its roots change, so this scan is paid once per card, not once per request.
  void currentIndex().catch(() => {});
});
