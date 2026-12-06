/**
 * Smoke test for scripts/serve-dist.mjs.
 *
 * Requires `npm run build` first: it serves the real dist/ and spawns the real script on
 * an ephemeral port. The pack folders are temporary, so the test never reads the user's
 * Downloads folder and never serves pack bytes.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync, gunzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const script = path.join(root, 'scripts', 'serve-dist.mjs');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function request(port, requestPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path: requestPath, method, headers, agent: false },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

async function startServer(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [script], {
    cwd: root,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      // The tests must never read the real card or a user folder through a leftover env.
      RAVEN_CARD_DIR: '',
      RAVEN_PACK_DIR: '',
      RAVEN_ICON_DIR: '',
      RAVEN_BAM_DIRS: '',
      RAVEN_WAV_DIRS: '',
      RAVEN_FRAME_DIRS: '',
      RAVEN_SPL_DIRS: '',
      ...env,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const res = await request(port, '/health');
      if (res.status === 200 || res.status === 503) return { port, child };
    } catch {
      // Not listening yet.
    }
    await delay(100);
  }

  child.kill('SIGTERM');
  throw new Error(`server did not start (exit ${child.exitCode}): ${stderr}`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), delay(3000)]);
  if (child.exitCode === null) {
    child.kill('SIGKILL');
    await once(child, 'exit');
  }
}

async function makePack() {
  const pack = await mkdtemp(path.join(tmpdir(), 'raven-pack-'));
  for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
    await writeFile(path.join(pack, name), '');
  }
  await mkdir(path.join(pack, 'icons'));
  await writeFile(path.join(pack, 'icons', 'manifest.csv'), '');
  return pack;
}

/** A BAMC file: signature, version, uncompressed size, then a zlib-compressed BAM header. */
function bamcFile(frames, cycles) {
  const inner = bamHeader(frames, cycles, 'V1  ');
  const head = Buffer.alloc(12);
  head.write('BAMC', 0, 'latin1');
  head.write('V1  ', 4, 'latin1');
  head.writeUInt32LE(inner.length, 8);
  return Buffer.concat([head, deflateSync(inner)]);
}

/** A tiny BAM V1 header: signature, version, frame count, cycle count, then padding. */
function bamHeader(frames, cycles, version = 'V1  ') {
  const head = Buffer.alloc(24);
  head.write('BAM ', 0, 'latin1');
  head.write(version, 4, 'latin1');
  head.writeUInt16LE(frames, 8);
  head.writeUInt16LE(cycles, 10);
  return head;
}

/** A card-shaped fixture: pack CSVs, icon frames, one real BAM, one impostor, two wavs. */
async function makeCard() {
  const base = await mkdtemp(path.join(tmpdir(), 'raven-card-'));
  const pack = path.join(base, 'baldur-pack');
  await mkdir(pack, { recursive: true });
  for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
    await writeFile(path.join(pack, name), 'a,b\n1,2\n');
  }
  await mkdir(path.join(pack, 'icons'), { recursive: true });
  await writeFile(path.join(pack, 'icons', 'manifest.csv'), 'file,png\nA.bam,icons/items/A_f0.png\n');

  const icons = path.join(base, 'icons');
  await mkdir(path.join(icons, 'creatures'), { recursive: true });
  await writeFile(path.join(icons, 'manifest.csv'), 'file,png\nA.bam,icons/items/A_f0.png\n');
  await writeFile(path.join(icons, 'creatures', 'ABATG1E_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await writeFile(path.join(icons, 'creatures', 'ABATG1E_f1.png'), Buffer.alloc(200, 0x89));
  await writeFile(path.join(icons, 'creatures', 'ABATG1E_f2.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const bams = path.join(base, 'bams');
  await mkdir(bams, { recursive: true });
  await writeFile(path.join(bams, 'real.BAM'), bamHeader(3, 1));
  await writeFile(path.join(bams, 'v2.bam'), bamHeader(9, 2, 'V2  '));
  // The whole card is BAMC; a listing that only reads plain BAM headers hides it.
  await writeFile(path.join(bams, 'packed.bam'), bamcFile(4, 2));
  const impostor = Buffer.from('WED V1.3 not a bam at all');
  await writeFile(path.join(bams, 'tiles.bam'), impostor);

  const wavs = path.join(base, 'wavs');
  await mkdir(wavs, { recursive: true });
  await writeFile(path.join(wavs, 'cue.wav'), Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(40)]));
  await writeFile(path.join(wavs, 'voice.wav'), Buffer.concat([Buffer.from('WAVC'), Buffer.alloc(40)]));
  await writeFile(path.join(wavs, 'clip.wavc'), Buffer.concat([Buffer.from('WAVC'), Buffer.alloc(40)]));
  return { base, pack, icons, bams, wavs };
}

/**
 * A card-shaped tree: `bg2/baldur-pack` plus the game folders the server auto-detects under
 * a card root. Used to prove a mounted card wins over the fallback pack on this machine.
 */
async function makeCardTree() {
  const base = await mkdtemp(path.join(tmpdir(), 'raven-cardroot-'));
  const cardRoot = path.join(base, 'bg2');
  const pack = path.join(cardRoot, 'baldur-pack');
  await mkdir(pack, { recursive: true });
  for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
    await writeFile(path.join(pack, name), 'a,b\n1,2\n');
  }
  await mkdir(path.join(pack, 'icons'), { recursive: true });
  await writeFile(path.join(pack, 'icons', 'manifest.csv'), 'file,png\n');
  const override = path.join(cardRoot, 'game', 'override');
  await mkdir(override, { recursive: true });
  await writeFile(path.join(override, 'fromcard.BAM'), bamHeader(2, 1));
  await writeFile(
    path.join(override, 'fromcard.SPL'),
    Buffer.concat([Buffer.from('SPL V1  '), Buffer.alloc(106)]),
  );
  const voices = path.join(cardRoot, 'game', 'override-soa-backup');
  await mkdir(voices, { recursive: true });
  await writeFile(path.join(voices, 'fromcard.wav'), Buffer.concat([Buffer.from('WAVC'), Buffer.alloc(40)]));

  // Creature frames live as `<stem>_f<frame>.png` sets. The same stem is split across CD
  // folders, and the server must keep the copy with the most frames.
  const cd3 = path.join(cardRoot, 'icons', 'creatures-cd3');
  await mkdir(cd3, { recursive: true });
  await writeFile(path.join(cd3, 'ABATG1_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  // Frame 0 is a 1x1 placeholder; the gallery must pick this filled frame instead.
  await writeFile(path.join(cd3, 'ABATG1_f1.png'), Buffer.alloc(200, 0x89));
  await writeFile(path.join(cd3, 'ABATG1_f2.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const creatures = path.join(cardRoot, 'icons', 'creatures');
  await mkdir(creatures, { recursive: true });
  await writeFile(path.join(creatures, 'ABATG1_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await writeFile(path.join(creatures, 'ACOWG1E_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return { base, cardRoot };
}

if (!existsSync(path.join(dist, 'index.html'))) {
  test('serve-dist smoke test', { skip: 'run `npm run build` first' }, () => {});
} else {
  describe('serve-dist', () => {
    let present;
    let missing;
    let presentPack;
    let emptyPack;
    let card;
    let cardServer;
    let cardTree;
    let cardRootServer;
    // A card of its own, mutated by the "the card changed" tests so the fixtures the other
    // tests read keep their shape.
    let world;
    let worldServer;
    let limitServer;
    let jsPath;
    let wasmPath;

    before(async () => {
      const index = await readFile(path.join(dist, 'index.html'), 'utf8');
      jsPath = index.match(/\/assets\/index-[^"]+\.js/)?.[0];
      const wasm = (await readdir(path.join(dist, 'assets'))).find((name) => name.endsWith('.wasm'));
      assert.ok(jsPath, 'index.html references the built JS');
      assert.ok(wasm, 'dist/assets contains the wasm worker');
      wasmPath = `/assets/${wasm}`;

      presentPack = await makePack();
      emptyPack = await mkdtemp(path.join(tmpdir(), 'raven-empty-'));
      card = await makeCard();
      cardTree = await makeCardTree();
      world = await makeCard();
      // Frames and spells in folders of their own, outside the icon root: the server must both
      // index them and be allowed to serve them, or /api/library advertises 403s.
      world.frames = path.join(world.base, 'frames-outside');
      await mkdir(world.frames, { recursive: true });
      await writeFile(path.join(world.frames, 'ABATG1E_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      await writeFile(path.join(world.frames, 'ABATG1E_f1.png'), Buffer.alloc(200, 0x89));
      await writeFile(path.join(world.frames, 'ABATG1E_f2.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      world.spls = path.join(world.base, 'spls-outside');
      await mkdir(world.spls, { recursive: true });
      await writeFile(
        path.join(world.spls, 'zzz.spl'),
        Buffer.concat([Buffer.from('SPL V1  '), Buffer.alloc(106)]),
      );

      present = await startServer({ RAVEN_PACK_DIR: presentPack });
      try {
        missing = await startServer({ RAVEN_PACK_DIR: emptyPack });
        cardServer = await startServer({
          RAVEN_PACK_DIR: card.pack,
          RAVEN_ICON_DIR: card.icons,
          RAVEN_BAM_DIRS: card.bams,
          RAVEN_WAV_DIRS: card.wavs,
          RAVEN_FRAME_DIRS: path.join(card.icons, 'creatures'),
        });
        // A mounted card, with a different fallback pack configured on purpose: the card's
        // own baldur-pack and game folders must win.
        cardRootServer = await startServer({
          RAVEN_CARD_DIR: cardTree.cardRoot,
          RAVEN_PACK_DIR: presentPack,
        });
                  worldServer = await startServer({
            RAVEN_PACK_DIR: world.pack,
            RAVEN_ICON_DIR: world.icons,
            RAVEN_BAM_DIRS: world.bams,
            RAVEN_WAV_DIRS: world.wavs,
            RAVEN_FRAME_DIRS: world.frames,
            RAVEN_SPL_DIRS: world.spls,
          });
          // More than one row per list, one row allowed: every list must say it was cut.
          limitServer = await startServer({
            RAVEN_PACK_DIR: world.pack,
            RAVEN_ICON_DIR: world.icons,
            RAVEN_BAM_DIRS: [world.bams, path.join(cardTree.cardRoot, 'game', 'override')].join(':'),
            RAVEN_WAV_DIRS: [
              world.wavs,
              path.join(cardTree.cardRoot, 'game', 'override-soa-backup'),
            ].join(':'),
            RAVEN_SPL_DIRS: [world.spls, path.join(cardTree.cardRoot, 'game', 'override')].join(':'),
            RAVEN_FRAME_DIRS: [
              world.frames,
              path.join(cardTree.cardRoot, 'icons', 'creatures-cd3'),
            ].join(':'),
            RAVEN_LIST_LIMIT: '1',
          });
      } catch (error) {
        await Promise.all([
          stopServer(present.child),
          stopServer(missing?.child),
          stopServer(cardServer?.child),
          stopServer(cardRootServer?.child),
          stopServer(worldServer?.child),
          stopServer(limitServer?.child),
        ]);
        throw error;
      }
    });

    after(async () => {
      await Promise.all([
        stopServer(present?.child),
        stopServer(missing?.child),
        stopServer(cardServer?.child),
        stopServer(cardRootServer?.child),
        stopServer(worldServer?.child),
        stopServer(limitServer?.child),
      ]);
      await Promise.all([
        presentPack ? rm(presentPack, { recursive: true, force: true }) : null,
        emptyPack ? rm(emptyPack, { recursive: true, force: true }) : null,
        card ? rm(card.base, { recursive: true, force: true }) : null,
        cardTree ? rm(cardTree.base, { recursive: true, force: true }) : null,
        world ? rm(world.base, { recursive: true, force: true }) : null,
      ]);
    });

    test('root serves the built index', async () => {
      const res = await request(present.port, '/');
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.match(res.body.toString(), /<title>Raven Workbench/);
    });

    test('health reports the build, readiness and filename check', async () => {
      const res = await request(present.port, '/health');
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /application\/json/);
      const health = JSON.parse(res.body.toString());
      assert.match(health.build, /^[0-9a-f]{12}$/);
      assert.equal(health.status, 'ok');
      assert.equal(health.ready, true);
      assert.equal(health.pack.present, true);
      assert.equal(health.pack.checked, 'filenames');
    });

    test('health trailing slash is the same JSON', async () => {
      const res = await request(present.port, '/health/');
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /application\/json/);
      assert.equal(JSON.parse(res.body.toString()).ready, true);
    });

    test('missing pack is degraded and not ready', async () => {
      const res = await request(missing.port, '/health');
      assert.equal(res.status, 200);
      const health = JSON.parse(res.body.toString());
      assert.equal(health.status, 'degraded');
      assert.equal(health.ready, false);
      assert.equal(health.pack.present, false);
      assert.ok(health.pack.missing.length >= 3);
    });

    test('a mounted card takes precedence over the fallback pack', async () => {
      const res = await request(cardRootServer.port, '/api/library');
      assert.equal(res.status, 200);
      const data = JSON.parse(res.body.toString());
      // The card's own baldur-pack and game folders win, even though RAVEN_PACK_DIR points
      // at another complete pack on this machine.
      assert.equal(data.pack.label, 'baldur-pack');
      assert.deepEqual(data.bams.map((bam) => bam.name), ['fromcard.BAM']);
      assert.deepEqual(data.wavs.map((wav) => wav.name), ['fromcard.wav']);
      assert.equal(data.counts.bams, 1);
      assert.equal(data.counts.wavs, 1);
      assert.equal(data.counts.spls, 1);
      assert.equal(data.spls[0].name, 'fromcard.SPL');
    });

    test('a card that mounts after the service started is found without a restart', async () => {
      const base = await mkdtemp(path.join(tmpdir(), 'raven-late-'));
      const lateRoot = path.join(base, 'bg2');
      const fallback = await makePack();
      // The unit starts at boot, so the card may mount after the first scan.
      const server = await startServer({ RAVEN_CARD_DIR: lateRoot, RAVEN_PACK_DIR: fallback });
      try {
        const before = JSON.parse((await request(server.port, '/api/library')).body.toString());
        assert.notEqual(before.pack?.label, 'baldur-pack');

        const pack = path.join(lateRoot, 'baldur-pack');
        await mkdir(pack, { recursive: true });
        for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
          await writeFile(path.join(pack, name), 'a,b\n1,2\n');
        }
        await mkdir(path.join(pack, 'icons'), { recursive: true });
        await writeFile(path.join(pack, 'icons', 'manifest.csv'), 'file,png\nA.bam,a_f0.png\n');
        const override = path.join(lateRoot, 'game', 'override');
        await mkdir(override, { recursive: true });
        await writeFile(path.join(override, 'late.BAM'), bamHeader(2, 1));

        let after = null;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          after = JSON.parse((await request(server.port, '/api/library')).body.toString());
          if (after.pack?.label === 'baldur-pack') break;
          await delay(100);
        }
        assert.equal(after.pack.label, 'baldur-pack');
        assert.deepEqual(after.bams.map((bam) => bam.name), ['late.BAM']);
        assert.equal(after.counts.icons, 1);
        const health = JSON.parse((await request(server.port, '/health')).body.toString());
        assert.equal(health.pack.present, true);
        assert.equal(health.ready, true);

        // Eject and remount at the same path: degraded while it is gone, back with no restart.
        await rename(lateRoot, `${lateRoot}.off`);
        let gone = null;
        for (let attempt = 0; attempt < 40; attempt += 1) {
          gone = JSON.parse((await request(server.port, '/api/library')).body.toString());
          if (gone.pack === null) break;
          await delay(100);
        }
        assert.equal(gone.pack, null);
        assert.deepEqual(gone.bams, []);
        const goneHealth = JSON.parse((await request(server.port, '/health')).body.toString());
        assert.equal(goneHealth.pack.present, false);
        assert.equal(goneHealth.ready, false);

        await rename(`${lateRoot}.off`, lateRoot);
        let back = null;
        for (let attempt = 0; attempt < 40; attempt += 1) {
          back = JSON.parse((await request(server.port, '/api/library')).body.toString());
          if (back.pack?.label === 'baldur-pack') break;
          await delay(100);
        }
        assert.equal(back.pack.label, 'baldur-pack');
        assert.deepEqual(back.bams.map((bam) => bam.name), ['late.BAM']);
      } finally {
        await stopServer(server.child);
        await rm(base, { recursive: true, force: true });
        await rm(fallback, { recursive: true, force: true });
      }
    });

    test('a pack without its own icon manifest uses the card-wide one', async () => {
      const pack = await makePack();
      await rm(path.join(pack, 'icons', 'manifest.csv'));
      const cardWide = await makeCard();
      const server = await startServer({
        RAVEN_PACK_DIR: pack,
        RAVEN_ICON_DIR: cardWide.icons,
      });
      try {
        const library = JSON.parse((await request(server.port, '/api/library')).body.toString());
        const advertised = new URL(
          library.pack.files.icons,
          'http://card.invalid',
        ).searchParams.get('path');
        assert.equal(advertised, path.join(cardWide.icons, 'manifest.csv'));
        assert.equal(library.counts.icons, 1);
        assert.equal((await request(server.port, library.pack.files.icons)).status, 200);
      } finally {
        await stopServer(server.child);
        await rm(pack, { recursive: true, force: true });
        await rm(cardWide.base, { recursive: true, force: true });
      }
    });

    test('the icon count is the manifest the pack advertises', async () => {
      const library = JSON.parse((await request(cardServer.port, '/api/library')).body.toString());
      const manifest = await request(cardServer.port, library.pack.files.icons);
      assert.equal(manifest.status, 200);
      const rows = manifest.body.toString().trim().split(/\r?\n/).length - 1;
      assert.equal(library.counts.icons, rows);
      // The same file is what Browse imports, so the number cannot describe another manifest.
      const advertised = new URL(library.pack.files.icons, 'http://card.invalid').searchParams.get(
        'path',
      );
      assert.match(advertised ?? '', /icons[\\/]manifest\.csv$/);
    });

    test('the card frame sets are indexed with the richest copy and served in order', async () => {
      const list = await request(cardRootServer.port, '/api/frames');
      assert.equal(list.status, 200);
      const data = JSON.parse(list.body.toString());
      assert.equal(data.counts.sets, 2);
      assert.equal(data.counts.frames, 4);
      const set = data.sets.find((entry) => entry.stem === 'ABATG1');
      assert.deepEqual(set, {
        stem: 'ABATG1',
        frames: 3,
        dir: 'creatures-cd3',
        thumb: set.thumb,
      });
      assert.match(set.thumb, /^\/api\/thumb\?set=ABATG1$/);
      const thumbnail = await request(cardRootServer.port, set.thumb);
      assert.equal(thumbnail.status, 302);
      assert.match(decodeURIComponent(thumbnail.headers.location), /ABATG1_f1\.png$/);
      assert.equal((await request(cardRootServer.port, thumbnail.headers.location)).status, 200);
      assert.equal((await request(cardRootServer.port, '/api/thumb?set=NOPE')).status, 404);

      const detail = JSON.parse(
        (await request(cardRootServer.port, '/api/frames?set=abatg1')).body.toString(),
      );
      assert.equal(detail.stem, 'ABATG1');
      assert.deepEqual(detail.frames.map((frame) => frame.index), [0, 1, 2]);
      assert.ok(detail.frames.every((frame) => /ABATG1_f\d\.png/.test(frame.name)));
      const filled = JSON.parse(
        (await request(cardRootServer.port, '/api/frames?set=ABATG1&filled=1')).body.toString(),
      );
      assert.deepEqual(filled.frames.map((frame) => frame.index), [1]);
      assert.equal(filled.frames[0].name, 'ABATG1_f1.png');
      assert.equal(
        (await request(cardRootServer.port, '/api/frames?set=ACOWG1E&filled=1')).status,
        404,
      );
      assert.equal((await request(cardRootServer.port, '/api/frames?set=NOPE')).status, 404);

      // The same number under the same name in the other answer, not a recursive PNG count.
      const library = JSON.parse(
        (await request(cardRootServer.port, '/api/library')).body.toString(),
      );
      assert.equal(library.counts.frames, data.counts.frames);
    });

    // The index holds a Map, and JSON writes a Map as `{}`. Start the same directory twice so
    // the second server answers from the cache the first one wrote, not from a fresh scan.
    test('a restored index cache still resolves a frame stem', async () => {
      const base = await mkdtemp(path.join(tmpdir(), 'raven-cache-'));
      const pack = path.join(base, 'baldur-pack');
      await mkdir(path.join(pack, 'icons'), { recursive: true });
      for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
        await writeFile(path.join(pack, name), '');
      }
      await writeFile(path.join(pack, 'icons', 'manifest.csv'), '');
      const frames = path.join(base, 'frames');
      await mkdir(frames, { recursive: true });
      await writeFile(path.join(frames, 'CACHET1_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      await writeFile(path.join(frames, 'CACHET1_f1.png'), Buffer.alloc(200, 0x89));
      const cachePath = path.join(base, '.raven-index.json');
      const env = { RAVEN_PACK_DIR: pack, RAVEN_FRAME_DIRS: frames };
      const first = await startServer(env);
      let second;
      let third;
      try {
        assert.equal((await request(first.port, '/api/frames?set=CACHET1')).status, 200);
        for (let attempt = 0; attempt < 60 && !existsSync(cachePath); attempt += 1) await delay(100);
        assert.ok(existsSync(cachePath), 'the index was written beside the pack');
        const saved = JSON.parse(await readFile(cachePath, 'utf8'));
        assert.ok(Array.isArray(saved.index.frames.byStem), 'byStem is saved as entries');
        await stopServer(first.child);

        second = await startServer(env);
        const thumb = await request(second.port, '/api/thumb?set=CACHET1');
        assert.equal(thumb.status, 302, 'a restored cache answers a thumbnail');
        assert.match(decodeURIComponent(thumb.headers.location), /CACHET1_f1\.png$/);
        // The redirect is only useful if the bytes come back: a stale asset jail answered this
        // with 403 while the listing and the thumbnail looked healthy.
        const image = await request(second.port, thumb.headers.location);
        assert.equal(image.status, 200, 'the restored index serves the frame it points at');
        assert.match(image.headers['content-type'] ?? '', /^image\/png/);
        const detail = await request(second.port, '/api/frames?set=CACHET1&filled=1');
        assert.equal(detail.status, 200);
        assert.deepEqual(
          JSON.parse(detail.body.toString()).frames.map((frame) => frame.index),
          [1],
        );
        await stopServer(second.child);

        // A cache written before the format fix stored `byStem` as `{}`; restoring that served
        // 500s for every stem. The server must reject it and rescan instead.
        saved.index.frames.byStem = {};
        await writeFile(cachePath, JSON.stringify(saved));
        third = await startServer(env);
        const legacyThumb = await request(third.port, '/api/thumb?set=CACHET1');
        assert.equal(legacyThumb.status, 302, 'a legacy cache is rescanned, not restored');
        assert.equal((await request(third.port, legacyThumb.headers.location)).status, 200);
      } finally {
        await stopServer(first.child);
        await stopServer(second?.child);
        await stopServer(third?.child);
        await rm(base, { recursive: true, force: true });
      }
    });

    // The unit starts before a removable card mounts. A card that arrives later must serve its
    // own files without a restart, including when its index is restored from the cache.
    test('a card mounted after startup serves its files from its own roots', async () => {
      const base = await mkdtemp(path.join(tmpdir(), 'raven-hotcard-'));
      const cardPath = path.join(base, 'bg2');
      const fallback = await makePack();
      const frame = path.join(cardPath, 'icons', 'creatures', 'HOTCARD_f1.png');

      // Prime a card cache beside the card, then hide the card so the server starts without it.
      const first = await startServer({ RAVEN_CARD_DIR: cardPath, RAVEN_PACK_DIR: fallback });
      try {
        const pack = path.join(cardPath, 'baldur-pack');
        await mkdir(pack, { recursive: true });
        for (const name of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
          await writeFile(path.join(pack, name), 'a,b\n1,2\n');
        }
        await mkdir(path.join(pack, 'icons'), { recursive: true });
        await writeFile(path.join(pack, 'icons', 'manifest.csv'), 'file,png\n');
        await mkdir(path.dirname(frame), { recursive: true });
        await writeFile(
          path.join(path.dirname(frame), 'HOTCARD_f0.png'),
          Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        );
        await writeFile(frame, Buffer.alloc(200, 0x89));
        const override = path.join(cardPath, 'game', 'override');
        await mkdir(override, { recursive: true });
        await writeFile(path.join(override, 'fromcard.BAM'), bamHeader(2, 1));

        let primed = false;
        for (let attempt = 0; attempt < 40 && !primed; attempt += 1) {
          primed = (await request(first.port, '/api/frames?set=HOTCARD')).status === 200;
          if (!primed) await delay(250);
        }
        assert.ok(primed, 'the priming server indexed the card');
        for (let attempt = 0; attempt < 60; attempt += 1) {
          if (existsSync(path.join(cardPath, '.raven-index.json'))) break;
          await delay(100);
        }
        assert.ok(existsSync(path.join(cardPath, '.raven-index.json')), 'the card cache was written');
      } finally {
        await stopServer(first.child);
      }

      const hidden = path.join(base, 'bg2-hidden');
      await rename(cardPath, hidden);
      const second = await startServer({ RAVEN_CARD_DIR: cardPath, RAVEN_PACK_DIR: fallback });
      try {
        assert.equal((await request(second.port, '/api/frames?set=HOTCARD')).status, 404);
        await rename(hidden, cardPath);
        let mounted = false;
        for (let attempt = 0; attempt < 40 && !mounted; attempt += 1) {
          const res = await request(second.port, '/api/library');
          if (res.status === 200) {
            const library = JSON.parse(res.body.toString());
            mounted = library.bams.some((bam) => bam.name === 'fromcard.BAM');
          }
          if (!mounted) await delay(250);
        }
        assert.ok(mounted, 'the mounted card reaches the listing');
        const image = await request(second.port, `/api/file?path=${encodeURIComponent(frame)}`);
        assert.equal(image.status, 200, 'the card is inside the asset jail without a restart');
        assert.match(image.headers['content-type'] ?? '', /^image\/png/);
      } finally {
        await stopServer(second.child);
        await rm(base, { recursive: true, force: true });
      }
    });

    test('the three endpoints describe one card, and every url it advertises answers', async () => {
      const library = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      const frames = JSON.parse((await request(worldServer.port, '/api/frames')).body.toString());
      const health = JSON.parse((await request(worldServer.port, '/health')).body.toString());

      // One meaning for frames, in every answer that reports one.
      assert.equal(library.counts.frames, frames.counts.frames);
      assert.equal(health.library.frames, frames.counts.frames);
      assert.equal(health.library.bams, library.counts.bams);
      assert.equal(health.pack.present, true);
      assert.equal(library.pack.label, 'baldur-pack');

      // What is advertised must be servable: the pack CSV, a BAM, a wav, a whole frame set.
      const advertised = [
        library.pack.files.creature,
        library.bams.find((entry) => entry.name === 'real.BAM').url,
        library.wavs.find((entry) => entry.name === 'cue.wav').url,
        // Roots configured on their own, not merely folders inside an icon root.
        library.spls[0].url,
      ];
      const set = frames.sets.find((entry) => entry.stem === 'ABATG1E');
      const thumbnail = await request(worldServer.port, set.thumb);
      assert.equal(thumbnail.status, 302);
      advertised.push(thumbnail.headers.location);
      const detail = JSON.parse(
        (await request(worldServer.port, `/api/frames?set=${set.stem}`)).body.toString(),
      );
      advertised.push(...detail.frames.map((frame) => frame.url));
      for (const url of advertised) {
        assert.equal((await request(worldServer.port, url)).status, 200, url);
      }
    });

    test('a file removed from the card leaves every answer at once, with no restart', async () => {
      const before = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      const gone = before.bams.find((entry) => entry.name === 'real.BAM');
      assert.ok(gone, 'fixture holds real.BAM');
      await rm(path.join(world.bams, 'real.BAM'));

      const library = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      const health = JSON.parse((await request(worldServer.port, '/health')).body.toString());
      assert.equal(library.counts.bams, before.counts.bams - 1);
      assert.equal(library.bams.some((entry) => entry.name === 'real.BAM'), false);
      assert.equal(health.library.bams, library.counts.bams);
      // The url the previous answer advertised is not kept alive by a cached listing.
      assert.equal((await request(worldServer.port, gone.url)).status, 404);

      await writeFile(path.join(world.bams, 'real.BAM'), bamHeader(3, 1));
      const restored = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      assert.equal(restored.counts.bams, before.counts.bams);
      assert.equal((await request(worldServer.port, gone.url)).status, 200);
    });

    test('losing the pack degrades health and empties the library together', async () => {
      const csv = path.join(world.pack, 'manifest-cd2.csv');
      const original = await readFile(csv);
      await rm(csv);

      const health = JSON.parse((await request(worldServer.port, '/health')).body.toString());
      const library = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      // The pair that used to disagree: health said "no pack" while the library offered one.
      assert.equal(health.pack.present, false);
      assert.equal(health.status, 'degraded');
      assert.equal(health.ready, false);
      assert.equal(library.pack, null);
      assert.ok(health.pack.missing.some((entry) => /manifest-cd2/.test(entry)));

      await writeFile(csv, original);
      const again = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      const back = JSON.parse((await request(worldServer.port, '/health')).body.toString());
      assert.equal(again.pack.label, 'baldur-pack');
      assert.equal(back.pack.present, true);
      assert.equal(back.ready, true);
    });

    test('a frame set added to the card moves both counts together', async () => {
      const framesDir = world.frames;
      const before = JSON.parse((await request(worldServer.port, '/api/frames')).body.toString());

      await writeFile(path.join(framesDir, 'ZZNEWG1_f0.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const frames = JSON.parse((await request(worldServer.port, '/api/frames')).body.toString());
      const library = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      assert.equal(frames.counts.sets, before.counts.sets + 1);
      assert.equal(frames.counts.frames, before.counts.frames + 1);
      assert.equal(library.counts.frames, frames.counts.frames);

      await rm(path.join(framesDir, 'ZZNEWG1_f0.png'));
      const after = JSON.parse((await request(worldServer.port, '/api/frames')).body.toString());
      assert.deepEqual(after.counts, before.counts);
    });

    test('a manifest rewritten in place is re-read, not assumed unchanged', async () => {
      // The pack's own manifest is the one /api/library advertises and counts.
      const manifest = path.join(world.pack, 'icons', 'manifest.csv');
      const original = await readFile(manifest, 'utf8');
      const counts = async () =>
        JSON.parse((await request(worldServer.port, '/api/library')).body.toString()).counts;
      const before = await counts();

      // Writing a file leaves its directory's mtime alone, so a signature of directories only
      // would call this no change and keep reporting the old row count.
      await writeFile(manifest, 'file,png\nA.bam,a_f0.png\nB.bam,b_f0.png\n');
      const after = await counts();
      assert.equal(after.icons, before.icons + 1);
      assert.equal((await counts()).frames, before.frames);

      await writeFile(manifest, original);
      assert.equal((await counts()).icons, before.icons);
    });

    test('a count larger than its list says it was truncated', async () => {
      const data = JSON.parse((await request(worldServer.port, '/api/library')).body.toString());
      assert.deepEqual(data.truncated, { bams: false, wavs: false, spls: false });
      for (const list of ['bams', 'wavs', 'spls']) {
        assert.equal(data[list].length, data.counts[list], list);
      }
    });

    test('a listing longer than its cap says how much it left out', async () => {
      const library = JSON.parse((await request(limitServer.port, '/api/library')).body.toString());
      assert.deepEqual(library.truncated, { bams: true, wavs: true, spls: true });
      for (const list of ['bams', 'wavs', 'spls']) {
        assert.equal(library[list].length, 1, list);
        assert.ok(library.counts[list] > library[list].length, list);
      }
      const frames = JSON.parse((await request(limitServer.port, '/api/frames')).body.toString());
      assert.deepEqual(frames.truncated, { sets: true });
      assert.equal(frames.sets.length, 1);
      assert.ok(frames.counts.sets > frames.sets.length);
      // The cap is on the index listing, not on the set a visitor opened.
      const detail = JSON.parse(
        (await request(limitServer.port, '/api/frames?set=ABATG1')).body.toString(),
      );
      assert.equal(detail.frames.length, 3);
    });

    test('a card that never settles is answered as unknown, never as an empty one', async () => {
      const churnDir = path.join(world.base, 'churn-frames');
      await mkdir(churnDir, { recursive: true });
      const frame = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      // Enough entries that one scan lasts long enough for a write to land inside it.
      for (let start = 0; start < 20000; start += 500) {
        await Promise.all(
          Array.from({ length: 500 }, (_, offset) =>
            writeFile(path.join(churnDir, `C${start + offset}_f0.png`), frame),
          ),
        );
      }
      const churn = await startServer({
        RAVEN_PACK_DIR: world.pack,
        RAVEN_FRAME_DIRS: churnDir,
        // A 20,000-entry scan takes longer than 50ms, so every request takes the unknown
        // path every run. Without this the scan sometimes finished inside a gap between
        // writes, answered 200, and the test lost a race it was written to lose.
        RAVEN_INDEX_DEADLINE_MS: '50',
      });
      let churning = true;
      const writer = (async () => {
        for (let index = 0; churning; index += 1) {
          await writeFile(path.join(churnDir, `T${index}_f0.png`), frame);
          // No pause: the scan must always overlap a write, or the test is a race it loses
          // about one run in three now that an index build is fast enough to fit in a gap.
          await delay(0);
        }
      })();
      try {
        let library = null;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          library = await request(churn.port, '/api/library');
          if (library.status === 503) break;
          await delay(10);
        }
        assert.equal(library.status, 503, 'a card rewritten under every scan is not a 200');
        assert.equal(JSON.parse(library.body.toString()).unstable, true);
        assert.equal(library.headers['retry-after'], '1');

        const frames = await request(churn.port, '/api/frames');
        const health = JSON.parse((await request(churn.port, '/health')).body.toString());
        // All three say the same thing — unknown — instead of an invented empty card.
        assert.equal(frames.status, 503);
        assert.equal(health.pack.present, null);
        assert.equal(health.pack.missing, null);
        assert.equal(health.pack.checked, 'unstable');
        assert.equal(health.library, null);
        assert.equal(health.ready, false);
        assert.equal(health.status, 'degraded');

        churning = false;
        await writer;
        // The scan that was cut off by the deadline is still running; it publishes when it
        // finishes, so wait for the card to settle rather than demanding an instant answer.
        let settled = null;
        for (let attempt = 0; attempt < 150; attempt += 1) {
          settled = await request(churn.port, '/api/library');
          if (settled.status === 200) break;
          await delay(100);
        }
        assert.equal(settled.status, 200);
        assert.equal(JSON.parse(settled.body.toString()).pack.label, 'baldur-pack');
      } finally {
        churning = false;
        await writer.catch(() => {});
        await stopServer(churn.child);
        await rm(churnDir, { recursive: true, force: true });
      }
    });

    test('a card that stops answering becomes unknown instead of hanging the endpoint', async () => {
      const slow = await mkdtemp(path.join(tmpdir(), 'raven-slow-'));
      const frames = path.join(slow, 'frames');
      await mkdir(frames, { recursive: true });
      // A deadline measured on a scan that cannot finish inside it, then the same card read
      // once the scan does finish: the timeout is an answer, not a broken index.
      const server = await startServer({
        RAVEN_PACK_DIR: presentPack,
        RAVEN_FRAME_DIRS: frames,
        RAVEN_INDEX_DEADLINE_MS: '1',
      });
      try {
        const frame = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
        for (let start = 0; start < 5000; start += 500) {
          await Promise.all(
            Array.from({ length: 500 }, (_, offset) =>
              writeFile(path.join(frames, `S${start + offset}_f0.png`), frame),
            ),
          );
        }
        const library = await request(server.port, '/api/library');
        assert.equal(library.status, 503, 'a scan past the deadline is unknown, not a wait');
        const refusal = JSON.parse(library.body.toString());
        assert.equal(refusal.unstable, true);
        assert.match(refusal.error, /did not answer in time/);
        assert.equal(library.headers['retry-after'], '1');

        let settled = null;
        for (let attempt = 0; attempt < 100; attempt += 1) {
          settled = await request(server.port, '/api/frames');
          if (settled.status === 200) break;
          await delay(50);
        }
        assert.equal(settled.status, 200);
        assert.equal(JSON.parse(settled.body.toString()).counts.sets, 5000);
      } finally {
        await stopServer(server.child);
        await rm(slow, { recursive: true, force: true });
      }
    });

    test('the generated sample library is served as static files', async () => {
      const bam = await request(present.port, '/demo/cinder-gate.bam');
      assert.equal(bam.status, 200);
      assert.equal(bam.body.subarray(0, 8).toString('latin1'), 'BAM V2  ');
      assert.ok((await request(present.port, '/demo/MOS9000.PVRZ')).body.length > 0);
      const spl = await request(present.port, '/demo/rven01.spl');
      assert.equal(spl.status, 200);
      assert.equal(spl.body.subarray(0, 8).toString('latin1'), 'SPL V1  ');
    });

    test('wasm is application/wasm and gzips losslessly', async () => {
      const plain = await request(present.port, wasmPath);
      assert.equal(plain.status, 200);
      assert.equal(plain.headers['content-type'], 'application/wasm');
      const gz = await request(present.port, wasmPath, { headers: { 'accept-encoding': 'gzip' } });
      assert.equal(gz.headers['content-encoding'], 'gzip');
      assert.equal(gunzipSync(gz.body).compare(plain.body), 0);
    });

    test('app routes fall back, missing assets do not', async () => {
      const route = await request(present.port, '/creature/AATAQAH');
      assert.equal(route.status, 200);
      assert.match(route.headers['content-type'], /text\/html/);
      assert.equal((await request(present.port, '/assets/nope.js')).status, 404);
    });

    test('raw, encoded, NUL and backslash traversal are refused', async () => {
      for (const requestPath of [
        '/../etc/passwd',
        '/../../etc/passwd',
        '/%2e%2e%2f%2e%2e%2fetc/passwd',
        '/%00',
        '/%5c..%5cetc%5cpasswd',
      ]) {
        assert.equal((await request(present.port, requestPath)).status, 403, requestPath);
      }
    });

    test('gzip honors q-values, identity and Vary', async () => {
      const plain = await request(present.port, jsPath);
      assert.equal(plain.status, 200);

      const zero = await request(present.port, jsPath, {
        headers: { 'accept-encoding': 'gzip;q=0' },
      });
      assert.equal(zero.headers['content-encoding'], undefined);
      assert.equal(zero.body.compare(plain.body), 0);

      const half = await request(present.port, jsPath, {
        headers: { 'accept-encoding': 'gzip;q=0.5' },
      });
      assert.equal(half.headers['content-encoding'], 'gzip');

      const identity = await request(present.port, jsPath, {
        headers: { 'accept-encoding': 'identity' },
      });
      assert.equal(identity.headers['content-encoding'], undefined);

      const normal = await request(present.port, jsPath, {
        headers: { 'accept-encoding': 'gzip' },
      });
      assert.equal(normal.headers['content-encoding'], 'gzip');
      assert.equal(normal.headers.vary, 'Accept-Encoding');
      assert.equal(gunzipSync(normal.body).compare(plain.body), 0);
    });

    test('POST is refused and HEAD health has no body', async () => {
      assert.equal((await request(present.port, '/', { method: 'POST' })).status, 405);
      const head = await request(present.port, '/health', { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.match(head.headers['content-type'], /application\/json/);
      assert.equal(head.body.length, 0);
    });

    test('the card library lists pack urls, real BAMs and wav formats', async () => {
      const res = await request(cardServer.port, '/api/library');
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /application\/json/);
      assert.equal(res.headers['cache-control'], 'no-store');
      const data = JSON.parse(res.body.toString());
      assert.equal(data.available, true);
      assert.equal(data.pack.label, 'baldur-pack');
      for (const role of ['creature', 'item', 'spell', 'animation', 'icons']) {
        assert.match(data.pack.files[role], /^\/api\/file\?path=/, role);
      }
      // The WED-with-a-.bam-name impostor is not a BAM and must not be listed.
      assert.deepEqual(data.bams.map((bam) => bam.name).sort(), ['packed.bam', 'real.BAM', 'v2.bam']);
      const packed = data.bams.find((bam) => bam.name === 'packed.bam');
      assert.equal(packed.version, 'BAMC');
      assert.equal(packed.frames, 4);
      assert.equal(packed.cycles, 2);
      const real = data.bams.find((bam) => bam.name === 'real.BAM');
      assert.equal(real.version, 'V1');
      assert.equal(real.frames, 3);
      assert.equal(real.cycles, 1);
      assert.equal(real.bytes, 24);
      assert.equal(real.group, 'bams');
      const v2 = data.bams.find((bam) => bam.name === 'v2.bam');
      assert.equal(v2.version, 'V2');
      assert.deepEqual(
        data.wavs.map((wav) => `${wav.name}:${wav.format}`).sort(),
        ['clip.wavc:acm', 'cue.wav:riff', 'voice.wav:acm'],
      );
      assert.deepEqual(data.counts, { bams: 3, wavs: 3, spls: 0, frames: 3, icons: 1 });
      assert.equal(data.available, true);

      const health = JSON.parse((await request(cardServer.port, '/health')).body.toString());
      assert.deepEqual(health.library, { available: true, bams: 3, wavs: 3, frames: 3 });
    });

    test('an empty folder has no pack and an empty library', async () => {
      const data = JSON.parse((await request(missing.port, '/api/library')).body.toString());
      assert.equal(data.pack, null);
      assert.deepEqual(data.bams, []);
      assert.deepEqual(data.wavs, []);
      assert.equal(data.available, false);
    });

    test('/api/file serves library bytes and refuses everything else', async () => {
      const data = JSON.parse((await request(cardServer.port, '/api/library')).body.toString());
      const bam = data.bams.find((entry) => entry.name === 'real.BAM');
      const served = await request(cardServer.port, bam.url);
      assert.equal(served.status, 200);
      assert.equal(served.headers['content-type'], 'application/octet-stream');
      assert.match(served.headers['cache-control'], /private/);
      assert.equal(served.body.toString('latin1').slice(0, 8), 'BAM V1  ');

      const head = await request(cardServer.port, bam.url, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(Number(head.headers['content-length']), 24);
      assert.equal(head.body.length, 0);

      const icon = data.pack.files.icons;
      const manifest = await request(cardServer.port, icon);
      assert.equal(manifest.status, 200);
      assert.match(manifest.body.toString(), /A\.bam/);
    });

    test('/api/file cannot leave its roots', async () => {
      const outside = path.join(root, 'scripts', 'serve-dist.test.mjs');
      const cases = [
        `/api/file?path=${encodeURIComponent(outside)}`,
        `/api/file?path=${encodeURIComponent('/etc/passwd')}`,
        `/api/file?path=${encodeURIComponent(path.join(card.pack, '..', '..', '..', 'etc', 'passwd'))}`,
        `/api/file?path=${encodeURIComponent(card.icons)}`,
        '/api/file?path=%00',
        '/api/file',
      ];
      for (const requestPath of cases) {
        const res = await request(cardServer.port, requestPath);
        assert.ok([400, 403, 404].includes(res.status), `${requestPath} -> ${res.status}`);
        assert.notEqual(res.status, 200, requestPath);
      }
    });

    test('unknown api routes are 404, never the SPA', async () => {
      const res = await request(cardServer.port, '/api/nope');
      assert.equal(res.status, 404);
      assert.equal(res.body.toString(), 'Not found.');
    });
  });
}
