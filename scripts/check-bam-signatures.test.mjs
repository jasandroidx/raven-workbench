/**
 * Self-test for check-bam-signatures.mjs.
 *
 * The real BAMs are not in this repo, so the checker's only local proof is a
 * fixture tree: files whose names lie about their contents, a plain BAM, a
 * non-BAM, a manifest row with no file, a symlinked file, and a directory with
 * the write bit removed. Each case asserts the report and the exit code.
 *
 * The manifest-label case is the one that matters most: disk `.BAM` + manifest
 * `.tis` must report a label lie even though the disk extension is correct.
 *
 * Run: node --test scripts/check-bam-signatures.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'check-bam-signatures.mjs');

function bamc(uncompressed = 0x12c) {
  const buf = Buffer.alloc(16);
  buf.write('BAMC', 0, 'latin1');
  buf.write('V1  ', 4, 'latin1');
  buf.writeUInt32LE(uncompressed, 8);
  return buf;
}
function bam() {
  const buf = Buffer.alloc(16);
  buf.write('BAM ', 0, 'latin1');
  buf.write('V1  ', 4, 'latin1');
  return buf;
}
function fixture(files, rows) {
  const root = mkdtempSync(join(tmpdir(), 'bamcheck-'));
  const bams = join(root, 'bams');
  mkdirSync(bams);
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(bams, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  const manifest = join(root, 'manifest.csv');
  writeFileSync(manifest, ['resref,source_file,frames,cycles', ...rows].join('\n') + '\n');
  return { root, bams, manifest };
}
function run(args) {
  const out = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}
function tree(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => `${e.parentPath ?? e.path}/${e.name}:${e.isFile() ? statSync(join(e.parentPath ?? e.path, e.name)).size : 'dir'}`)
    .sort();
}

test('classifies BAMC, BAM and other, and separates manifest lies from disk extensions', () => {
  const { root, bams, manifest } = fixture(
    {
      'MSNKG1.tis': bamc(),
      'sub/AATAQAH.BAM': bam(),
      'GOOD2.tis': bamc(64),
      'BAD1.bam': Buffer.from('NOPEjunkjunkjunk'),
    },
    [
      'MSNKG1,MSNKG1.tis,945,54',
      'AATAQAH,AATAQAH.tis,12,8',
      'GOOD2,GOOD2.tis,3,1',
      'BAD1,BAD1.tis,4,2',
    ],
  );
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 1, 'a non-BAM file must fail the check');
    assert.match(stdout, /signatures BAMC 2 {2}BAM 1 {2}other 1/);
    assert.match(stdout, /3 labels disagree with the signature/);
    assert.match(stdout, /manifest says \.bam for 0 of 4/);
    assert.match(stdout, /disk mismatches 2/);
    assert.match(stdout, /3 ok, 1 failed, 0 missing/);
    assert.match(stdout, /BAD1\s+failed\s+other/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('reports a manifest row with no matching file as missing, in the result line', () => {
  const { root, bams, manifest } = fixture({ 'MSNKG1.tis': bamc() }, ['MSNKG1,MSNKG1.tis,945,54', 'MISSING,MISSING.tis,1,1']);
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 1);
    assert.match(stdout, /resolved {3}1 {2}missing 1/);
    assert.match(stdout, /1 ok, 0 failed, 1 missing/);
    assert.match(stdout, /MISSING\s+missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('catches a manifest label that lies while the disk extension is correct', () => {
  const { root, bams, manifest } = fixture({ 'MSNKG1.BAM': bamc() }, ['MSNKG1,MSNKG1.tis,945,54']);
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 0, stdout);
    assert.match(stdout, /1 labels disagree with the signature/);
    assert.match(stdout, /disk mismatches 0/);
    assert.match(stdout, /manifest extensions: .tis/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('follows a symlinked BAM instead of reporting it missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'bamcheck-'));
  try {
    const outside = join(root, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'MSNKG1.BAM'), bamc());
    const bams = join(root, 'bams');
    mkdirSync(bams);
    symlinkSync(join(outside, 'MSNKG1.BAM'), join(bams, 'MSNKG1.BAM'));
    const manifest = join(root, 'manifest.csv');
    writeFileSync(manifest, 'resref,source_file,frames,cycles\nMSNKG1,MSNKG1.tis,945,54\n');
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 0, stdout);
    assert.match(stdout, /symlinks followed: 1/);
    assert.match(stdout, /1 ok, 0 failed, 0 missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--require-bamc rejects a valid uncompressed BAM and says why', () => {
  const { root, bams, manifest } = fixture({ 'PLAIN.BAM': bam(), 'PACKED.tis': bamc() }, [
    'PLAIN,PLAIN.tis,10,2',
    'PACKED,PACKED.tis,10,2',
  ]);
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams, '--require-bamc']);
    assert.equal(status, 1);
    assert.match(stdout, /1 ok, 1 failed, 0 missing/);
    assert.match(stdout, /PLAIN\s+failed\s+BAM signature BAM, --require-bamc wants BAMC/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('is read-only: passing over a write-protected tree changes nothing', () => {
  const { root, bams, manifest } = fixture({ 'MSNKG1.tis': bamc(), 'AATAQAH.BAM': bam() }, [
    'MSNKG1,MSNKG1.tis,945,54',
    'AATAQAH,AATAQAH.tis,12,8',
  ]);
  const before = tree(bams);
  chmodSync(bams, 0o555);
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 0, stdout);
    assert.deepEqual(tree(bams), before);
  } finally {
    chmodSync(bams, 0o755);
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a file that is not a manifest', () => {
  const root = mkdtempSync(join(tmpdir(), 'bamcheck-'));
  try {
    const manifest = join(root, 'not-a-manifest.csv');
    writeFileSync(manifest, 'png,resource,kind\nx.png,X,item\n');
    const { status, stderr } = run(['--manifest', manifest, '--root', root]);
    assert.equal(status, 2);
    assert.match(stderr, /no resref column/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a bare resref in source_file claims no extension, so it is not a lie', () => {
  const { root, bams, manifest } = fixture({ 'MSNKG1.BAM': bamc() }, ['MSNKG1,MSNKG1,945,54']);
  try {
    const { status, stdout } = run(['--manifest', manifest, '--root', bams]);
    assert.equal(status, 0, stdout);
    assert.match(stdout, /0 labels disagree with the signature/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('--help exits 0 and prints usage to stdout', () => {
  const { status, stdout } = run(['--help']);
  assert.equal(status, 0);
  assert.match(stdout, /usage:/);
});
