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
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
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

const cardRoot = await findCardRoot();
// The card's own extraction is the pack whenever the card is mounted; a machine without
// the card uses the override or the folder this workbench was originally built against.
const packDir = cardRoot
  ? path.join(cardRoot, 'baldur-pack')
  : process.env.RAVEN_PACK_DIR || path.join(homedir(), 'Downloads', 'baldur');
const iconDir = process.env.RAVEN_ICON_DIR || (cardRoot ? path.join(cardRoot, 'icons') : null);
const bamDirs = process.env.RAVEN_BAM_DIRS
  ? listOf(process.env.RAVEN_BAM_DIRS)
  : cardRoot
    ? [path.join(cardRoot, 'game', 'override'), path.join(cardRoot, 'extracted')]
    : [];
const wavDirs = process.env.RAVEN_WAV_DIRS
  ? listOf(process.env.RAVEN_WAV_DIRS)
  : cardRoot
    ? [path.join(cardRoot, 'game', 'override-soa-backup'), path.join(cardRoot, 'sounds')]
    : [];
// Creature animations were extracted as `<stem>_f<frame>.png` sets, split by CD folder. They
// are not BAMs, so they need their own index: 593 sets / 65,754 PNGs on the card the workbench
// was built for. The server groups them and hands the browser one set at a time.
const frameDirs = process.env.RAVEN_FRAME_DIRS
  ? listOf(process.env.RAVEN_FRAME_DIRS)
  : cardRoot
    ? ['creatures', 'creatures-cd3', 'creatures-cd4'].map((name) => path.join(cardRoot, 'icons', name))
    : [];
// Spell files are the other editable resource on the card; the Card panel lists them so a
// visitor can open one without a file picker. They live beside the override BAMs.
const splDirs = process.env.RAVEN_SPL_DIRS
  ? listOf(process.env.RAVEN_SPL_DIRS)
  : cardRoot
    ? [path.join(cardRoot, 'game', 'override')]
    : [];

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
  const candidates = [packDir, iconDir, ...bamDirs, ...wavDirs].filter(Boolean);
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
  const head = await fileBytes(file, 20);
  if (head.subarray(0, 4).toString('latin1') !== 'BAM ') return null;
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

/** Count PNG frames and icons once; a card walk is not repeated for every request. */
let iconCounts = null;
async function countIcons() {
  if (iconCounts) return iconCounts;
  const counts = { frames: 0, icons: 0 };
  if (!iconDir) return counts;
  const stack = [iconDir];
  let walked = 0;
  while (stack.length > 0 && walked < 100_000) {
    const dir = stack.pop();
    let names;
    try {
      names = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of names) {
      if (entry.isDirectory()) {
        stack.push(path.join(dir, entry.name));
        continue;
      }
      walked += 1;
      if (entry.name.toLowerCase().endsWith('.png')) counts.frames += 1;
    }
  }
  try {
    const manifest = await readFile(path.join(iconDir, 'manifest.csv'), 'utf8');
    counts.icons = Math.max(0, manifest.trim().split(/\r?\n/).length - 1);
  } catch {
    counts.icons = 0;
  }
  iconCounts = counts;
  return counts;
}

const LIST_LIMIT = 5000;
// The card is resolved once at startup, so the index it produces cannot change without a
// restart either. Scanning once removes the multi-second stall every TTL hit used to cause.
let libraryCache = { value: null };
let libraryScan = null;

async function scanLibrary() {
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
      ...(await listDir(dir, new Set(['.wav', '.ogg', '.mp3', '.flac']), async (file, info) => {
        const format = await wavFormat(file);
        return format ? { format, bytes: info.size } : null;
      })),
    );
  }
  for (const dir of splDirs) {
    spls.push(...(await listDir(dir, new Set(['.spl']), async (file, info) => ({ bytes: info.size }))));
  }
  const pack = await packUrls();
  const iconCounts = await countIcons();
  bams.sort((a, b) => a.name.localeCompare(b.name));
  wavs.sort((a, b) => a.name.localeCompare(b.name));
  spls.sort((a, b) => a.name.localeCompare(b.name));
  return {
    available: Boolean(pack) || bams.length > 0 || wavs.length > 0 || spls.length > 0,
    pack,
    bams,
    wavs,
    spls,
    counts: {
      bams: bams.length,
      wavs: wavs.length,
      spls: spls.length,
      frames: iconCounts.frames,
      icons: iconCounts.icons,
    },
  };
}

async function packUrls() {
  const roles = {};
  for (const role of PACK_ROLES) {
    for (const name of role.files) {
      const file = path.join(packDir, name);
      try {
        if ((await stat(file)).isFile()) {
          roles[role.role] = assetUrl(file);
          break;
        }
      } catch {
        // Try the next accepted name for this role.
      }
    }
  }
  if (Object.keys(roles).length < PACK_ROLES.length) return null;
  let icons = null;
  try {
    const manifest = path.join(packDir, 'icons', 'manifest.csv');
    if ((await stat(manifest)).isFile()) icons = assetUrl(manifest);
  } catch {
    icons = null;
  }
  return { label: path.basename(packDir), files: { ...roles, icons } };
}

async function library() {
  if (libraryCache.value) return libraryCache.value;
  // Concurrent requests share one walk rather than each starting their own.
  if (!libraryScan) {
    libraryScan = scanLibrary()
      .then((value) => {
        libraryCache = { value };
        return value;
      })
      .finally(() => {
        libraryScan = null;
      });
  }
  return libraryScan;
}

let frameScan = null;
/**
 * Every `<stem>_f<frame>.png` set the card holds, grouped by stem. A stem repeated in another
 * CD folder keeps the copy with the most frames, so frame numbers stay contiguous.
 */
async function frameLibrary() {
  if (frameScan) return frameScan;
  frameScan = (async () => {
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
      .map(([stem, group]) => ({ stem, frames: group.frames.length, dir: path.basename(group.dir) }))
      .sort((left, right) => left.stem.localeCompare(right.stem));
    const frames = [...byStem.values()].reduce((sum, group) => sum + group.frames.length, 0);
    return { byStem, sets, counts: { sets: sets.length, frames } };
  })().catch((error) => {
    frameScan = null;
    throw error;
  });
  return frameScan;
}

async function packState() {
  const missing = [];
  for (const role of PACK_ROLES) {
    let found = false;
    for (const name of role.files) {
      try {
        const info = await stat(path.join(packDir, name));
        if (info.isFile()) {
          found = true;
          break;
        }
      } catch {
        // A missing alternative is not an answer until every name was tried.
      }
    }
    if (!found) missing.push(role.files.join(' or '));
  }
  let icons = false;
  try {
    icons = (await stat(path.join(packDir, 'icons', 'manifest.csv'))).isFile();
  } catch {
    icons = false;
  }
  return { present: missing.length === 0, missing, icons };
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

function sendJson(req, res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : text);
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
  const pack = await packState();
  let summary = null;
  try {
    const data = await library();
    summary = {
      available: data.available,
      bams: data.counts.bams,
      wavs: data.counts.wavs,
      frames: data.counts.frames,
    };
  } catch {
    summary = { available: false, bams: 0, wavs: 0, frames: 0 };
  }
  // `status` and `ready` both describe the deployment: ok/true only when the build is
  // servable and the default pack is complete. The HTTP status stays 200 while the server
  // itself is up; 503 means there is no build to serve.
  const ready = Boolean(buildHash) && pack.present;
  const body = {
    status: ready ? 'ok' : 'degraded',
    ready,
    build: buildHash,
    startedAt: startedAt.toISOString(),
    uptimeSec: Math.round(process.uptime()),
    pack: { ...pack, checked: 'filenames' },
    library: summary,
    ...(buildError ? { error: buildError } : {}),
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
      const data = await library();
      sendJson(req, res, 200, {
        available: data.available,
        pack: data.pack,
        bams: data.bams.slice(0, LIST_LIMIT),
        wavs: data.wavs.slice(0, LIST_LIMIT),
        spls: data.spls.slice(0, LIST_LIMIT),
        counts: data.counts,
      });
    } catch (error) {
      sendJson(req, res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  if (pathname === '/api/frames' || pathname === '/api/frames/') {
    try {
      const data = await frameLibrary();
      const requested = url.searchParams.get('set');
      if (requested) {
        const stem = requested.trim().toUpperCase();
        const group = data.byStem.get(stem);
        if (!group) {
          sendJson(req, res, 404, { error: `No frame set '${requested}'.` });
          return;
        }
        sendJson(req, res, 200, {
          stem,
          frames: [...group.frames]
            .sort((left, right) => left.index - right.index)
            .map((frame) => ({
              index: frame.index,
              name: frame.name,
              url: assetUrl(path.join(group.dir, frame.name)),
            })),
        });
        return;
      }
      sendJson(req, res, 200, { sets: data.sets.slice(0, LIST_LIMIT), counts: data.counts });
    } catch (error) {
      sendJson(req, res, 500, { error: error instanceof Error ? error.message : String(error) });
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
await resolveAssetRoots();

server.listen(port, host, () => {
  console.log(`[serve] build=${buildHash ?? 'none'} http://${host}:${port}`);
  console.log(`[serve] dist=${dist}`);
  console.log(`[serve] pack=${packDir}`);
  console.log(`[serve] library roots=${assetRoots.length ? assetRoots.join(', ') : 'none'}`);
  if (buildError) console.error(`[serve] ${buildError}`);
  // Warm both indexes while the first visitor is still loading the app shell; the scans are
  // one-shot, so their cost is paid once per process instead of on the first request.
  void library().catch(() => {});
  if (frameDirs.length > 0) void frameLibrary().catch(() => {});
});
