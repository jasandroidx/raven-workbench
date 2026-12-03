import { useCallback, useEffect, useMemo, useState } from 'react';
import { FolderOpen, HardDrive, Images, Search } from 'lucide-react';
import {
  buildLibrary,
  creatureSet,
  libraryCounts,
  spellLinks,
  spellSets,
  type AssetLibrary,
  type FrameSet,
} from '@/catalog/assets';
import {
  DEFAULT_SORT,
  EMPTY_FILTERS,
  type ImportSummary,
  type Kind,
  type QueryResponse,
  type Row,
} from '@/catalog/protocol';
import type { AssetPick, CatalogHandle } from '@/features/browse/useCatalog';
import { displayName } from '@/features/browse/format';
import {
  fetchCardFrameFiles,
  fetchCardFrameSets,
  type CardFrameSet,
} from '@/features/forge/card';
import { cn } from '@/lib/utils';
import {
  FramePlayer,
  FrameStrip,
  Transport,
  prefersReducedMotion,
  usePlayback,
} from './FramePlayer';

export type BenchTab = 'spell' | 'creature' | 'set';
export type BenchRequest = { tab: BenchTab; resref: string; name?: string } | null;

type Props = {
  library: AssetLibrary | null;
  summary: ImportSummary | null;
  query: CatalogHandle['query'];
  request: BenchRequest;
  onChooseAssets: () => void;
  onOpenNotes: () => void;
  /** What the last frame-folder pick contributed, or null before one. */
  assetPick: AssetPick | null;
  onDismissAssetPick: () => void;
};

type BenchRow = {
  key: string;
  name: string;
  resref: string;
  frames: number;
  sets: number;
  note: string | null;
};

type Selection = { tab: BenchTab; resref: string; name: string };

const TABS: { key: BenchTab; label: string }[] = [
  { key: 'spell', label: 'Spells' },
  { key: 'creature', label: 'Creatures' },
  { key: 'set', label: 'All sets' },
];

const RATES = [6, 12, 15, 30];

/** `1 set`, `2 sets`: a report that says "1 sets" reads like a bug. */
function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

export function BenchScreen({
  library: pickedLibrary,
  summary,
  query,
  request,
  onChooseAssets,
  onOpenNotes,
  assetPick,
  onDismissAssetPick,
}: Props) {
  const [cardLibrary, setCardLibrary] = useState<AssetLibrary | null>(null);
  const [cardSets, setCardSets] = useState<CardFrameSet[]>([]);
  const [cardStem, setCardStem] = useState<string | null>(null);
  const [cardStatus, setCardStatus] = useState<
    'idle' | 'loading' | 'ready' | 'unavailable' | 'error'
  >('idle');
  const [cardError, setCardError] = useState<string | null>(null);
  const pickedSets = pickedLibrary?.sets.size ?? 0;
  const library = cardLibrary ?? pickedLibrary;
  const counts = libraryCounts(library);

  // The server already knows where the card is, so the Bench does not need a folder picker
  // for the common case. It loads one playable set at a time; the select switches sets.
  const loadCardSet = useCallback(
    async (stem?: string) => {
      setCardStatus('loading');
      setCardError(null);
      try {
        let sets = cardSets;
        if (sets.length === 0) {
          const listed = await fetchCardFrameSets();
          if (listed === null) {
            setCardStatus('unavailable');
            return;
          }
          sets = listed.filter((entry) => entry.frames > 0);
          setCardSets(sets);
        }
        const chosen =
          (stem ? sets.find((entry) => entry.stem === stem) : null) ??
          sets.find((entry) => entry.stem === 'MDR21500') ??
          sets[0];
        if (!chosen) throw new Error('the card has no frame sets');
        const files = await fetchCardFrameFiles(chosen);
        const next = buildLibrary(
          files.map((file) => ({ path: `icons/creatures/${file.name}`, file })),
        );
        if (next.sets.size === 0) throw new Error(`no PNG frames were read for ${chosen.stem}`);
        setCardLibrary(next);
        setCardStem(chosen.stem);
        setSelection({ tab: 'set', resref: chosen.stem, name: chosen.stem });
        setTab('set');
        setOption(0);
        setIndex(0);
        setPlaying(!prefersReducedMotion());
        setCardStatus('ready');
      } catch (error) {
        setCardStatus('error');
        setCardError(error instanceof Error ? error.message : String(error));
      }
    },
    [cardSets],
  );

  useEffect(() => {
    // The parent passes an empty library before anything is picked; that is not a reason to
    // discard the card set that just loaded. Only a real picked frame set wins over it.
    if (pickedSets > 0) setCardLibrary(null);
  }, [pickedSets]);

  useEffect(() => {
    if (pickedSets > 0 || cardLibrary || cardStatus !== 'idle') return;
    void loadCardSet();
  }, [pickedSets, cardLibrary, cardStatus, loadCardSet]);
  // A request arrives with the mode switch: start on its tab and specimen so the automatic
  // first-row pick cannot replace the row the inspector asked for.
  const [tab, setTab] = useState<BenchTab>(() => request?.tab ?? (library?.map ? 'spell' : 'set'));
  const [selection, setSelection] = useState<Selection | null>(() =>
    request
      ? { tab: request.tab, resref: request.resref, name: request.name ?? request.resref }
      : null,
  );
  const [search, setSearch] = useState('');
  const [spells, setSpells] = useState<Row[] | null>(null);
  const [creatures, setCreatures] = useState<Row[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [option, setOption] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [onion, setOnion] = useState(false);

  const load = useCallback(
    (kind: Kind, done: (rows: Row[]) => void) => {
      setCatalogError(null);
      void query({
        kind,
        text: '',
        filters: { ...EMPTY_FILTERS },
        sort: DEFAULT_SORT[kind],
        offset: 0,
        limit: 5000,
      }).then((response: QueryResponse | null) => {
        if (response) done(response.rows);
        else setCatalogError('The catalog worker is not ready.');
      }).catch((error: unknown) => {
        setCatalogError(error instanceof Error ? error.message : String(error));
      });
    },
    [query],
  );

  // The bench lists only rows that resolve to a frame set, so both catalogs are
  // fetched once and joined against the folder on the client.
  useEffect(() => {
    if (!summary || tab !== 'spell') return;
    setSpells(null);
    load('spell', setSpells);
  }, [summary, tab, load]);

  useEffect(() => {
    if (!summary || tab !== 'creature') return;
    setCreatures(null);
    load('creature', setCreatures);
  }, [summary, tab, load]);

  useEffect(() => {
    if (!request) return;
    setTab(request.tab);
    setSelection({ tab: request.tab, resref: request.resref, name: request.name ?? request.resref });
    setOption(0);
    setIndex(0);
  }, [request]);

  const rows = useMemo<BenchRow[]>(() => {
    if (tab === 'spell') {
      const list = spells ?? [];
      return list
        .map((row): BenchRow | null => {
          const resref = String(row.resref ?? '');
          const mapped = spellSets(library, resref);
          const links = spellLinks(library, resref);
          // A linked BAM without frames in this folder cannot be played; listing it would
          // send someone to a dead end. The inspector still names the link when it is real.
          if (mapped.length === 0) return null;
          return {
            key: resref,
            name: displayName(row),
            resref,
            frames: mapped.reduce((sum, entry) => sum + entry.set.frames.length, 0),
            sets: mapped.length,
            note: links.length > 1 ? `${links.length} BAMs linked` : null,
          };
        })
        .filter((row): row is BenchRow => row !== null)
        .sort((left, right) => left.name.localeCompare(right.name));
    }
    if (tab === 'creature') {
      const list = creatures ?? [];
      return list
        .map((row): BenchRow | null => {
          const resref = String(row.resref ?? '');
          const set = creatureSet(library, resref);
          if (!set) return null;
          return {
            key: resref,
            name: displayName(row),
            resref,
            frames: set.frames.length,
            sets: 1,
            note: null,
          };
        })
        .filter((row): row is BenchRow => row !== null)
        .sort((left, right) => left.name.localeCompare(right.name));
    }
    return [...(library?.sets.values() ?? [])]
      .map((set) => ({
        key: set.stem,
        name: set.stem,
        resref: set.stem,
        frames: set.frames.length,
        sets: 1,
        note: set.folder.split('/').slice(-2).join('/'),
      }))
      .sort((left, right) => left.resref.localeCompare(right.resref));
  }, [tab, spells, creatures, library]);

  /** Linked is the map's count; playable is what the folder can actually draw. */
  const spellCoverage = useMemo(() => {
    let linked = 0;
    let playable = 0;
    for (const row of spells ?? []) {
      const resref = String(row.resref ?? '');
      if (spellLinks(library, resref).length > 0) linked += 1;
      if (spellSets(library, resref).length > 0) playable += 1;
    }
    return { linked, playable };
  }, [spells, library]);

  /** How many creature resrefs actually resolve to a set in the picked folder. */
  const creatureCoverage = useMemo(() => {
    if (!creatures) return null;
    let matched = 0;
    for (const row of creatures) {
      if (creatureSet(library, String(row.resref ?? ''))) matched += 1;
    }
    return { matched, total: creatures.length };
  }, [creatures, library]);

  // Nothing selected yet: the first row is a better first impression than an empty stage.
  useEffect(() => {
    if (selection || rows.length === 0) return;
    const first = rows[0];
    setSelection({ tab, resref: first.resref, name: first.name });
    setIndex(0);
  }, [rows, selection, tab]);

  const entries = useMemo(() => {
    if (!selection || !library) return [] as { label: string; set: FrameSet }[];
    if (selection.tab === 'spell') {
      return spellSets(library, selection.resref).map((entry) => ({
        label: entry.link.source ? `${entry.link.source} · ${entry.set.stem}` : entry.set.stem,
        set: entry.set,
      }));
    }
    if (selection.tab === 'creature') {
      const set = creatureSet(library, selection.resref);
      return set ? [{ label: 'sprite', set }] : [];
    }
    const set = library.sets.get(selection.resref.toUpperCase());
    return set ? [{ label: set.folder.split('/').pop() ?? 'set', set }] : [];
  }, [selection, library]);

  const active = entries[Math.min(option, Math.max(0, entries.length - 1))]?.set ?? null;
  const linked = selection?.tab === 'spell' ? spellLinks(library, selection.resref) : [];

  useEffect(() => {
    setIndex(0);
    setPlaying(!prefersReducedMotion());
  }, [selection?.resref, active?.stem]);

  usePlayback({
    count: active?.frames.length ?? 0,
    fps,
    playing,
    loop,
    index,
    onIndex: setIndex,
    onPlaying: setPlaying,
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;
      if (target && target.isContentEditable) return;
      // The strip has its own arrow/Home/End handler; stepping here as well moves twice.
      if (target && target.closest('[role="slider"]')) return;
      if (!active) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((value) => Math.max(0, value - (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((value) => Math.min(active.frames.length - 1, value + (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'Home') {
        event.preventDefault();
        setIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setIndex(active.frames.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(needle) || row.resref.toLowerCase().includes(needle),
    );
  }, [rows, search]);

  const totalFrames = filtered.reduce((sum, row) => sum + row.frames, 0);
  // The Spells and Creatures tabs join worker rows to the folder; with no pack there are
  // no rows to join, and that is different from a slow query.
  const needsPack = !summary && (tab === 'spell' || tab === 'creature');
  const catalogFailed = Boolean(catalogError) && (tab === 'spell' || tab === 'creature');
  const loadingCatalog =
    Boolean(summary) &&
    !catalogFailed &&
    ((tab === 'spell' && spells === null) || (tab === 'creature' && creatures === null));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-4 border-b border-line px-4">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted">Animation bench</span>
          <span className="font-display text-[16px] leading-none text-bone">
            {selection?.name ?? 'No specimen'}
          </span>
        </div>
        <span className="hidden font-mono text-[10px] text-muted md:inline">
          {counts.sets.toLocaleString('en-US')} {counts.sets === 1 ? 'set' : 'sets'} ·{' '}
          {counts.frames.toLocaleString('en-US')} {counts.frames === 1 ? 'frame' : 'frames'}{' '}
          {cardLibrary ? 'from the card' : 'in this folder'}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {cardStatus === 'loading' && (
            <span className="font-mono text-[9px] text-muted">Loading card…</span>
          )}
          {cardSets.length > 0 && (
            <label className="flex items-center gap-1 font-mono text-[9px] text-muted">
              <span className="sr-only">Card frame set</span>
              <select
                value={cardStem ?? ''}
                onChange={(event) => {
                  const stem = event.target.value;
                  if (stem) void loadCardSet(stem);
                }}
                aria-label="Card frame set"
                className="h-7 max-w-[136px] rounded-sm border border-line bg-ink px-1 text-[10px] text-bone focus:border-brass focus:outline-none"
              >
                {cardSets.map((entry) => (
                  <option key={entry.stem} value={entry.stem}>
                    {entry.stem}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => void loadCardSet(cardStem ?? undefined)}
            className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2.5 py-1 text-[11px] text-bone hover:border-brass"
            title="Load a frame set from the card the server can see"
          >
            <HardDrive size={12} aria-hidden />
            Card
          </button>
          <button
            type="button"
            onClick={onChooseAssets}
            className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong px-2.5 py-1 text-[11px] text-bone hover:border-brass"
            title="Pick the folder that holds icons/ and the spell→animation map"
          >
            <Images size={12} aria-hidden />
            Frame folder
          </button>
        </div>
      </div>

      {cardError && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b border-line bg-ember/10 px-4 py-1.5 font-mono text-[9px] text-bone"
        >
          <span className="uppercase tracking-[0.14em] text-ember">Card</span>
          <span className="min-w-0 truncate">{cardError}</span>
        </div>
      )}

      {assetPick && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 flex-col gap-0.5 border-b border-line bg-cabinet px-4 py-1.5 text-[10px]"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="shrink-0 font-mono uppercase tracking-[0.14em] text-brass">
              Frame pick
            </span>
            <span className="min-w-0 truncate font-mono text-bone">{assetPick.label}</span>
            <span className={cn('shrink-0', assetPick.sets === 0 ? 'text-ember' : 'text-muted')}>
              {plural(assetPick.sets, 'set')} · {plural(assetPick.frames, 'frame')} ·{' '}
              {plural(assetPick.images, 'PNG')}
            </span>
            <span className={assetPick.map ? 'shrink-0 text-muted' : 'shrink-0 text-ember'}>
              {assetPick.map
                ? `map links ${plural(assetPick.map.spells, 'spell')}`
                : 'no spell→animation map (needs spell_resref + bam_resref)'}
            </span>
            <button
              type="button"
              onClick={onDismissAssetPick}
              className="ml-auto shrink-0 text-muted hover:text-bone"
              aria-label="Dismiss frame folder report"
            >
              ×
            </button>
          </div>
          {assetPick.sets === 0 && (
            <p className="font-mono text-[9px] text-muted">
              No &lt;BAM&gt;_fN.png under this pick. Frames usually sit in icons/creatures or
              art/creatures, with the map in parsed/.
            </p>
          )}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_296px]">
        <aside className="flex min-h-0 flex-col border-r border-line bg-cabinet">
          <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2">
            {TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key);
                  setSelection(null);
                  setSearch('');
                }}
                aria-pressed={tab === item.key}
                className={cn(
                  'h-6 rounded-sm px-2 text-[11px]',
                  tab === item.key
                    ? 'bg-raised text-bone'
                    : 'text-muted hover:text-bone',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative shrink-0 border-b border-line px-2 py-2">
            <Search
              size={12}
              aria-hidden
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter this list"
              aria-label="Filter the animation list"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-7 pr-2 text-[11px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
                {catalogFailed
                  ? 'The catalog query failed.'
                  : needsPack
                  ? 'Load the data pack to list these rows.'
                  : loadingCatalog
                  ? 'Loading the catalog…'
                  : search.trim()
                  ? 'No row matches this filter.'
                  : tab === 'spell'
                  ? library?.map
                    ? 'No spell with frames in this folder.'
                    : 'No spell→animation map in this folder.'
                  : tab === 'creature'
                    ? 'No creature sprites in this folder.'
                    : 'No frame sets indexed.'}
              </p>
            ) : (
              filtered.map((row) => {
                const selected = selection?.tab === tab && selection.resref === row.resref;
                return (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => {
                      setSelection({ tab, resref: row.resref, name: row.name });
                      setOption(0);
                    }}
                    aria-pressed={selected}
                    className={cn(
                      'flex w-full items-baseline gap-2 border-b border-line/50 px-3 py-2 text-left',
                      selected ? 'bg-raised' : 'hover:bg-raised/60',
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          'block truncate text-[12px]',
                          selected ? 'text-bone' : 'text-bone/90',
                        )}
                      >
                        {row.name}
                      </span>
                      <span className="block truncate font-mono text-[9px] text-muted">
                        {row.resref}
                        {row.note ? ` · ${row.note}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                      {row.frames}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="shrink-0 border-t border-line px-3 py-2 font-mono text-[9px] text-muted">
            {filtered.length.toLocaleString('en-US')}{' '}
            {filtered.length === 1 ? 'row' : 'rows'} ·{' '}
            {totalFrames.toLocaleString('en-US')} frames
            {tab === 'creature' && creatureCoverage && (
              <span className="mt-0.5 block text-muted/70">
                {creatureCoverage.matched.toLocaleString('en-US')} of{' '}
                {creatureCoverage.total.toLocaleString('en-US')} creatures have a sprite set
              </span>
            )}
          </div>
        </aside>

        <section className="flex min-h-0 flex-col">
          <div className="flex min-h-0 flex-1 flex-col p-3">
            {!library ? (
              <EmptyStage
                title="Point the bench at the frame folder"
                body="Frames are read from the folder you pick: <BAM>_f0.png, <BAM>_f1.png, … under icons/creatures, and the spell→animation map (columns spell_resref … bam_resref) beside it. Pick the extraction folder itself — the workbench looks inside it. Nothing is copied into the app."
                action="Choose frame folder"
                onAction={onChooseAssets}
              />
            ) : !selection ? (
              catalogFailed ? (
                <EmptyStage
                  title="The catalog query failed"
                  body={catalogError ?? ''}
                />
              ) : needsPack ? (
                <EmptyStage
                  title="The bench needs the data pack"
                  body="The frames come from the folder; the record rows come from the CSVs. Load the pack once (Browse → Choose folder) and the Spells and Creatures tabs fill in. All sets plays the folder without a pack."
                />
              ) : loadingCatalog ? (
                <EmptyStage
                  title="Loading the catalog"
                  body="Reading the rows once, then joining them to the frame sets in this folder."
                />
              ) : tab === 'spell' && !library.map ? (
                <EmptyStage
                  title="Spells need the animation map"
                  body="Add parsed/spell_animations.csv to the folder (columns spell_resref … bam_resref). The map is matched by its columns, so the file name can differ. The bench then links each spell to the BAM frames beside it."
                  action="Choose frame folder"
                  onAction={onChooseAssets}
                />
              ) : tab === 'spell' && library.map && rows.length === 0 ? (
                <EmptyStage
                  title="The map is here, the frames are not"
                  body={`The map links ${counts.mapSpells.toLocaleString('en-US')} spells, but none of their BAMs has a frame set in this folder. Add the rendered <BAM>_fN.png frames beside the map.`}
                  action="Choose frame folder"
                  onAction={onChooseAssets}
                />
              ) : tab === 'creature' && rows.length === 0 ? (
                <EmptyStage
                  title="No creature sprite sets"
                  body={`${
                    creatureCoverage
                      ? `${creatureCoverage.matched.toLocaleString('en-US')} of ${creatureCoverage.total.toLocaleString('en-US')} creature resrefs have a set in this folder. `
                      : ''
                  }A creature's frames are read only as <CRE resref>_f0.png, <CRE resref>_f1.png, … under the frame folder. The extraction does not map creatures to animation codes, so this build never guesses a set.`}
                  action="Choose frame folder"
                  onAction={onChooseAssets}
                />
              ) : (
                <EmptyStage
                  title="Pick a specimen"
                  body="Choose a spell, a creature or a raw frame set on the left. The stage plays the folder's PNG frames; the manifest only supplies counts."
                />
              )
            ) : active ? (
              <>
                <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-muted">
                    {selection.tab === 'spell' ? 'Spell' : selection.tab === 'creature' ? 'Creature' : 'Frame set'}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    {selection.resref}
                    {active ? ` · ${active.stem}` : ''}
                  </span>
                  <span className="font-mono text-[10px] text-muted">
                    {active.frames.length} frames · {active.folder}
                  </span>
                  {entries.length > 1 && (
                    <span className="ml-auto flex flex-wrap gap-1">
                      {entries.map((entry, position) => (
                        <button
                          key={`${entry.label}-${position}`}
                          type="button"
                          onClick={() => setOption(position)}
                          aria-pressed={position === option}
                          className={cn(
                            'rounded-sm border px-1.5 py-0.5 font-mono text-[10px]',
                            position === option
                              ? 'border-brass text-bone'
                              : 'border-line text-muted hover:text-bone',
                          )}
                        >
                          {entry.label}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
                <FramePlayer set={active} index={index} onion={onion} className="min-h-0 flex-1" />
                <div className="mt-2 flex items-center gap-2">
                  <Transport
                    index={index}
                    total={active.frames.length}
                    playing={playing}
                    onIndex={setIndex}
                    onPlaying={setPlaying}
                  />
                  <FrameStrip set={active} index={index} onIndex={setIndex} />
                </div>
                <div className="mt-2 xl:hidden">
                  <Controls
                    fps={fps}
                    onFps={setFps}
                    loop={loop}
                    onLoop={setLoop}
                    onion={onion}
                    onOnion={setOnion}
                    set={active}
                    compact
                  />
                </div>
              </>
            ) : selection.tab === 'spell' ? (
              <EmptyStage
                title={
                  library.map ? 'The map has this spell, but not its frames' : 'No spell→animation map'
                }
                body={
                  !library.map
                    ? 'This folder has no spell→animation map, so the bench cannot link a spell to a BAM. Add parsed/spell_animations.csv beside the frames.'
                    : linked.length > 0
                    ? `The map links ${linked.length} BAM${linked.length === 1 ? '' : 's'} (${linked
                        .map((link) => link.bam)
                        .join(', ')}), but none of those frame sets is in the folder you picked.`
                    : 'No row in the map names this spell.'
                }
                action="Choose frame folder"
                onAction={onChooseAssets}
              />
            ) : (
              <EmptyStage
                title={`No sprite set named ${selection.resref}`}
                body="Creature sprites are read from <CRE resref>_f0.png … under the frame folder. The extraction does not map creatures to animation codes, so this build never guesses a set."
                action="Choose frame folder"
                onAction={onChooseAssets}
              />
            )}
          </div>
        </section>

        <aside className="hidden min-h-0 flex-col border-l border-line bg-cabinet xl:flex">
          <Controls
            fps={fps}
            onFps={setFps}
            loop={loop}
            onLoop={setLoop}
            onion={onion}
            onOnion={setOnion}
            set={active}
          />
          <div className="mt-auto border-t border-line px-4 py-3 text-[10px] leading-relaxed text-muted/80">
            <p>
              Frames are the folder's PNGs, played at a preview rate. The extraction does not carry
              fps, direction or action names, so nothing here is labelled as one.
            </p>
            <p className="mt-2">
              {counts.mapRows > 0
                ? `${counts.mapRows.toLocaleString('en-US')} map rows over ${counts.mapSpells.toLocaleString('en-US')} spells, from ${library?.map?.fileName}. ${spellCoverage.playable.toLocaleString('en-US')} of ${spellCoverage.linked.toLocaleString('en-US')} linked spells have frames here.`
                : 'No spell→animation map read. Add parsed/spell_animations.csv to the folder to link spells to their BAMs.'}
            </p>
            <button
              type="button"
              onClick={onOpenNotes}
              disabled={!summary}
              className="mt-2 underline-offset-2 enabled:hover:text-bone enabled:hover:underline disabled:opacity-40"
            >
              Data notes
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Controls({
  fps,
  onFps,
  loop,
  onLoop,
  onion,
  onOnion,
  set,
  compact = false,
}: {
  fps: number;
  onFps: (value: number) => void;
  loop: boolean;
  onLoop: (value: boolean) => void;
  onion: boolean;
  onOnion: (value: boolean) => void;
  set: FrameSet | null;
  compact?: boolean;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', compact ? '' : 'px-4 py-3')}>
      <label className="flex items-center gap-2 text-[10px] text-muted">
        Preview fps
        <span className="flex overflow-hidden rounded-sm border border-line">
          {RATES.map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => onFps(rate)}
              aria-pressed={fps === rate}
              className={cn(
                'px-1.5 py-0.5 font-mono text-[10px]',
                fps === rate ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
              )}
            >
              {rate}
            </button>
          ))}
        </span>
      </label>
      <Toggle label="Loop" value={loop} onChange={onLoop} />
      <Toggle label="Onion" value={onion} onChange={onOnion} />
      {!compact && set && (
        <p className="w-full border-t border-line pt-2 font-mono text-[9px] leading-relaxed text-muted">
          {set.stem}
          <br />
          {set.frames.length} frames · {set.folder}
        </p>
      )}
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      className={cn(
        'rounded-sm border px-1.5 py-0.5 text-[10px]',
        value ? 'border-brass text-bone' : 'border-line text-muted hover:text-bone',
      )}
    >
      {label}
    </button>
  );
}

function EmptyStage({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex min-h-[280px] flex-1 items-center justify-center border border-line bg-ink p-6">
      <div className="max-w-[420px] text-center">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Specimen plate</p>
        <h3 className="mt-2 font-display text-[22px] leading-tight text-bone">{title}</h3>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">{body}</p>
        {action && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="mt-4 inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-1.5 text-[11px] text-bone hover:border-brass"
          >
            <FolderOpen size={13} aria-hidden />
            {action}
          </button>
        )}
      </div>
    </div>
  );
}

