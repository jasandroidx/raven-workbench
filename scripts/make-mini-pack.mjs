#!/usr/bin/env node
/**
 * Write the synthetic mini-pack to a directory.
 *
 *   node scripts/make-mini-pack.mjs [dir]
 *
 * Defaults to a fresh directory under the system temp dir. The pack is generated, never
 * committed: `tests/fixtures` style assets are produced at test time from the same module.
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeMiniPack } from './mini-pack.mjs';

const dir = process.argv[2] ?? (await mkdtemp(join(tmpdir(), 'raven-mini-pack-')));

const files = await writeMiniPack(dir);
const bytes = files.reduce((sum, file) => sum + file.bytes.length, 0);

console.log(`mini-pack: ${dir}`);
console.log(`files: ${files.length}, bytes: ${bytes}`);
for (const file of files) console.log(`  ${file.path} (${file.bytes.length} B)`);
