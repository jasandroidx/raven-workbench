/**
 * Dev-only proof that `ravenpack://` delivers bytes WebKitGTK can decode.
 *
 * A 200 is not evidence: a broken mime type or a CSP that omits the scheme still answers
 * 200. These checks decode the bytes, count opaque pixels, draw one atlas rect, and ask
 * the protocol for a traversal that must be refused. The result goes to Rust through IPC
 * so a headless run can be read from the process log.
 */
import { invoke } from '@tauri-apps/api/core';

const ORIGIN = 'ravenpack://localhost/';

type Check = { name: string; ok: boolean; detail: Record<string, unknown> };

const log = document.getElementById('log') as HTMLPreElement | null;
const lines: string[] = [];

function say(line: string): void {
  lines.push(line);
  if (log) log.textContent = lines.join('\n');
}

type Decoded = { width: number; height: number; opaque: number | null; tainted: boolean };

/** Fetch through the protocol, then decode the bytes as an image and count opaque pixels. */
async function decode(ref: string): Promise<Decoded> {
  const response = await fetch(`${ORIGIN}${ref}`);
  if (!response.ok) throw new Error(`${ref}: HTTP ${response.status}`);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`${ref}: decode failed (${blob.type || 'no type'})`));
      image.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`${ref}: no 2d context`);
    context.drawImage(image, 0, 0);
    let opaque: number | null = 0;
    let tainted = false;
    try {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let index = 3; index < pixels.length; index += 4) {
        if ((pixels[index] ?? 0) > 0) count += 1;
      }
      opaque = count;
    } catch {
      opaque = null;
      tainted = true;
    }
    return { width: image.naturalWidth, height: image.naturalHeight, opaque, tainted };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function check(name: string, run: () => Promise<Record<string, unknown>>): Promise<Check> {
  try {
    const detail = await run();
    const check = { name, ok: true, detail };
    say(`ok   ${name} ${JSON.stringify(detail)}`);
    return check;
  } catch (error) {
    const detail = { error: error instanceof Error ? error.message : String(error) };
    const check = { name, ok: false, detail };
    say(`FAIL ${name} ${JSON.stringify(detail)}`);
    return check;
  }
}

async function main(): Promise<void> {
  const checks: Check[] = [];

  checks.push(
    await check('protocol-png', async () => {
      const decoded = await decode('icons/items/TEST01.png');
      if (decoded.width !== 64 || decoded.height !== 64) {
        throw new Error(`unexpected icon size ${decoded.width}x${decoded.height}`);
      }
      if (decoded.opaque === null || decoded.opaque === 0) {
        throw new Error('icon decoded with no opaque pixels');
      }
      return decoded as unknown as Record<string, unknown>;
    }),
  );

  checks.push(
    await check('img-src', async () => {
      const image = document.getElementById('direct') as HTMLImageElement;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('img-src refused ravenpack://'));
        image.src = `${ORIGIN}icons/items/TEST01.png`;
      });
      return { width: image.naturalWidth, height: image.naturalHeight };
    }),
  );

  checks.push(
    await check('atlas-frame', async () => {
      const artResponse = await fetch(`${ORIGIN}art/animations.json`);
      if (!artResponse.ok) throw new Error(`art manifest: HTTP ${artResponse.status}`);
      const art = (await artResponse.json()) as {
        sets: { id: string; frames: { atlas: string; rect: { x: number; y: number; w: number; h: number } }[] }[];
      };
      const set = art.sets[0];
      const frame = set?.frames[0];
      if (!set || !frame) throw new Error('art manifest has no first frame');
      const decoded = await decode(frame.atlas);
      const canvas = document.getElementById('crop') as HTMLCanvasElement;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d context for the crop');
      const response = await fetch(`${ORIGIN}${frame.atlas}`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('atlas page decode failed'));
          image.src = objectUrl;
        });
        const { x, y, w, h } = frame.rect;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.imageSmoothingEnabled = false;
        context.drawImage(image, x, y, w, h, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0;
        for (let index = 3; index < pixels.length; index += 4) {
          if ((pixels[index] ?? 0) > 0) opaque += 1;
        }
        if (opaque === 0) throw new Error('atlas crop drew no pixels');
        return { set: set.id, atlas: frame.atlas, page: `${decoded.width}x${decoded.height}`, rect: frame.rect, opaque };
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }),
  );

  checks.push(
    await check('traversal-refused', async () => {
      // `%2f` keeps the slashes encoded, so the ref reaches the Rust decoder as one
      // segment and `..` is still there. With literal slashes WebKit resolves the dots
      // before the request, which lands on a different (still in-root) path — that is
      // covered by `traversal-normalised` below, which checks the answer is not a file
      // from outside the root.
      const encoded = [
        `${ORIGIN}%2e%2e%2f%2e%2e%2fetc%2fpasswd`,
        `${ORIGIN}icons%2f%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fpasswd`,
        `${ORIGIN}..%2f..%2fetc%2fpasswd`,
      ];
      const statuses: number[] = [];
      for (const attempt of encoded) {
        const response = await fetch(attempt);
        statuses.push(response.status);
        if (response.status !== 403) {
          throw new Error(`expected 403 for ${attempt}, got ${response.status}`);
        }
      }
      return { statuses };
    }),
  );

  checks.push(
    await check('traversal-normalised', async () => {
      // Literal `../` is collapsed by the URL parser. The answer must still be a refusal
      // or a plain not-found inside the root, and never the host's /etc/passwd.
      const attempts = [`${ORIGIN}%2e%2e/%2e%2e/%2e%2e/etc/passwd`, `${ORIGIN}../../../../etc/passwd`];
      const results: { status: number; leaked: boolean }[] = [];
      for (const attempt of attempts) {
        const response = await fetch(attempt);
        const body = response.ok ? await response.text() : '';
        const leaked = body.includes('root:x:');
        results.push({ status: response.status, leaked });
        if (leaked) throw new Error(`${attempt} served /etc/passwd`);
        if (response.status !== 403 && response.status !== 404) {
          throw new Error(`expected 403/404 for ${attempt}, got ${response.status}`);
        }
      }
      return { results };
    }),
  );

  checks.push(
    await check('missing-file', async () => {
      const response = await fetch(`${ORIGIN}atlases/does-not-exist.webp`);
      if (response.status !== 404) throw new Error(`expected 404, got ${response.status}`);
      return { status: response.status };
    }),
  );

  checks.push(
    await check('csv-role', async () => {
      const response = await fetch(`${ORIGIN}creatures.csv`);
      if (!response.ok) throw new Error(`creatures.csv: HTTP ${response.status}`);
      const header = (await response.text()).split('\n')[0] ?? '';
      if (!header.toLowerCase().startsWith('file,name')) {
        throw new Error(`unexpected header: ${header.slice(0, 60)}`);
      }
      return { type: response.headers.get('content-type'), header: header.slice(0, 40) };
    }),
  );

  // The first half of the vertical slice: the chosen folder becomes the exact `File[]`
  // shape the existing catalog worker imports, with pack-relative names.
  checks.push(
    await check('pack-import-files', async () => {
      const files = await invoke<{ name: string; bytes: number[] }[]>('load_pack_files');
      const made = files.map((file) => new File([new Uint8Array(file.bytes)], file.name));
      const names = made.map((file) => file.name);
      for (const required of ['creatures.csv', 'items.csv', 'spells.csv', 'animations.csv', 'icons/manifest.csv']) {
        if (!names.includes(required)) throw new Error(`missing role file ${required} in ${names.join(',')}`);
      }
      if (made.some((file) => file.size === 0)) throw new Error('a role file arrived empty');
      if (names.includes('creatures.csv') && names.includes('icons/manifest.csv') === false) {
        throw new Error('icon manifest lost its folder prefix');
      }
      return { names, bytes: made.map((file) => file.size) };
    }),
  );

  checks.push(
    await check('pack-validation', async () => {
      const status = await invoke<{ root: string | null; validation: { ok: boolean; roles: unknown[] } | null }>(
        'pack_status',
      );
      if (!status.root) throw new Error('no pack root in state');
      const good = await invoke<{ ok: boolean; roles: { role: string }[] }>('validate_pack_folder', {
        path: status.root,
      });
      if (!good.ok) throw new Error(`fixture pack did not validate: ${JSON.stringify(good)}`);
      const roles = good.roles.map((hit) => hit.role).sort();
      const bad = await invoke<{ ok: boolean; problems: string[] }>('validate_pack_folder', { path: '/tmp' });
      if (bad.ok) throw new Error('/tmp was accepted as a pack folder');
      if (bad.problems.length === 0) throw new Error('a rejected folder had no readable reason');
      return { root: status.root, roles, rejected: bad.problems[0] };
    }),
  );

  const failed = checks.filter((entry) => !entry.ok);
  const report = {
    ok: failed.length === 0,
    failed: failed.map((entry) => entry.name),
    checks,
    at: new Date().toISOString(),
  };
  document.title = failed.length === 0 ? 'ravenpack smoke ok' : 'ravenpack smoke FAILED';
  say(failed.length === 0 ? 'ALL CHECKS PASSED' : `${failed.length} CHECK(S) FAILED`);
  await invoke('smoke_report', { report });
}

main().catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  say(`FATAL ${message}`);
  document.title = 'ravenpack smoke FAILED';
  await invoke('smoke_report', { report: { ok: false, fatal: message } }).catch(() => undefined);
});
