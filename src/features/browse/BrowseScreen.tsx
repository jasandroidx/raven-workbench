import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { FolderOpen, Loader2, Volume2 } from 'lucide-react';
import type { RecordResponse } from '@/catalog/client';
import { libraryCounts } from '@/catalog/assets';
import { WEAPON_TYPES } from '@/catalog/worker/labels';
import {
  DEFAULT_SORT,
  EMPTY_FILTERS,
  type FacetBucket,
  type Filters,
  type Kind,
  type QueryResponse,
  type Sort,
} from '@/catalog/protocol';
import type { Mode } from '@/modes';
import { BenchScreen, type BenchRequest } from '@/features/bench/BenchScreen';
import { PlayScreen } from '@/features/play/PlayScreen';
import { ForgeScreen } from '@/features/forge/ForgeScreen';
import { VoiceShelf } from '@/features/voices/VoiceShelf';
import { fetchCardLibrary as fetchVoiceLibrary } from '@/features/forge/card';
import { loadPackFromCard } from '@/lib/cardLibrary';
import { getCardData } from '@/lib/cardCache';
import { SAMPLE_SOUNDS, SAMPLE_SPRITES } from '@/lib/samples';
import { cn } from '@/lib/utils';
import { COLUMNS } from './columns';
import { DataNotes } from './DataNotes';
import { EmptyPack } from './EmptyPack';
import { FilterPanel } from './FilterPanel';
import { Inspector, InspectorSheet } from './Inspector';
import { LibraryRail } from './LibraryRail';
import { ResultTable } from './ResultTable';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';
import { KIND_PLURAL } from './format';
import { useCatalog, type CatalogHandle } from './useCatalog';
import { usePackPicker } from './usePackPicker';
import { readUrl, writeUrl } from './url-state';

type State = {
  mode: Mode;
  kind: Kind;
  text: string;
  committed: string;
  filters: Filters;
  sort: Sort;
  selected: string | null;
};

type Action =
  | { type: 'mode'; mode: Mode }
  | { type: 'kind'; kind: Kind }
  | { type: 'text'; text: string }
  | { type: 'commit'; text: string }
  | { type: 'toggle'; key: keyof Filters; value: string | number }
  | { type: 'named'; value: Filters['named'] }
  | { type: 'weapons' }
  | { type: 'clearFilters' }
  | { type: 'clearOne'; key: keyof Filters; value?: string | number }
  | { type: 'sort'; key: string }
  | { type: 'select'; resref: string | null };

function initial(): State {
  const fromUrl = readUrl(window.location.search);
  const kind = fromUrl.kind ?? 'creature';
  const modeParam = new URLSearchParams(window.location.search).get('mode');
  const mode: Mode =
    modeParam === 'Play'
      ? 'Play'
      : modeParam === 'Bench'
        ? 'Bench'
        : modeParam === 'Forge'
          ? 'Forge'
          : 'Browse';
  return {
    mode,
    kind,
    text: fromUrl.text ?? '',
    committed: fromUrl.text ?? '',
    filters: fromUrl.filters ?? { ...EMPTY_FILTERS },
    sort: fromUrl.sort ?? DEFAULT_SORT[kind],
    selected: fromUrl.selected ?? null,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'mode':
      return { ...state, mode: action.mode };
    case 'kind':
      return {
        ...state,
        kind: action.kind,
        filters: { ...EMPTY_FILTERS },
        sort: DEFAULT_SORT[action.kind],
        selected: null,
      };
    case 'text':
      return { ...state, text: action.text };
    case 'commit':
      return { ...state, committed: action.text };
    case 'toggle': {
      const values = state.filters[action.key];
      if (!Array.isArray(values)) return state;
      const list = values as (string | number)[];
      const next = list.includes(action.value)
        ? list.filter((item) => item !== action.value)
        : [...list, action.value];
      return { ...state, filters: { ...state.filters, [action.key]: next } };
    }
    case 'named':
      return { ...state, filters: { ...state.filters, named: action.value } };
    case 'weapons':
      return {
        ...state,
        kind: 'item',
        selected: null,
        sort: DEFAULT_SORT.item,
        filters: { ...EMPTY_FILTERS, itemTypes: WEAPON_TYPES },
      };
    case 'clearFilters':
      return { ...state, filters: { ...EMPTY_FILTERS } };
    case 'clearOne': {
      if (action.key === 'named') {
        return { ...state, filters: { ...state.filters, named: 'any' } };
      }
      const values = state.filters[action.key];
      if (!Array.isArray(values)) return state;
      const next = (values as (string | number)[]).filter((item) => item !== action.value);
      return { ...state, filters: { ...state.filters, [action.key]: next } };
    }
    case 'sort': {
      if (state.sort.key === action.key) {
        return { ...state, sort: { key: action.key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' } };
      }
      return { ...state, sort: { key: action.key, dir: 'asc' } };
    }
    case 'select':
      return { ...state, selected: action.resref };
    default:
      return state;
  }
}

export function BrowseScreen() {
  const [state, dispatch] = useReducer(reducer, undefined, initial);
  const catalog = useCatalog();
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [record, setRecord] = useState<RecordResponse | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [voicesOpen, setVoicesOpen] = useState(false);
  const [benchRequest, setBenchRequest] = useState<BenchRequest>(null);
  const [showLoad, setShowLoad] = useState(false);
  /** Where the loaded pack came from, when the built server supplied it. */
  const [cardNote, setCardNote] = useState<string | null>(null);
  /** Items whose ITEMTYPE.IDS code is a weapon; null until the count query answers. */
  const [weaponCount, setWeaponCount] = useState<number | null>(null);
  /** Clips the server can see on a card; the generated samples are counted separately. */
  const [cardVoiceCount, setCardVoiceCount] = useState(0);
  /** Increments to ask the Forge to load the sample library. */
  const [autoSamples, setAutoSamples] = useState(0);
  /** Increments to ask the Forge to open the card index. */
  const [cardFramesRequest, setCardFramesRequest] = useState(0);
  const autoCard = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const assetInput = useRef<HTMLInputElement>(null);
  /** Plain file picker for browsers whose folder dialog will not select a folder. */
  const filesInput = useRef<HTMLInputElement>(null);
  // `useCatalog` returns a fresh handle object each render, so effects must depend
  // on its stable members rather than the handle itself or they re-run forever.
  const { summary, query, loadRecord } = catalog;
  const closeRecord = () => dispatch({ type: 'select', resref: null });

  // Discovery belongs to the shell: a pick started from either mode has to be answerable in
  // both, and a pack that is already loaded must not be replaced by a folder the user only
  // meant to inspect.
  const picker = usePackPicker({
    hasPack: Boolean(summary),
    loadFiles: catalog.loadFiles,
    loadAssetFiles: catalog.loadAssetFiles,
    clearImportError: catalog.clearImportError,
  });
  const { discovery, detected } = picker;

  // The published build sits beside the extraction, so the server can name the pack and
  // stream its record files. Read it once, as if the folder had been picked; a manual pick
  // later replaces it, and on the dev server the request simply has no pack.
  const setIconRoot = catalog.setIconRoot;
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  useEffect(() => {
    if (autoCard.current) return;
    autoCard.current = true;
    void (async () => {
      try {
        // Use shared cache so Browse and Play don't fetch independently
        const cached = await getCardData();
        const card = cached.lib;
        if (!card?.pack || summaryRef.current) return;
        const pack = await loadPackFromCard(card);
        if (!pack) {
          setCardNote(`The card pack (${card.pack.label}) did not answer — choose a folder.`);
          return;
        }
        if (summaryRef.current) return;
        setIconRoot(pack.iconRoot || null);
        setCardNote(`${card.pack.label} · ${pack.files.length} record files read from this machine`);
        await pickerRef.current.readPack(pack.files);
      } catch (error) {
        // Cache fetch failed — not critical, Browse can still use folder picker
        console.debug('Card cache fetch failed:', error);
      }
    })();
  }, [setIconRoot]);

  const emptyCard = (onDismiss: (() => void) | null) => (
    <EmptyPack
      onChooseFolder={() => fileInput.current?.click()}
      onChooseFiles={() => filesInput.current?.click()}
      onUseCandidate={(root) => {
        const candidate = discovery?.candidates.find((item) => item.root === root);
        if (candidate) void picker.applyCandidate(candidate);
      }}
      importing={catalog.importing}
      progress={catalog.progress}
      error={catalog.importError}
      discovery={discovery}
      detected={detected}
      hasPack={Boolean(summary)}
      onDismiss={onDismiss}
      onRetry={picker.canRetry ? () => picker.retry() : null}
    />
  );

  // A big folder can spend seconds walking files before any bytes are read. Show the
  // strip only after a moment of real work, so a fast pick does not flash it.
  const busy = catalog.importing || catalog.assetProgress !== null;
  useEffect(() => {
    if (!busy) {
      setShowLoad(false);
      return;
    }
    const timer = window.setTimeout(() => setShowLoad(true), 180);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const loadState = loadPhase(catalog);

  useEffect(() => {
    if (state.text === state.committed) return;
    const timer = window.setTimeout(() => dispatch({ type: 'commit', text: state.text }), 70);
    return () => window.clearTimeout(timer);
  }, [state.text, state.committed]);

  // The voices lane counts what the server can stream, without loading any of it.
  useEffect(() => {
    let cancelled = false;
    void fetchVoiceLibrary().then((library) => {
      if (!cancelled && library) setCardVoiceCount(library.wavs.length);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The weapons lane is a filtered item query, so its count is asked for once per pack and
  // shown in the rail; without a pack it stays unknown rather than a made-up zero.
  useEffect(() => {
    if (!summary) {
      setWeaponCount(null);
      return;
    }
    let cancelled = false;
    query({
      kind: 'item',
      text: '',
      filters: { ...EMPTY_FILTERS, itemTypes: WEAPON_TYPES },
      sort: DEFAULT_SORT.item,
      offset: 0,
      limit: 1,
    })
      .then((response) => {
        if (!cancelled && response) setWeaponCount(response.total);
      })
      .catch(() => {
        if (!cancelled) setWeaponCount(null);
      });
    return () => {
      cancelled = true;
    };
  }, [summary, query]);

  useEffect(() => {
    if (!summary) return;
    let cancelled = false;
    setInFlight(true);
    setQueryError(null);
    query({
        kind: state.kind,
        text: state.committed,
        filters: state.filters,
        sort: state.sort,
        offset: 0,
        limit: 5000,
      })
      .then((response) => {
        if (cancelled || !response) return;
        setResult(response);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setQueryError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setInFlight(false);
      });
    return () => {
      cancelled = true;
    };
  }, [summary, state.kind, state.committed, state.filters, state.sort, query]);

  useEffect(() => {
    if (!summary || !state.selected) {
      setRecord(null);
      setRecordError(null);
      return;
    }
    let cancelled = false;
    setRecordLoading(true);
    setRecordError(null);
    loadRecord(state.kind, state.selected)
      .then((next) => {
        if (!cancelled && next) setRecord(next);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // A newer selection replacing this one is not a failure to report.
        if (error instanceof Error && error.message === 'superseded') return;
        setRecord(null);
        setRecordError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setRecordLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [summary, state.kind, state.selected, loadRecord]);

  useEffect(() => {
    if (!state.selected) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === 'Escape') dispatch({ type: 'select', resref: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.selected]);

  useEffect(() => {
    const url = writeUrl({
      kind: state.kind,
      text: state.committed,
      sort: state.sort,
      filters: state.filters,
      selected: state.selected,
    });
    const params = new URLSearchParams(url);
    if (state.mode !== 'Browse') params.set('mode', state.mode);
    const query = params.toString();
    const next = query ? `?${query}` : window.location.pathname;
    window.history.replaceState(null, '', next);
  }, [state.kind, state.committed, state.sort, state.filters, state.selected, state.mode]);

  const columns = COLUMNS[state.kind];
  // A response for the kind you just left is not this kind's data: while the new query runs,
  // show no rows rather than the old rows under the new columns.
  const current = result && result.kind === state.kind ? result : null;
  const rows = current?.rows ?? [];
  const facets: Record<string, FacetBucket[]> = current?.facets ?? {};
  const total = current?.total ?? 0;

  const chips = useMemo(() => buildChips(state.filters, facets), [state.filters, facets]);

  const emptyHint = state.committed
    ? `No ${KIND_PLURAL[state.kind]} match “${state.committed}”.`
    : `No ${KIND_PLURAL[state.kind]} in this pack.`;

  const inspector = {
    kind: state.kind,
    record,
    error: recordError,
    loading: recordLoading,
    packLabel: summary?.pack.label ?? null,
    icon: record?.icon ?? null,
    readIcon: catalog.readIcon,
    iconCoverage: summary
      ? { covered: summary.icons.itemsCovered, total: summary.counts.item }
      : null,
    spellIconCoverage: summary
      ? { covered: summary.icons.spellsCovered, total: summary.counts.spell }
      : null,
    library: catalog.library,
    onOpenBench: (tab: 'spell' | 'creature', resref: string) => {
      const snapshot = record?.resource ?? null;
      const name =
        snapshot && String(snapshot.resref ?? '').toUpperCase() === resref.toUpperCase()
          ? String(snapshot.name ?? resref)
          : resref;
      setBenchRequest({ tab, resref, name });
      dispatch({ type: 'mode', mode: 'Bench' });
    },
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-ink">
      {/* Directory mode must be in the markup: a post-mount attribute is ignored by
          browsers that build the picker from the element as it was created. */}
      <input
        ref={fileInput}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void picker.readPack(files);
        }}
      />
      <input
        ref={assetInput}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void picker.readAssets(files);
        }}
      />
      <input
        ref={filesInput}
        type="file"
        multiple
        accept=".csv,text/csv"
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void picker.readPack(files);
        }}
      />

      <TopBar
        mode={state.mode}
        onMode={(mode) => {
          // A bench request belongs to the visit that opened it; returning to a stale
          // specimen after a pack or folder change would show a not-found stage.
          if (mode !== 'Bench') setBenchRequest(null);
          dispatch({ type: 'mode', mode });
        }}
        text={state.text}
        onText={(text) => dispatch({ type: 'text', text })}
        onChooseFolder={() => fileInput.current?.click()}
        onOpenNotes={() => setNotesOpen(true)}
        summary={summary}
        importing={catalog.importing}
      />

      {/* The empty-pack card carries its own progress bar; do not stack a second one. */}
      {showLoad && loadState && !(!summary && state.mode === 'Browse' && catalog.importing) && (
        <LoadingStrip {...loadState} />
      )}

      {cardNote && (
        <div
          role="status"
          className="flex h-7 shrink-0 items-center gap-2 border-b border-line bg-cabinet px-4 font-mono text-[9px] text-muted"
        >
          <span className="uppercase tracking-[0.14em] text-brass">Card</span>
          <span className="min-w-0 truncate">{cardNote}</span>
        </div>
      )}

      {detected && summary && picker.showDetected && (
        <DetectedStrip
          root={detected.root}
          label={detected.label}
          icons={detected.icons}
          onDismiss={() => picker.dismissDetected()}
        />
      )}

      {discovery || picker.canRetry ? (
        emptyCard(summary ? () => picker.dismissDiscovery() : null)
      ) : state.mode === 'Play' ? (
        <PlayScreen summary={summary} query={catalog.query} />
      ) : state.mode === 'Bench' ? (
        <BenchScreen
          library={catalog.library}
          summary={summary}
          query={catalog.query}
          request={benchRequest}
          onChooseAssets={() => assetInput.current?.click()}
          onOpenNotes={() => setNotesOpen(true)}
          assetPick={picker.assetPick}
          onDismissAssetPick={() => picker.dismissAssetPick()}
        />
      ) : state.mode === 'Forge' ? (
        <ForgeScreen
          summary={summary}
          query={catalog.query}
          autoSamples={autoSamples}
          autoCard={cardFramesRequest}
        />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[232px_minmax(0,1fr)] xl:grid-cols-[232px_minmax(0,1fr)_400px]">
          <aside className="hidden min-h-0 overflow-auto border-r border-line bg-cabinet md:block">
            <LibraryRail
              kind={state.kind}
              onKind={(kind) => dispatch({ type: 'kind', kind })}
              summary={summary}
              frameCount={catalog.library ? libraryCounts(catalog.library).frames : null}
              onChooseAssets={() => assetInput.current?.click()}
              weaponCount={weaponCount}
              onWeapons={() => dispatch({ type: 'weapons' })}
              voiceCount={cardVoiceCount + SAMPLE_SOUNDS.length}
              onVoices={() => setVoicesOpen(true)}
              sampleAnimations={SAMPLE_SPRITES.length}
              onSamples={() => {
                setAutoSamples((count) => count + 1);
                dispatch({ type: 'mode', mode: 'Forge' });
              }}
              onCardFrames={() => {
                setCardFramesRequest((count) => count + 1);
                dispatch({ type: 'mode', mode: 'Forge' });
              }}
            />
            <FilterPanel
              kind={state.kind}
              facets={facets}
              filters={state.filters}
              onToggle={(key, value) => dispatch({ type: 'toggle', key, value })}
              onNamed={(value) => dispatch({ type: 'named', value })}
              onClear={() => dispatch({ type: 'clearFilters' })}
            />
          </aside>

          <section className="flex min-h-0 flex-col">
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
              {!summary ? (
                <span className="text-[12px] text-muted">No pack loaded</span>
              ) : (
                <>
                  <span className="text-[12px] text-bone">
                    <span className="font-mono tabular-nums">{total.toLocaleString('en-US')}</span>{' '}
                    {KIND_PLURAL[state.kind]}
                  </span>
                  {chips.map((chip) => (
                    <button
                      key={`${chip.key}-${String(chip.value)}`}
                      type="button"
                      onClick={() =>
                        chip.key === 'named'
                          ? dispatch({ type: 'clearOne', key: 'named' })
                          : dispatch({ type: 'clearOne', key: chip.key, value: chip.value })
                      }
                      className="inline-flex h-6 items-center gap-1.5 rounded-sm border border-line bg-raised px-2 text-[11px] text-bone hover:border-brass"
                      title="Remove filter"
                    >
                      {chip.label}
                      <span aria-hidden className="text-muted">
                        ×
                      </span>
                    </button>
                  ))}
                  {chips.length > 1 && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'clearFilters' })}
                      className="text-[11px] text-muted underline-offset-2 hover:text-bone hover:underline"
                    >
                      Clear all
                    </button>
                  )}
                </>
              )}
              <div className="ml-auto flex items-center gap-3 text-[10px] text-muted">
                {summary && (
                  <>
                    <button
                      type="button"
                      data-testid="open-voices"
                      onClick={() => setVoicesOpen(true)}
                      className="inline-flex items-center gap-1.5 hover:text-bone"
                    >
                      <Volume2 size={12} aria-hidden />
                      Card voices
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      className="inline-flex items-center gap-1.5 hover:text-bone"
                    >
                      <FolderOpen size={12} aria-hidden />
                      Reload pack
                    </button>
                    <button
                      type="button"
                      onClick={() => filesInput.current?.click()}
                      className="hover:text-bone"
                      title="Select the four CSV files instead of a folder"
                    >
                      Select CSVs
                    </button>
                  </>
                )}
              </div>
            </div>

            {!summary ? (
              emptyCard(null)
            ) : queryError ? (
              <div className="flex flex-1 items-center justify-center p-8">
                <p role="alert" className="max-w-[380px] border-l-2 border-ember pl-3 text-[12px] text-bone">
                  {queryError}
                </p>
              </div>
            ) : (
              <div
                className={cn(
                  'min-h-0 flex-1 transition-opacity',
                  inFlight && current ? 'opacity-55' : 'opacity-100',
                )}
              >
                <ResultTable
                  kind={state.kind}
                  rows={rows}
                  total={total}
                  columns={columns}
                  sort={state.sort}
                  onSort={(key) => dispatch({ type: 'sort', key })}
                  selected={state.selected}
                  onSelect={(resref) => dispatch({ type: 'select', resref })}
                  loading={inFlight && !current}
                  emptyHint={emptyHint}
                />
              </div>
            )}
          </section>

          <div className="hidden min-h-0 border-l border-line xl:block">
            <Inspector {...inspector} />
          </div>

          {/* A record can only exist once a pack is loaded; until then the sheet would
              just cover the folder picker. */}
          {summary && state.selected && <InspectorSheet {...inspector} onClose={closeRecord} />}
        </div>
      )}

      {state.mode === 'Browse' && (
        <StatusBar
          total={total}
          ms={current?.ms ?? null}
          summary={summary}
          inFlight={inFlight}
          onOpenNotes={() => setNotesOpen(true)}
        />
      )}

      {notesOpen && summary && (
        <DataNotes
          summary={summary}
          assets={catalog.library}
          onClose={() => setNotesOpen(false)}
        />
      )}

      {voicesOpen && <VoiceShelf onClose={() => setVoicesOpen(false)} />}
    </div>
  );
}

type LoadPhase = { label: string; done: number; total: number };

/** What the strip says while a folder is walked, indexed, or imported. */
function loadPhase(catalog: CatalogHandle): LoadPhase | null {
  if (catalog.assetProgress) {
    const { phase, done, total } = catalog.assetProgress;
    return {
      label: phase === 'scanning' ? 'Reading the folder' : 'Indexing frames',
      done,
      total,
    };
  }
  if (!catalog.importing) return null;
  const labels: Record<string, string> = {
    parsing: 'Parsing CSVs',
    hashing: 'Fingerprinting files',
    inserting: 'Writing the catalog',
    indexing: 'Indexing search',
  };
  return {
    label: catalog.progress ? labels[catalog.progress.phase] : 'Preparing the import',
    done: catalog.progress?.done ?? 0,
    total: catalog.progress?.total ?? 0,
  };
}

function LoadingStrip({ label, done, total }: LoadPhase) {
  const pct = total > 0 ? Math.min(100, (done / total) * 100) : null;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total > 0 ? total : undefined}
      aria-valuenow={total > 0 ? Math.min(done, total) : undefined}
      aria-live="polite"
      className="flex h-7 shrink-0 items-center gap-3 border-b border-line bg-cabinet px-4"
    >
      <Loader2 size={11} className="shrink-0 animate-spin text-brass" aria-hidden />
      <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
        {label}
      </span>
      <div className="relative h-0.5 min-w-0 flex-1 overflow-hidden bg-line">
        <div
          className={cn(
            'h-full bg-brass transition-[width] duration-200',
            pct === null && 'w-1/3 animate-pulse',
          )}
          style={pct === null ? undefined : { width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
        {total > 0
          ? `${done.toLocaleString('en-US')} / ${total.toLocaleString('en-US')}`
          : 'working…'}
      </span>
    </div>
  );
}

/** A one-line confirmation of the folder the picker chose inside the pick. */
function DetectedStrip({
  root,
  label,
  icons,
  onDismiss,
}: {
  root: string;
  label: string;
  icons: boolean;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className="flex h-7 shrink-0 items-center gap-2 border-b border-line bg-brass/10 px-4 text-[10px]"
    >
      <span className="shrink-0 font-mono uppercase tracking-[0.14em] text-brass">Pack found</span>
      <span className="min-w-0 truncate font-mono text-bone">{root || label}</span>
      <span className="hidden shrink-0 text-muted sm:inline">
        four record files · {icons ? 'icon manifest' : 'no icon manifest'}
      </span>
      <button
        type="button"
        onClick={onDismiss}
        className="ml-auto shrink-0 text-muted hover:text-bone"
        aria-label="Dismiss pack location"
      >
        ×
      </button>
    </div>
  );
}

type Chip = { key: keyof Filters; value: string | number; label: string };

function buildChips(filters: Filters, facets: Record<string, FacetBucket[]>): Chip[] {
  const chips: Chip[] = [];
  for (const [key, buckets] of Object.entries(facets)) {
    if (key === 'named') continue;
    const values = filters[key as keyof Filters];
    if (!Array.isArray(values)) continue;
    for (const value of values as (string | number)[]) {
      const bucket = buckets.find((item) => item.value === value);
      chips.push({
        key: key as keyof Filters,
        value,
        label: bucket?.label || String(value),
      });
    }
  }
  if (filters.named !== 'any') {
    chips.push({
      key: 'named',
      value: filters.named,
      label: filters.named === 'named' ? 'Has name' : 'Missing name',
    });
  }
  return chips;
}
