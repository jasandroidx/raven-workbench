/**
 * Play: the animation bench and the sound viewer, reading the card the server already serves.
 *
 * Four tabs, one local library: creature facings decoded from the card's PNG sets, the card's
 * BAM/BAMC strips decoded by this repo's BAM decoder, spells beside their own `.spl` facts, and
 * the card's WAV/WAVC clips. Nothing is uploaded; no service is called.
 */
import { useEffect, useMemo, useState } from 'react';
import { HardDrive, Loader2, Music, Sparkles, Swords, Wand2 } from 'lucide-react';
import { DEFAULT_SORT, EMPTY_FILTERS, type ImportSummary, type QueryResponse } from '@/catalog/protocol';
import type { CatalogHandle } from '@/features/browse/useCatalog';
import { displayName } from '@/features/browse/format';
import {
  fetchCardFrameSets,
  type CardFrameSet,
  type CardLibrary,
} from '@/features/forge/card';
import { clearCardCache, getCardData } from '@/lib/cardCache';
import { groupCreatureSets } from './facings';
import { BamTab } from './BamTab';
import { CreaturesTab } from './CreaturesTab';
import { SoundTab } from './SoundTab';
import { SpellTab } from './SpellTab';
import { cn } from '@/lib/utils';

type Tab = 'creature' | 'bam' | 'spell' | 'sound';

const TABS: { key: Tab; label: string; icon: typeof Sparkles; note: string }[] = [
  { key: 'creature', label: 'Creatures', icon: Sparkles, note: 'The card’s creature frame sets, nine real facings' },
  { key: 'bam', label: 'BAMs', icon: Swords, note: 'The card’s BAM strips, decoded in this page' },
  { key: 'spell', label: 'Spells', icon: Wand2, note: 'A spell, its .spl facts, and a cast stage' },
  { key: 'sound', label: 'Sounds', icon: Music, note: 'The card’s WAV and WAVC clips with a waveform' },
];

type Props = {
  summary: ImportSummary | null;
  query: CatalogHandle['query'];
};

export function PlayScreen({ summary, query }: Props) {
  const [tab, setTab] = useState<Tab>('creature');
  const [library, setLibrary] = useState<CardLibrary | null>(null);
  const [frameSets, setFrameSets] = useState<CardFrameSet[] | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  // Bumped by "Try again": the index may have finished writing since the failed read.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Use shared cache so Browse and Play don't fetch independently
        const cached = await getCardData();
        const nextLibrary = cached.forge;
        const nextSets = await fetchCardFrameSets();

        if (cancelled) return;
        if (!nextLibrary) {
          setStatus('unavailable');
          return;
        }
        setLibrary(nextLibrary);
        setFrameSets(nextSets ?? []);
        setStatus('ready');
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : String(caught));
          setStatus('unavailable');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Spell display names come from the pack's CSV rows when one is loaded; the card's own .spl
  // list is the picker either way, so the tab works without a pack import.
  useEffect(() => {
    if (!summary) {
      setNames(new Map());
      return;
    }
    let cancelled = false;
    void query({
      kind: 'spell',
      text: '',
      filters: { ...EMPTY_FILTERS },
      sort: DEFAULT_SORT.spell,
      offset: 0,
      limit: 5000,
    })
      .then((response: QueryResponse | null) => {
        if (cancelled || !response) return;
        const next = new Map<string, string>();
        for (const row of response.rows) {
          const resref = String(row.resref ?? '').toUpperCase();
          if (resref) next.set(resref, displayName(row));
        }
        setNames(next);
      })
      .catch(() => {
        // A missing catalog only costs friendly names, not the tab.
      });
    return () => {
      cancelled = true;
    };
  }, [summary, query]);

  const groups = useMemo(() => groupCreatureSets(frameSets ?? []), [frameSets]);
  const frameCount = useMemo(
    () => (frameSets ?? []).reduce((sum, entry) => sum + entry.frames, 0),
    [frameSets],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-4 border-b border-line px-4">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted">Play</span>
          <span className="font-display text-[16px] leading-none text-bone">
            Animation bench
          </span>
        </div>
        {library && (
          <span className="hidden font-mono text-[10px] text-muted md:inline">
            {library.bams.length} BAMs · {frameCount.toLocaleString('en-US')} frames ·{' '}
            {library.spls.length} spells · {library.wavs.length} sounds
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2.5 py-1 font-mono text-[10px] text-muted">
            <HardDrive size={12} aria-hidden />
            {status === 'ready' ? 'card' : status === 'loading' ? 'reading card…' : 'no card'}
          </span>
        </div>
      </div>

      <nav className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-cabinet px-2" aria-label="Play tabs">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              title={entry.note}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[12px]',
                tab === entry.key ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
              )}
            >
              <Icon size={12} aria-hidden />
              {entry.label}
            </button>
          );
        })}
        <span className="ml-3 hidden font-mono text-[9px] text-muted lg:inline">
          {TABS.find((entry) => entry.key === tab)?.note}
        </span>
      </nav>

      {status === 'loading' ? (
        <div className="flex flex-1 items-center justify-center gap-2 font-mono text-[11px] text-muted">
          <Loader2 size={14} className="animate-spin text-brass" aria-hidden />
          Reading the card’s index…
        </div>
      ) : status === 'unavailable' || !library ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-[440px] border border-line bg-ink p-6 text-center">
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted">No card index</p>
            <h3 className="mt-2 font-display text-[22px] leading-tight text-bone">
              Play reads the card through the local server
            </h3>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              Run <span className="font-mono text-bone">npm run serve</span> (or use the published
              build) with the RAVENBENCH card mounted. Play lists the card’s creature frames, BAMs,
              spells and sounds; nothing leaves this machine.
            </p>
            {error && <p className="mt-2 font-mono text-[10px] text-ember">{error}</p>}
            <p className="mt-2 font-mono text-[9px] leading-relaxed text-muted">
              A 503 means the card index is still being written (it can take up to a minute) or
              the server has no build yet. Try again once it has finished; nothing on the card
              was changed.
            </p>
            <button
              type="button"
              onClick={() => {
                clearCardCache();
                setStatus('loading');
                setReloadKey((key) => key + 1);
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-sm border border-brass bg-raised px-3 py-1.5 text-[11px] text-bone hover:bg-brass/15"
            >
              Try again
            </button>
          </div>
        </div>
      ) : tab === 'creature' ? (
        <CreaturesTab groups={groups} />
      ) : tab === 'bam' ? (
        <BamTab bams={library.bams} />
      ) : tab === 'spell' ? (
        <SpellTab spls={library.spls} bams={library.bams} wavs={library.wavs} names={names} />
      ) : (
        <SoundTab wavs={library.wavs} />
      )}
    </div>
  );
}
