/**
 * Dev-only measurement for A5/A6. The twenty queries are fixed so a repeated warm query
 * cannot hide a slow one. Production builds drop this file entirely.
 */
import type { CatalogClient } from './client';
import { EMPTY_FILTERS, type Kind, type QueryResponse } from './protocol';

const MIX: { kind: Kind; text: string; expectMin: number }[] = [
  { kind: 'creature', text: 'dragon', expectMin: 1 },
  { kind: 'creature', text: 'aataqah', expectMin: 1 },
  { kind: 'creature', text: 'slave', expectMin: 1 },
  { kind: 'creature', text: 'guard', expectMin: 1 },
  { kind: 'creature', text: 'ogre', expectMin: 1 },
  { kind: 'creature', text: 'wizard', expectMin: 1 },
  { kind: 'creature', text: 'lich', expectMin: 1 },
  { kind: 'creature', text: 'golem', expectMin: 1 },
  { kind: 'creature', text: 'drag', expectMin: 1 },
  { kind: 'creature', text: 'aata', expectMin: 1 },
  { kind: 'creature', text: 'gr', expectMin: 1 },
  { kind: 'creature', text: 'bo', expectMin: 1 },
  { kind: 'creature', text: 'AATAQAH.CRE', expectMin: 1 },
  { kind: 'item', text: 'B1-10', expectMin: 2 },
  { kind: 'item', text: 'sword', expectMin: 1 },
  { kind: 'spell', text: 'fire', expectMin: 1 },
  { kind: 'spell', text: 'magic missile', expectMin: 1 },
  { kind: 'item', text: 'ring', expectMin: 1 },
  { kind: 'spell', text: 'heal', expectMin: 1 },
  { kind: 'animation', text: 'msnkg', expectMin: 1 },
];

export type PerfReport = {
  count: number;
  p50: number;
  p95: number;
  max: number;
  failures: string[];
  results: { query: string; total: number; ms: number }[];
};

type PerfGlobal = {
  __catalogPerf?: { run: (repeats?: number) => Promise<PerfReport> };
};

export function installPerf(client: CatalogClient): void {
  if (!import.meta.env.DEV) return;
  const target = window as unknown as PerfGlobal;
  target.__catalogPerf = {
    async run(repeats = 1): Promise<PerfReport> {
      const results: PerfReport['results'] = [];
      const failures: string[] = [];
      for (let pass = 0; pass < Math.max(1, repeats); pass += 1) {
        for (const entry of MIX) {
          const response: QueryResponse = await client.query({
            kind: entry.kind,
            text: entry.text,
            filters: EMPTY_FILTERS,
            sort: entry.kind === 'animation' ? { key: 'frames', dir: 'desc' } : { key: 'name', dir: 'asc' },
            offset: 0,
            limit: 50,
          });
          results.push({ query: entry.text, total: response.total, ms: response.ms });
          if (pass === 0 && response.total < entry.expectMin) {
            failures.push(`${entry.kind} "${entry.text}" returned ${response.total}`);
          }
        }
      }
      const times = results.map((result) => result.ms).sort((a, b) => a - b);
      const pick = (p: number) => times[Math.min(times.length - 1, Math.floor(p * times.length))] ?? 0;
      const report: PerfReport = {
        count: times.length,
        p50: pick(0.5),
        p95: pick(0.95),
        max: times[times.length - 1] ?? 0,
        failures,
        results,
      };
      console.table(report.results);
      console.info(
        `[catalog] ${report.count} queries: p50 ${report.p50} ms · p95 ${report.p95} ms · max ${report.max} ms`,
        report.failures.length ? `failures: ${report.failures.join(', ')}` : 'no count failures',
      );
      return report;
    },
  };
}
