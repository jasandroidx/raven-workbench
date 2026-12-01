#!/usr/bin/env node
/**
 * Read-only BAM signature check for the BG2 extraction.
 *
 * The extractor wrote `manifest-cd2.csv` with a `source_file` column that ends in
 * `.tis` for every row. That label is wrong: the entries have frames and cycles and
 * are BAMs. Neither the extension nor the manifest label is ground truth — the file
 * signature is. This script reads 12 bytes per file and reports:
 *
 *   - what the bytes say (`BAMC`, `BAM `, other),
 *   - whether the *manifest's* label agrees with the signature,
 *   - whether the *disk* extension agrees with the signature.
 *
 * Keeping those two comparisons separate is the point: on the realistic layout the
 * file on disk is `MSNKG1.BAM` (correct extension) while the manifest says
 * `MSNKG1.tis` (wrong label). A check that only looked at the disk extension would
 * report zero mismatches and miss the bug the check exists to settle.
 *
 * Guarantees:
 *   - Read only. The only filesystem calls are readdir/stat/realpath/read; no file is
 *     created, renamed, truncated or deleted, and no data directory is written to.
 *   - Extension-agnostic. Files are matched to manifest resrefs by basename stem.
 *   - Symlink-aware. File and directory symlinks are followed with a visited-realpath
 *     guard, so a bind-mounted or symlinked BAM root is not reported as "827 missing".
 *   - Honest. Unknown bytes are reported as `other`, not rounded up to BAM; unresolved
 *     rows are counted in the result line, not hidden behind "0 failed".
 *
 * Usage:
 *   node scripts/check-bam-signatures.mjs --manifest <manifest-cd2.csv> --root <dir> [--json]
 *   node scripts/check-bam-signatures.mjs --manifest m.csv --root . --require-bamc
 *
 * On the VM (no repo checkout, nothing written):
 *   ssh ravenserve 'node --input-type=module - --manifest /path/manifest-cd2.csv --root /path/bams' \
 *     < scripts/check-bam-signatures.mjs
 *
 * Exit codes: 0 = every row resolved to a BAM/BAMC with a valid header,
 *             1 = at least one row failed a check (missing, other bytes, bad header),
 *             2 = usage or IO error.
 */

import {
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  lstatSync,
  statSync,
} from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';

const HEADER_BYTES = 12;
const VERSION = 'V1  ';

function usage(message, code = 2) {
  const out = code === 0 ? process.stdout : process.stderr;
  if (message) out.write(`check-bam-signatures: ${message}\n`);
  out.write(
    'usage: node scripts/check-bam-signatures.mjs --manifest <manifest-cd2.csv> --root <dir> [--json] [--require-bamc]\n',
  );
  process.exit(code);
}

function parseArgs(argv) {
  const out = { manifest: null, root: null, json: false, requireBamc: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--manifest') out.manifest = argv[++i] ?? null;
    else if (a === '--root') out.root = argv[++i] ?? null;
    else if (a === '--json') out.json = true;
    else if (a === '--require-bamc') out.requireBamc = true;
    else if (a === '-h' || a === '--help') usage(null, 0);
    else usage(`unknown argument: ${a}`);
  }
  if (!out.manifest || !out.root) usage('both --manifest and --root are required');
  return out;
}

/** Minimal CSV reader: the manifest has no quoted fields, but tolerate them anyway. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') field += c;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function readManifest(path) {
  const rows = parseCsv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  if (rows.length === 0) throw new Error('manifest is empty');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const resrefAt = header.indexOf('resref');
  if (resrefAt === -1) throw new Error('manifest has no resref column');
  const sourceAt = header.indexOf('source_file');
  const framesAt = header.indexOf('frames');
  const cyclesAt = header.indexOf('cycles');
  const out = [];
  for (const row of rows.slice(1)) {
    if (row.length === 1 && row[0] === '') continue;
    const resref = (row[resrefAt] ?? '').trim();
    if (!resref) continue;
    out.push({
      resref,
      sourceFile: sourceAt === -1 ? null : (row[sourceAt] ?? '').trim() || null,
      frames: framesAt === -1 ? null : Number(row[framesAt]),
      cycles: cyclesAt === -1 ? null : Number(row[cyclesAt]),
    });
  }
  return out;
}

/** Walk `root`, following symlinks with a realpath guard; index files by uppercased stem. */
function indexFiles(root) {
  const byStem = new Map();
  const duplicates = [];
  const seenDirs = new Set();
  const stats = { files: 0, symlinksFollowed: 0, symlinkLoopsSkipped: 0, unreadable: 0 };
  const walk = (dir) => {
    let real;
    try {
      real = realpathSync(dir);
    } catch {
      stats.unreadable++;
      return;
    }
    if (seenDirs.has(real)) {
      stats.symlinkLoopsSkipped++;
      return;
    }
    seenDirs.add(real);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      let info;
      try {
        info = lstatSync(full);
        if (info.isSymbolicLink()) stats.symlinksFollowed++;
        info = statSync(full); // follows the link
      } catch {
        stats.unreadable++;
        continue;
      }
      if (info.isDirectory()) {
        walk(full);
        continue;
      }
      if (!info.isFile()) continue;
      stats.files++;
      const stem = basename(entry.name, extname(entry.name)).toUpperCase();
      const list = byStem.get(stem);
      if (list) {
        list.push(full);
        duplicates.push({ stem, path: full });
      } else byStem.set(stem, [full]);
    }
  };
  walk(root);
  return { byStem, duplicates, stats };
}

/** Read only the header, never the body. */
function readHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(HEADER_BYTES);
    const read = readSync(fd, buf, 0, HEADER_BYTES, 0);
    return buf.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

function classify(buf) {
  if (buf.length < 8) return { kind: 'other', reason: `short file (${buf.length} bytes)` };
  const sig = buf.subarray(0, 4).toString('latin1');
  const version = buf.subarray(4, 8).toString('latin1');
  const versionOk = version === VERSION;
  if (sig === 'BAMC') {
    const uncompressed = buf.length >= 12 ? buf.readUInt32LE(8) : 0;
    return {
      kind: 'BAMC',
      compressed: true,
      versionOk,
      plausible: uncompressed > HEADER_BYTES,
      uncompressedBytes: uncompressed,
    };
  }
  if (sig === 'BAM ') {
    return { kind: 'BAM', compressed: false, versionOk, plausible: true };
  }
  const printable = [...buf.subarray(0, 8)]
    .map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.'))
    .join('');
  return { kind: 'other', reason: `first bytes ${JSON.stringify(printable)}` };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifestPath = resolve(args.manifest);
  const root = resolve(args.root);
  if (!statSync(root).isDirectory()) usage(`--root is not a directory: ${root}`);

  const rows = readManifest(manifestPath);
  const { byStem, duplicates, stats } = indexFiles(root);

  const results = [];
  for (const row of rows) {
    const stem = row.resref.toUpperCase();
    const candidates = byStem.get(stem) ?? [];
    const path = candidates[0] ?? null;
    if (!path) {
      results.push({ ...row, status: 'missing' });
      continue;
    }
    const info = classify(readHeader(path));
    const isBam = info.kind === 'BAM' || info.kind === 'BAMC';
    const diskExt = extname(path).toLowerCase();
    const manifestExt = row.sourceFile ? extname(row.sourceFile).toLowerCase() : null;
    const manifestLabelLies = isBam && Boolean(manifestExt) && manifestExt !== '.bam';
    const diskExtensionLies = isBam && diskExt !== '.bam';
    const headerOk = isBam && info.versionOk && info.plausible !== false;
    const requireBamcFailed = args.requireBamc && info.kind !== 'BAMC';
    results.push({
      ...row,
      status: headerOk && !requireBamcFailed ? 'ok' : 'failed',
      path,
      signature: info.kind,
      compressed: info.compressed ?? null,
      diskExtension: diskExt,
      manifestExtension: manifestExt,
      manifestLabelLies,
      diskExtensionLies,
      versionOk: info.versionOk ?? null,
      plausible: info.plausible ?? null,
      uncompressedBytes: info.uncompressedBytes ?? null,
      reason: info.reason ?? null,
      requireBamcFailed,
      candidates: candidates.length,
    });
  }

  const count = (predicate) => results.filter(predicate).length;
  const duplicateStems = [...new Set(duplicates.map((d) => d.stem))];
  const summary = {
    manifest: manifestPath,
    root,
    manifestRows: rows.length,
    filesScanned: stats.files,
    symlinksFollowed: stats.symlinksFollowed,
    symlinkLoopsSkipped: stats.symlinkLoopsSkipped,
    unreadableEntries: stats.unreadable,
    duplicateStems: duplicateStems.length,
    resolved: count((r) => r.status !== 'missing'),
    missing: count((r) => r.status === 'missing'),
    ok: count((r) => r.status === 'ok'),
    failed: count((r) => r.status === 'failed'),
    signatures: {
      BAMC: count((r) => r.signature === 'BAMC'),
      BAM: count((r) => r.signature === 'BAM'),
      other: count((r) => r.signature === 'other'),
    },
    manifestSaysBam: count((r) => r.manifestExtension === '.bam'),
    manifestLabelLies: count((r) => r.manifestLabelLies),
    diskExtensionMismatches: count((r) => r.diskExtensionLies),
    manifestExtensions: [...new Set(results.filter((r) => r.manifestExtension).map((r) => r.manifestExtension))].sort(),
    diskExtensions: [...new Set(results.filter((r) => r.diskExtension).map((r) => r.diskExtension))].sort(),
    versionMismatches: count((r) => r.versionOk === false),
    implausibleHeaders: count((r) => r.plausible === false),
    requireBamc: args.requireBamc,
  };

  if (args.json) {
    process.stdout.write(`${JSON.stringify({ summary, duplicates: duplicateStems, rows: results }, null, 2)}\n`);
  } else {
    const lines = [
      `manifest   ${summary.manifest}`,
      `root       ${summary.root}`,
      `rows       ${summary.manifestRows} (files scanned: ${summary.filesScanned}; symlinks followed: ${summary.symlinksFollowed}; duplicate stems: ${summary.duplicateStems}${summary.duplicateStems ? ', first candidate used, paths in --json' : ''})`,
      `resolved   ${summary.resolved}  missing ${summary.missing}`,
      `signatures BAMC ${summary.signatures.BAMC}  BAM ${summary.signatures.BAM}  other ${summary.signatures.other}`,
      `labels     manifest says .bam for ${summary.manifestSaysBam} of ${summary.manifestRows}; ${summary.manifestLabelLies} labels disagree with the signature`,
      `           manifest extensions: ${summary.manifestExtensions.join(', ') || 'none'} · disk extensions: ${summary.diskExtensions.join(', ') || 'none'} · disk mismatches ${summary.diskExtensionMismatches}`,
      `header     version mismatches ${summary.versionMismatches}, implausible ${summary.implausibleHeaders}`,
      `result     ${summary.ok} ok, ${summary.failed} failed, ${summary.missing} missing`,
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    const problems = results.filter((r) => r.status !== 'ok').slice(0, 20);
    if (problems.length) {
      process.stdout.write('\nfirst failures:\n');
      for (const r of problems) {
        const why = r.status === 'missing'
          ? 'no file with this stem'
          : r.reason ?? (r.requireBamcFailed ? `signature ${r.signature}, --require-bamc wants BAMC` : `header check failed`);
        process.stdout.write(`  ${r.resref.padEnd(10)} ${r.status.padEnd(8)} ${r.signature ?? '-'} ${why}\n`);
      }
      if (summary.failed + summary.missing > problems.length) {
        process.stdout.write(`  … ${summary.failed + summary.missing - problems.length} more (use --json)\n`);
      }
    }
  }

  process.exit(summary.missing === 0 && summary.failed === 0 ? 0 : 1);
}

try {
  main();
} catch (error) {
  process.stderr.write(`check-bam-signatures: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(2);
}
