#!/usr/bin/env node
/**
 * Reproducible ingestion/search benchmark for the Phase 1 schema.
 *
 * It reads the DDL straight out of docs/PHASE-1.md §4, so the benchmark cannot
 * drift from the plan: if the schema block changes, this runs the new one. It
 * then imports the real BG2 CSVs with the plan's normalization rules and times
 * the paths the plan quotes (parse, insert, FTS5 rebuild, trigram rebuild, and
 * the list/count/facet/sort/trigram queries).
 *
 * This is a probe, not the app, and it is a second small implementation of the
 * plan's normalization rules (signed bytes, the 255 sentinel, damage/effect
 * parsing). Its CSV reader is the RFC-4180 reader proved on these files, not
 * papaparse, and it skips display-label materialization because labels do not
 * affect query cost. It lives outside src/ on purpose: evidence, not product
 * code. When normalize.ts changes, this script is expected to change with it
 * or to be retired.
 *
 * Requires @sqlite.org/sqlite-wasm (installed in Phase 1 step 0). It is not
 * needed to read the plan, only to re-run these measurements.
 *
 * Usage:
 *   node scripts/bench-fts.mjs [--pack ~/Downloads/baldur] [--json]
 */

import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const packArg = args.includes('--pack') ? args[args.indexOf('--pack') + 1] : join(homedir(), 'Downloads', 'baldur');
const asJson = args.includes('--json');
const pack = resolve(packArg);
const planPath = resolve('docs/PHASE-1.md');

for (const file of ['creatures.csv', 'items.csv', 'spells.csv', 'manifest-cd2.csv']) {
  if (!existsSync(join(pack, file))) {
    console.error(`bench-fts: missing ${join(pack, file)} — pass --pack <dir>`);
    process.exit(2);
  }
}

let sqlite3InitModule;
try {
  ({ default: sqlite3InitModule } = await import('@sqlite.org/sqlite-wasm'));
} catch {
  console.error('bench-fts: requires @sqlite.org/sqlite-wasm. Install it (Phase 1 step 0):');
  console.error('  npm i -D @sqlite.org/sqlite-wasm@3.54.1-build1');
  process.exit(2);
}

const plan = readFileSync(planPath, 'utf8');
const ddlBlock = [...plan.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]).find((b) => b.includes('CREATE TABLE source_pack'));
if (!ddlBlock) {
  console.error(`bench-fts: no schema block found in ${planPath}`);
  process.exit(2);
}

const now = () => Number(process.hrtime.bigint()) / 1e6;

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

function readCsv(name) {
  const rows = parseCsv(readFileSync(join(pack, name), 'utf8'));
  const header = rows[0];
  const out = [];
  for (const row of rows.slice(1)) {
    if (!row.length || (row.length === 1 && row[0] === '')) continue;
    const object = {};
    header.forEach((key, index) => (object[key] = row[index] ?? ''));
    out.push(object);
  }
  return out;
}

const tParse0 = now();
const creatures = readCsv('creatures.csv');
const items = readCsv('items.csv');
const spells = readCsv('spells.csv');
const animations = readCsv('manifest-cd2.csv');
const parseMs = now() - tParse0;

const sqlite3 = await sqlite3InitModule();
const db = new sqlite3.oo1.DB(':memory:', 'ct');
db.exec(ddlBlock);

const rowsOf = (sql, bind) => db.exec({ sql, bind, rowMode: 'object', returnValue: 'resultRows' });
const one = (sql, bind) => rowsOf(sql, bind)[0];
const signed = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? (n > 127 ? n - 256 : n) : null;
};
const num = (v) => (v === '' || v == null ? null : Number(v));
const stem = (file) => file.replace(/\.[^.]+$/, '').toUpperCase();
const DAMAGE = /^(\d+d\d+(?:[+-]\d+)?)\s+type(\d+)\s+thac0([+-]\d+)\s+spd(\d+)\s+rng(\d+)\s+atk(\d+)/;

const insertResource = db.prepare('INSERT INTO resource(id,pack_id,kind,resref,name,search_text) VALUES(?,?,?,?,?,?)');
const insertCreature = db.prepare(`INSERT INTO creature(id,xp,gold,hp,ac,ac_nat,thac0,attacks,attacks_raw,
  save_death,save_wand,save_poly,save_breath,save_spell,
  res_fire,res_cold,res_elec,res_acid,res_magic,res_slash,res_crush,res_pierce,res_missile,
  level1,level2,level3,str,dex,con,int_,wis,cha,morale,ea,general,race,class,specific,gender,alignment,
  kit,deathvar,dialog,script,has_name,raw_json) VALUES (${Array.from({ length: 46 }, () => '?').join(',')})`);
const insertItem = db.prepare(`INSERT INTO item(id,type_code,price,stack,weight,enchant,damage,damage_dice,
  damage_type,damage_thac0,damage_speed,damage_range,damage_attacks,min_level,has_name,raw_json)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insertSpell = db.prepare(`INSERT INTO spell(id,spell_type,school,spell_level,cast_time,cast_range,
  effect_count,effects_json,has_name,raw_json) VALUES (?,?,?,?,?,?,?,?,?,?)`);
const insertAnimation = db.prepare(`INSERT INTO animation(id,frames,cycles,source_label,extension_label)
  VALUES (?,?,?,?,?)`);

let nextId = 1;
const tInsert0 = now();
db.transaction(() => {
  db.exec(`INSERT INTO source_pack VALUES('bg2-full','bg2','BG2 · full extraction',NULL,1,'bench','${new Date().toISOString()}')`);
  for (const c of creatures) {
    const id = nextId++;
    const name = c.name || null;
    insertResource.bind([id, 'bg2-full', 'creature', stem(c.file), name, [c.name, c.race, c.class, c.alignment].filter(Boolean).join(' ')]).stepReset();
    insertCreature.bind([
      id, num(c.xp), num(c.gold), num(c.hp), num(c.ac), num(c.ac_nat), signed(c.thac0),
      num(c.attacks) === 255 ? null : num(c.attacks), num(c.attacks),
      num(c.save_death), num(c.save_wand), num(c.save_poly), num(c.save_breath), num(c.save_spell),
      signed(c.res_fire), signed(c.res_cold), signed(c.res_elec), signed(c.res_acid), signed(c.res_magic),
      signed(c.res_slash), signed(c.res_crush), signed(c.res_pierce), signed(c.res_missile),
      num(c.level1), num(c.level2), num(c.level3), num(c.str), num(c.dex), num(c.con), num(c.int), num(c.wis), num(c.cha),
      num(c.morale), c.ea || null, c.general || null, c.race || null, c.class || null, c.specific || null,
      c.gender || null, c.alignment || null, c.kit || null, c.deathvar || null, c.dialog || null, c.script || null,
      name ? 1 : 0, JSON.stringify(c),
    ]).stepReset();
  }
  for (const it of items) {
    const id = nextId++;
    const name = it.name || null;
    const damage = (it.damage || '').trim();
    const match = damage ? DAMAGE.exec(damage) : null;
    insertResource.bind([id, 'bg2-full', 'item', stem(it.file), name, [it.name, damage].filter(Boolean).join(' ')]).stepReset();
    insertItem.bind([
      id, num(it.type), num(it.price), num(it.stack), num(it.weight), num(it.enchant),
      damage || null, match ? match[1] : null,
      match ? Number(match[2]) : null, match ? Number(match[3]) : null, match ? Number(match[4]) : null,
      match ? Number(match[5]) : null, match ? Number(match[6]) : null,
      num(it.min_level), name ? 1 : 0, JSON.stringify(it),
    ]).stepReset();
  }
  for (const sp of spells) {
    const id = nextId++;
    const name = sp.name || null;
    const effects = [...(sp.effects || '').matchAll(/(\d+)\(p1=(-?\d+),p2=(-?\d+),dur=(-?\d+)\)/g)].map((m) => ({
      opcode: Number(m[1]), p1: Number(m[2]), p2: Number(m[3]), dur: Number(m[4]),
    }));
    insertResource.bind([id, 'bg2-full', 'spell', stem(sp.file), name, [sp.name].filter(Boolean).join(' ')]).stepReset();
    insertSpell.bind([id, num(sp.type), num(sp.school), num(sp.level), num(sp.cast_time), num(sp.range), effects.length, JSON.stringify(effects), name ? 1 : 0, JSON.stringify(sp)]).stepReset();
  }
  for (const a of animations) {
    const id = nextId++;
    insertResource.bind([id, 'bg2-full', 'animation', a.resref.toUpperCase(), null, '']).stepReset();
    insertAnimation.bind([id, num(a.frames), num(a.cycles), a.source_file || null, a.source_file?.slice(a.source_file.lastIndexOf('.')) || null]).stepReset();
  }
});
const insertMs = now() - tInsert0;

const tFts0 = now();
db.exec("INSERT INTO resource_fts(resource_fts) VALUES('rebuild')");
const ftsMs = now() - tFts0;
const tTri0 = now();
db.exec("INSERT INTO resource_tri(resource_tri) VALUES('rebuild')");
const triMs = now() - tTri0;

const pageSize = db.exec({ sql: 'PRAGMA page_size', rowMode: 'array', returnValue: 'resultRows' })[0][0];
const pageCount = db.exec({ sql: 'PRAGMA page_count', rowMode: 'array', returnValue: 'resultRows' })[0][0];

const FTS_SPECIAL = /["\u0000-\u001f]/g;
const tokens = (text) => text.trim().split(/\s+/).filter(Boolean).map((t) => t.replace(FTS_SPECIAL, '')).filter(Boolean);

function buildSearch(text, kind) {
  const toks = tokens(text);
  const long = toks.filter((t) => t.length >= 3);
  const short = toks.filter((t) => t.length < 3);
  const where = [];
  const binds = [];
  if (kind) {
    where.push('r.kind = ?');
    binds.push(kind);
  }
  for (const t of short) {
    where.push('(r.name LIKE ? OR r.resref LIKE ?)');
    binds.push(`%${t}%`, `%${t}%`);
  }
  const useFts = long.length > 0;
  const cte = useFts
    ? 'WITH hit AS (SELECT rowid AS id, bm25(resource_fts,10.0,8.0,1.0) AS score FROM resource_fts WHERE resource_fts MATCH ?)'
    : 'WITH hit AS (SELECT id, 0.0 AS score FROM resource)';
  const sql = `${cte} SELECT r.id, r.kind, r.resref, r.name, hit.score FROM hit JOIN resource r ON r.id = hit.id
    WHERE ${where.join(' AND ') || '1=1'}
    ORDER BY CASE WHEN r.resref = ? THEN 0 ELSE 1 END, hit.score, r.name, r.resref LIMIT 200`;
  const prefix = long.map((t) => `"${t}"*`).join(' AND ');
  return { sql, binds: [...(useFts ? [prefix] : []), ...binds, text.trim().toUpperCase()] };
}

function timeIt(fn, n) {
  const xs = [];
  for (let i = 0; i < n; i++) {
    const t = now();
    fn(i);
    xs.push(now() - t);
  }
  xs.sort((a, b) => a - b);
  const at = (q) => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))];
  return { p50: +at(0.5).toFixed(2), p95: +at(0.95).toFixed(2), max: +xs[xs.length - 1].toFixed(2) };
}

const named = creatures.filter((c) => c.name).slice(0, 300).map((c) => c.name);
const queries = [];
for (let i = 0; i < 200; i++) queries.push(named[(i * 7) % named.length].split(' ')[0]);
const resrefs = creatures.slice(0, 200).map((c) => stem(c.file));
for (let i = 0; i < 100; i++) queries.push(resrefs[i].slice(0, 4));
for (let i = 0; i < 50; i++) queries.push(named[i].slice(0, 2));
queries.push('B1-10');

const search = timeIt((i) => {
  const { sql, binds } = buildSearch(queries[i % queries.length], 'creature');
  rowsOf(sql, binds);
}, 350);
const count = timeIt(() => one("SELECT count(*) c FROM resource r JOIN creature c ON c.id=r.id WHERE r.kind='creature' AND r.name IS NOT NULL"), 200);
const facet = timeIt(() => rowsOf("SELECT c.class v, count(*) n FROM resource r JOIN creature c ON c.id=r.id WHERE r.kind='creature' GROUP BY c.class ORDER BY n DESC LIMIT 9"), 200);
const sortHp = timeIt(() => rowsOf("SELECT r.resref, c.hp FROM resource r JOIN creature c ON c.id=r.id WHERE r.kind='creature' ORDER BY c.hp IS NULL, c.hp DESC, r.resref LIMIT 200"), 200);
const trigram = timeIt(() => rowsOf("WITH hit AS (SELECT rowid id, bm25(resource_tri) s FROM resource_tri WHERE resource_tri MATCH ?) SELECT r.resref FROM hit JOIN resource r ON r.id=hit.id WHERE r.kind='creature' ORDER BY hit.s LIMIT 200", ['ragon']), 100);
const ftsCount = timeIt(() => one("WITH hit AS (SELECT rowid id FROM resource_fts WHERE resource_fts MATCH ?) SELECT count(*) c FROM hit JOIN resource r ON r.id=hit.id WHERE r.kind='creature'", ['"drag"*']), 100);

const hyphen = buildSearch('B1-10', 'item');
const hyphenRows = rowsOf(hyphen.sql, hyphen.binds).map((r) => r.resref);
const dragonCount = rowsOf(buildSearch('Dragon', 'creature').sql, buildSearch('Dragon', 'creature').binds).length;

const result = {
  pack,
  rows: { creatures: creatures.length, items: items.length, spells: spells.length, animations: animations.length, resources: nextId - 1 },
  timings: {
    parseMs: +parseMs.toFixed(1),
    insertMs: +insertMs.toFixed(1),
    ftsRebuildMs: +ftsMs.toFixed(1),
    triRebuildMs: +triMs.toFixed(1),
    totalMs: +(parseMs + insertMs + ftsMs).toFixed(1),
    totalWithTrigramMs: +(parseMs + insertMs + ftsMs + triMs).toFixed(1),
  },
  dbBytes: pageSize * pageCount,
  queries: { search, count, facet, sortHp, trigram, ftsCount },
  checks: {
    b1_10: hyphenRows.slice(0, 3),
    dragonRows: dragonCount,
    duplicateNameRows: one("SELECT count(*) c FROM resource WHERE kind='creature' AND name IN (SELECT name FROM resource WHERE kind='creature' AND name IS NOT NULL GROUP BY name HAVING count(*)>1)").c,
    signedThac0: rowsOf("SELECT r.resref, c.thac0 FROM resource r JOIN creature c ON c.id=r.id WHERE c.thac0 < 0 ORDER BY r.resref LIMIT 3"),
    overCapFire125: one("SELECT count(*) c FROM creature WHERE res_fire = 125").c,
  },
  sqlite: one('SELECT sqlite_version() v').v,
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const t = result.timings;
  console.log(`pack       ${pack}`);
  console.log(`rows       ${result.rows.creatures} creatures, ${result.rows.items} items, ${result.rows.spells} spells, ${result.rows.animations} animations`);
  console.log(`import     parse ${t.parseMs} ms · insert ${t.insertMs} ms · FTS ${t.ftsRebuildMs} ms · trigram ${t.triRebuildMs} ms · total ${t.totalMs} ms (${t.totalWithTrigramMs} with trigram)`);
  console.log(`database   ${(result.dbBytes / 1048576).toFixed(2)} MiB`);
  console.log(`queries    search p50 ${search.p50} / p95 ${search.p95} ms · count p95 ${count.p95} · facet p95 ${facet.p95} · sort p95 ${sortHp.p95} · trigram p95 ${trigram.p95}`);
  console.log(`checks     B1-10 → ${result.checks.b1_10.join(', ') || 'NO MATCH'} · Dragon ${result.checks.dragonRows} rows · duplicate-name rows ${result.checks.duplicateNameRows} · over-cap fire 125 ${result.checks.overCapFire125} rows`);
  console.log(`sqlite     ${result.sqlite}`);
}
