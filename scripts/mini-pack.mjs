/**
 * A synthetic, legal mini-pack for the frozen contract in `docs/PACK-CONTRACT.md`.
 *
 * Nothing here comes from a game: the two icons and the atlas page are 2×2 blocks drawn by
 * `encodePng` below, the names are invented, and every count in `manifest.json` is computed
 * from the bytes that were just emitted. It exists so the import, the art reader and the
 * traversal test can run against the real shapes without shipping anyone's art.
 *
 * The atlas page is a PNG, not WebP. The contract allows WebP pages, but a lossless WebP
 * encoder is not in Node's standard library and this fixture must not pull a dependency
 * just to be a test asset. Consumers address pages through `url(ref)` and draw them with
 * `drawImage`, so the page's encoding is not part of what is being proven here; the
 * extension is visible in the reference either way.
 *
 * The column lists below are the pipeline's emitter spec. `tests/pack/contract.test.ts`
 * imports the real `CONTRACTS` from `src/catalog/worker/parse.ts` and fails if these drift
 * from it, so they are checked, not trusted.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';

/** Full emitted columns per role; the contract's header sizes are 44/9/8/4/7. */
export const PACK_HEADERS = {
  creature: [
    'file',
    'name',
    'xp',
    'gold',
    'hp',
    'ac',
    'ac_nat',
    'thac0',
    'attacks',
    'save_death',
    'save_wand',
    'save_poly',
    'save_breath',
    'save_spell',
    'res_fire',
    'res_cold',
    'res_elec',
    'res_acid',
    'res_magic',
    'res_slash',
    'res_crush',
    'res_pierce',
    'res_missile',
    'level1',
    'level2',
    'level3',
    'str',
    'dex',
    'con',
    'int',
    'wis',
    'cha',
    'morale',
    'ea',
    'general',
    'race',
    'class',
    'specific',
    'gender',
    'alignment',
    'kit',
    'deathvar',
    'dialog',
    'script',
  ],
  item: ['file', 'name', 'type', 'min_level', 'price', 'stack', 'weight', 'enchant', 'damage'],
  spell: ['file', 'name', 'type', 'school', 'level', 'cast_time', 'range', 'effects'],
  animation: ['resref', 'source_file', 'frames', 'cycles'],
  icon: ['png', 'resref', 'kind', 'source', 'name', 'frames', 'size'],
};

const CREATURE = {
  file: 'RAVENTST.cre',
  name: 'Fixture Creature',
  xp: 100,
  gold: 0,
  hp: 30,
  ac: 5,
  ac_nat: 5,
  thac0: 15,
  attacks: 2,
  save_death: 10,
  save_wand: 10,
  save_poly: 10,
  save_breath: 10,
  save_spell: 10,
  res_fire: 0,
  res_cold: 0,
  res_elec: 0,
  res_acid: 0,
  res_magic: 0,
  res_slash: 0,
  res_crush: 0,
  res_pierce: 0,
  res_missile: 0,
  level1: 1,
  level2: 0,
  level3: 0,
  str: 12,
  dex: 12,
  con: 12,
  int: 12,
  wis: 12,
  cha: 12,
  morale: 10,
  ea: 'NEUTRAL',
  general: 'HUMANOID',
  race: 'HUMAN',
  class: 'FIGHTER',
  specific: 'FIXTURE',
  gender: 'MALE',
  alignment: 'NEUTRAL',
  kit: '0x0',
  deathvar: 'rventst',
  dialog: 'None',
  script: 'None',
};

const ITEM = {
  file: 'RAVENSWD.itm',
  name: 'Fixture Sword',
  type: 2,
  min_level: 0,
  price: 50,
  stack: 1,
  weight: 4,
  enchant: 1,
  damage: '1d8 type1 thac0+1 spd2 rng0 atk1',
};

/** Two spells: one the pack renders, one it must report as missing. */
const SPELLS = [
  {
    file: 'RAVENBOL.spl',
    name: 'Fixture Bolt',
    type: 1,
    school: 6,
    level: 1,
    cast_time: 4,
    range: 10,
    effects: '12(p1=5,p2=0,dur=6); 146(p1=1,p2=0,dur=6)',
  },
  {
    file: 'RAVENMIS.spl',
    name: 'Fixture Missing',
    type: 1,
    school: 0,
    level: 1,
    cast_time: 1,
    range: 1,
    effects: '',
  },
];

const ANIMATIONS = [{ resref: 'RAVENA1', source_file: 'fixture.bam', frames: 4, cycles: 1 }];

const ICONS = [
  {
    png: 'icons/items/raventest.png',
    resref: 'RAVENICO',
    kind: 'item',
    source: 'RAVENTST.itm',
    name: 'Fixture Creature',
    frames: 1,
    size: '2x2',
  },
  {
    png: 'icons/spells/ravenbolt.png',
    resref: 'RAVENBAM',
    kind: 'spell',
    source: 'RAVENBOL.spl',
    name: 'Fixture Bolt',
    frames: 1,
    size: '2x2',
  },
];

const ATLAS_PAGE = 'atlases/page-0001.png';

/** Two 2×2 frames side by side on one 4×2 page. */
const FRAMES = {
  creature: {
    id: 'creature:RAVENTST:walk:4',
    sourceResref: 'RAVENTST',
    kind: 'creature',
    action: 'walk',
    direction: 4,
    cycles: 2,
    loop: true,
    blended: null,
    provenance: 'bam:RAVENTST.bam',
    frames: [
      {
        atlas: ATLAS_PAGE,
        rect: { x: 0, y: 0, w: 2, h: 2 },
        center: { x: 1, y: 2 },
        durationMs: 100,
      },
    ],
  },
  spell: {
    id: 'spell:RAVENBOL:cast',
    sourceResref: 'RAVENBOL',
    kind: 'spell',
    action: 'cast',
    direction: null,
    cycles: 1,
    loop: false,
    blended: true,
    provenance: 'bam:RAVENBAM.bam',
    frames: [
      {
        atlas: ATLAS_PAGE,
        rect: { x: 2, y: 0, w: 2, h: 2 },
        center: null,
        durationMs: null,
      },
    ],
  },
};

const MISSING = [
  {
    kind: 'spell',
    resref: 'RAVENMIS',
    reason: 'no PRO/VVC resolved for the spell',
    source: 'spells.csv',
  },
];

// --- PNG ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let c = -1;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/**
 * Minimal 8-bit RGBA PNG. `rgba` is `width * height * 4` bytes.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgba
 * @returns {Buffer}
 */
export function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // truecolour with alpha
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let row = 0; row < height; row += 1) {
    raw[row * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + row * width * 4, width * 4).copy(
      raw,
      row * (width * 4 + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function block(color) {
  const [r, g, b, a] = color;
  return new Uint8Array([r, g, b, a, r, g, b, a, r, g, b, a, r, g, b, a]);
}

/** The atlas: frame A on the left in amber, frame B on the right in steel. */
function atlasPage() {
  const amber = block([196, 148, 62, 255]);
  const steel = block([96, 112, 128, 255]);
  const rgba = new Uint8Array(4 * 2 * 4);
  for (let y = 0; y < 2; y += 1) {
    amber.slice(y * 8, y * 8 + 8).forEach((byte, i) => {
      rgba[y * 16 + i] = byte;
    });
    steel.slice(y * 8, y * 8 + 8).forEach((byte, i) => {
      rgba[y * 16 + 8 + i] = byte;
    });
  }
  return encodePng(4, 2, rgba);
}

// --- CSV ---------------------------------------------------------------------------

function cell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(header, rows) {
  const lines = [header, ...rows.map((row) => header.map((column) => row[column] ?? ''))];
  return `${lines.map((line) => line.map(cell).join(',')).join('\n')}\n`;
}

// --- pack --------------------------------------------------------------------------

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

const ROWS = {
  'creatures.csv': 1,
  'items.csv': 1,
  'spells.csv': 2,
  'animations.csv': 1,
  'icons/manifest.csv': 2,
};

const ROLES = {
  'creatures.csv': 'creature',
  'items.csv': 'item',
  'spells.csv': 'spell',
  'animations.csv': 'animation',
  'icons/manifest.csv': 'icon',
  'art/animations.json': 'art',
  'atlases/page-0001.json': 'atlas-sidecar',
};

/**
 * Every file in the pack, sorted by pack-relative path.
 * @returns {Array<{ path: string, bytes: Buffer }>}
 */
export function miniPackFiles() {
  const files = [
    { path: 'creatures.csv', bytes: Buffer.from(csv(PACK_HEADERS.creature, [CREATURE])) },
    { path: 'items.csv', bytes: Buffer.from(csv(PACK_HEADERS.item, [ITEM])) },
    { path: 'spells.csv', bytes: Buffer.from(csv(PACK_HEADERS.spell, SPELLS)) },
    { path: 'animations.csv', bytes: Buffer.from(csv(PACK_HEADERS.animation, ANIMATIONS)) },
    { path: 'icons/manifest.csv', bytes: Buffer.from(csv(PACK_HEADERS.icon, ICONS)) },
    { path: 'icons/items/raventest.png', bytes: encodePng(2, 2, block([196, 148, 62, 255])) },
    { path: 'icons/spells/ravenbolt.png', bytes: encodePng(2, 2, block([96, 112, 128, 255])) },
    { path: ATLAS_PAGE, bytes: atlasPage() },
    {
      path: 'atlases/page-0001.json',
      bytes: Buffer.from(
        `${
          JSON.stringify(
            {
              schemaVersion: 1,
              page: ATLAS_PAGE,
              size: { width: 4, height: 2 },
              frames: {
                [`${FRAMES.creature.id}#0`]: FRAMES.creature.frames[0].rect,
                [`${FRAMES.spell.id}#0`]: FRAMES.spell.frames[0].rect,
              },
            },
            null,
            2,
          )
        }\n`,
      ),
    },
    {
      path: 'art/animations.json',
      bytes: Buffer.from(
        `${JSON.stringify(
          { schemaVersion: 1, sets: [FRAMES.creature, FRAMES.spell], missing: MISSING },
          null,
          2,
        )}\n`,
      ),
    },
  ];

  return [...files, { path: 'manifest.json', bytes: Buffer.from(manifestFor(files)) }].sort(
    (left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
  );
}

/**
 * `manifest.json` lists every non-atlas file the app may read, each with the hash of the
 * bytes just emitted. The atlas page itself is art, not a file the app reads as text, so
 * it is the one thing excluded; its sidecar is listed.
 */
function manifestFor(files) {
  const entries = files
    .filter((file) => !file.path.startsWith('atlases/') || file.path.endsWith('.json'))
    .map((file) => ({
      role: ROLES[file.path] ?? 'unknown',
      path: file.path,
      sha256: sha256(file.bytes),
      bytes: file.bytes.length,
      rows: ROWS[file.path] ?? 0,
    }))
    .sort((left, right) => (left.path < right.path ? -1 : 1));

  const packId = sha256(
    Buffer.from(`${entries.map((entry) => `${entry.path}:${entry.sha256}`).join('\n')}\n`),
  );

  const manifest = {
    schemaVersion: 1,
    packId,
    game: 'fixture',
    extractorVersion: '0.1.0-fixture',
    createdAt: '2026-01-01T00:00:00Z',
    counts: {
      creatures: 1,
      items: 1,
      spells: SPELLS.length,
      animations: ANIMATIONS.length,
      icons: ICONS.length,
      animationSets: 2,
      frames: 2,
    },
    files: entries,
  };

  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Write the pack to `dir` (created when missing) and return the sorted file list.
 * @param {string} dir
 * @returns {Promise<Array<{ path: string, bytes: Buffer }>>}
 */
export async function writeMiniPack(dir) {
  const files = miniPackFiles();
  for (const file of files) {
    const target = join(dir, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.bytes);
  }
  return files;
}

/**
 * The CSV text of a pack entry, for `parsePack`.
 * @param {{ path: string, bytes: Buffer }} file
 * @returns {string}
 */
export function textOf(file) {
  return file.bytes.toString('utf8');
}
