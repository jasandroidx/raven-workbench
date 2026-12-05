import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, type Filters } from '../../protocol';
import { WEAPON_TYPES } from '../labels';
import { buildPredicate, facetSpecs, kindPartition, orderBy, resolveSort } from '../query';
import { analyzeQuery, likePattern, longestToken } from '../search';

const filters = (patch: Partial<Filters> = {}): Filters => ({ ...EMPTY_FILTERS, ...patch });

describe('predicate builder', () => {
  it('binds every user value instead of concatenating it', () => {
    const predicate = buildPredicate('', filters({ classes: ['MAGE', 'FIGHTER'] }));
    expect(predicate.where).toContain('t.class IN (?, ?)');
    expect(predicate.binds).toEqual(['MAGE', 'FIGHTER']);
    expect(predicate.where).not.toContain('MAGE');
  });

  it('drops its own facet clause but keeps the others', () => {
    const predicate = buildPredicate('', filters({ classes: ['MAGE'], races: ['ELF'] }), 'classes');
    expect(predicate.where).not.toContain('t.class IN');
    expect(predicate.where).toContain('t.race IN (?)');
    expect(predicate.binds).toEqual(['ELF']);
  });

  it('maps the named filter to an integer', () => {
    expect(buildPredicate('', filters({ named: 'unnamed' })).binds).toEqual([0]);
    expect(buildPredicate('', filters({ named: 'named' })).binds).toEqual([1]);
    expect(buildPredicate('', filters()).where).not.toContain('has_name');
  });

  it('uses an indexed resref prefix for an unambiguous resref', () => {
    const predicate = buildPredicate('B1-10', filters());
    expect(predicate.where).toContain('r.resref LIKE ?');
    expect(predicate.where).not.toContain('resource_fts MATCH');
    expect(predicate.binds).toEqual(['B1-10%']);

    // A plain word must not take the resref path: `dragon` has to match names too.
    expect(buildPredicate('dragon', filters()).where).toContain('resource_fts MATCH');
  });

  it('uses FTS for long tokens and LIKE for short ones', () => {
    const predicate = buildPredicate('dragon', filters());
    expect(predicate.where).toContain('resource_fts MATCH ?');
    expect(predicate.binds[0]).toBe('"dragon"*');

    const short = buildPredicate('gr', filters());
    expect(short.where).toContain('r.name LIKE ?');
    expect(short.binds).toEqual(['%gr%', '%gr%']);
  });
});

describe('lane partition', () => {
  it('splits items and weapons so no row lands in both', () => {
    const placeholders = WEAPON_TYPES.map(() => '?').join(', ');
    const weapons = kindPartition('weapon');
    const items = kindPartition('item');

    expect(weapons.where).toBe(`t.type_code IN (${placeholders})`);
    expect(weapons.binds).toEqual(WEAPON_TYPES);
    // An item with no type code is not a weapon, so it must stay in the items lane rather
    // than falling out of both (a bare NOT IN drops NULL rows).
    expect(items.where).toContain('t.type_code IS NULL');
    expect(items.where).toContain('NOT IN');
    expect(items.binds).toEqual(WEAPON_TYPES);
  });

  it('leaves the other kinds unpartitioned', () => {
    for (const kind of ['creature', 'spell', 'animation'] as const) {
      expect(kindPartition(kind)).toEqual({ where: '1 = 1', binds: [] });
    }
  });
});

describe('sort allowlist', () => {
  it('resolves known keys', () => {
    expect(resolveSort('creature', { key: 'hp', dir: 'desc' })).toEqual({
      expr: 't.hp',
      dir: 'DESC',
    });
  });

  it('falls back instead of interpolating an unknown key', () => {
    const resolved = resolveSort('creature', { key: 'hp; DROP TABLE resource', dir: 'asc' });
    expect(resolved.expr).toBe('COALESCE(r.name, r.resref) COLLATE NOCASE');
  });

  it('sorts unnamed rows by resref rather than into a null pile', () => {
    expect(orderBy('creature', { key: 'name', dir: 'asc' })).toContain('COALESCE(r.name, r.resref)');
    expect(orderBy('creature', { key: 'hp', dir: 'desc' })).toContain('t.hp IS NULL');
  });
});

describe('facet specs', () => {
  it('returns raw value and materialized label for creatures', () => {
    expect(facetSpecs('creature').map((spec) => spec.key)).toEqual([
      'classes',
      'races',
      'alignments',
    ]);
    expect(facetSpecs('creature')[0].label).toBe('t.class_label');
  });

  it('does not invent facets for animations', () => {
    expect(facetSpecs('animation')).toEqual([]);
  });
});

describe('query analysis', () => {
  it('pins a pasted filename as an exact resref', () => {
    const analyzed = analyzeQuery('AATAQAH.CRE');
    expect(analyzed.exactResref).toBe('AATAQAH');
    expect(analyzed.ftsMatch).toBe('"AATAQAH"*');
  });

  it('keeps hyphens and quotes prefix terms', () => {
    const analyzed = analyzeQuery('B1-10');
    expect(analyzed.ftsMatch).toBe('"B1-10"*');
    expect(analyzed.exactResref).toBe('B1-10');
    expect(analyzed.resrefLike).toBe('B1-10');
  });

  it('does not treat an ordinary word as a resref', () => {
    expect(analyzeQuery('dragon').resrefLike).toBeNull();
    expect(analyzeQuery('AATAQAH').resrefLike).toBeNull();
  });

  it('routes short tokens to LIKE', () => {
    const analyzed = analyzeQuery('gr');
    expect(analyzed.ftsMatch).toBe('');
    expect(analyzed.shortTokens).toEqual(['gr']);
  });

  it('escapes LIKE wildcards', () => {
    expect(likePattern('50%')).toBe('%50\\%%');
  });

  it('gives the trigram retry the longest token', () => {
    expect(longestToken(['a', 'dragon', 'red'])).toBe('dragon');
  });
});
