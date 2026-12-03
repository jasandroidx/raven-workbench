/**
 * The Forge: one place that opens a game's animation and sound files, plays them, edits
 * them, and writes the result back out.
 *
 * Three tabs share one asset set, which is why they live in one screen: a spell draft can
 * attach the sequence from Sprites and the clip from Voices and play both at once.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileWarning, FolderOpen, HardDrive, Plus, Search, Wand2, X } from 'lucide-react';
import type { ImportSummary } from '@/catalog/protocol';
import type { CatalogHandle } from '@/features/browse/useCatalog';
import { cn } from '@/lib/utils';
import {
  fetchCardFile,
  fetchCardFrameFiles,
  fetchCardFrameSets,
  fetchCardLibrary,
  formatBytes,
  type CardBam,
  type CardFrameSet,
  type CardLibrary,
  type CardSpl,
  type CardWav,
} from './card';
import { useForge } from './useForge';
import { SoundTab } from './SoundTab';
import { SpellTab } from './SpellTab';
import { SpriteTab } from './SpriteTab';
import type { ForgeTab } from './types';

type Props = {
  summary: ImportSummary | null;
  query: CatalogHandle['query'];
  /** Increments when another screen asks the Forge to load the sample library. */
  autoSamples?: number;
  /** Increments when another screen asks the Forge to open the card index. */
  autoCard?: number;
};

const TABS: { key: ForgeTab; label: string; note: string }[] = [
  { key: 'animate', label: 'Sprites', note: 'BAM v1, BAMC, BAM v2/PVRZ and PNG animations, painted frame by frame' },
  { key: 'voice', label: 'Voices', note: 'WAV/WAVC, Ogg and MP3 clips with a waveform' },
  { key: 'spell', label: 'Spells', note: 'Open a .spl, edit its header fields, export it' },
];

const ACCEPT = '.bam,.bamc,.pvrz,.spl,.wav,.wavc,.ogg,.mp3,.flac,.png';

export function ForgeScreen({ summary, query, autoSamples = 0, autoCard = 0 }: Props) {
  const forge = useForge();
  const [tab, setTab] = useState<ForgeTab>('animate');
  const [dragDepth, setDragDepth] = useState(0);
  const [library, setLibrary] = useState<CardLibrary | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardFilter, setCardFilter] = useState('');
  /** Creature-animation sets on the card; null until the panel is first opened. */
  const [frameSets, setFrameSets] = useState<CardFrameSet[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const choose = () => filesInput.current?.click();

  // Browse's sample button asks for this by incrementing a counter; the loader is stable, so
  // one request loads the library once rather than on every render.
  const { loadDemo } = forge;
  const samplesRequest = useRef(0);
  useEffect(() => {
    if (!autoSamples || autoSamples === samplesRequest.current) return;
    samplesRequest.current = autoSamples;
    void loadDemo();
  }, [autoSamples, loadDemo]);

  // Browse's frame-set shortcut asks for this by incrementing a counter.
  useEffect(() => {
    if (autoCard) setCardOpen(true);
  }, [autoCard]);

  /** A picked spell file is data, so open the tab that edits it. */
  const openFiles = (files: File[]) => {
    if (files.some((file) => /\.spl$/i.test(file.name))) setTab('spell');
    void forge.addFiles(files);
  };

  // The published build is served beside the game files; a dev server without the API
  // answers 404 and this stays null, so the Card button simply never appears.
  useEffect(() => {
    let cancelled = false;
    void fetchCardLibrary().then((next) => {
      if (!cancelled) setLibrary(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cardOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCardOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cardOpen]);

  // The frame index walks 65k PNG names, so it is asked for only when the Card panel opens.
  useEffect(() => {
    if (!cardOpen || frameSets !== null) return;
    let cancelled = false;
    void fetchCardFrameSets().then((sets) => {
      if (!cancelled) setFrameSets(sets ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [cardOpen, frameSets]);

  const cardMatches = useMemo(() => {
    if (!library) return { bams: [] as CardBam[], wavs: [] as CardWav[], spls: [] as CardSpl[] };
    const needle = cardFilter.trim().toLowerCase();
    const keep = <T extends { name: string }>(entries: T[]) =>
      needle ? entries.filter((entry) => entry.name.toLowerCase().includes(needle)) : entries;
    return { bams: keep(library.bams), wavs: keep(library.wavs), spls: keep(library.spls) };
  }, [library, cardFilter]);

  const frameMatches = useMemo(() => {
    if (!frameSets) return [] as CardFrameSet[];
    const needle = cardFilter.trim().toLowerCase();
    return needle ? frameSets.filter((entry) => entry.stem.toLowerCase().includes(needle)) : frameSets;
  }, [frameSets, cardFilter]);

  async function openCardFile(entry: CardBam | CardWav | CardSpl) {
    setOpening(entry.name);
    setCardError(null);
    try {
      const file = await fetchCardFile(entry);
      setTab(
        /\.(wav|wavc|ogg|mp3|flac)$/i.test(entry.name)
          ? 'voice'
          : /\.spl$/i.test(entry.name)
            ? 'spell'
            : 'animate',
      );
      await forge.addFiles([file]);
      setCardOpen(false);
    } catch (error) {
      setCardError(error instanceof Error ? error.message : String(error));
    } finally {
      setOpening(null);
    }
  }

  async function openCardFrames(entry: CardFrameSet) {
    setOpening(`${entry.stem} frames`);
    setCardError(null);
    try {
      const files = await fetchCardFrameFiles(entry);
      setTab('animate');
      await forge.addFiles(files);
      setCardOpen(false);
    } catch (error) {
      setCardError(error instanceof Error ? error.message : String(error));
    } finally {
      setOpening(null);
    }
  }

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnter={(event) => {
        event.preventDefault();
        setDragDepth((depth) => depth + 1);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragDepth((depth) => Math.max(0, depth - 1))}
      onDrop={(event) => {
        event.preventDefault();
        setDragDepth(0);
        openFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <input
        ref={filesInput}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          openFiles(files);
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        aria-hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void forge.addFiles(files);
        }}
      />

      <div className="flex h-12 shrink-0 items-center gap-4 border-b border-line px-4">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] uppercase tracking-[0.16em] text-muted">Forge</span>
          <span className="hidden font-mono text-[10px] text-muted lg:inline">
            {forge.docs.length} sprite set{forge.docs.length === 1 ? '' : 's'} ·{' '}
            {forge.sounds.length} clip{forge.sounds.length === 1 ? '' : 's'}
          </span>
        </div>

        <nav className="flex items-center gap-1" aria-label="Forge tabs">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              title={entry.note}
              className={cn(
                'h-7 rounded-sm px-2.5 text-[12px]',
                tab === entry.key ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
              )}
            >
              {entry.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1.5">
          {library && (library.bams.length > 0 || library.wavs.length > 0) && (
            <button
              type="button"
              onClick={() => setCardOpen((open) => !open)}
              aria-expanded={cardOpen}
              className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2.5 py-1 text-[11px] text-bone hover:border-brass"
              title={`Open real files from ${library.game} on this machine`}
            >
              <HardDrive size={12} aria-hidden /> Card
              <span className="font-mono text-[9px] text-muted">
                {library.bams.length + library.wavs.length}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void forge.loadDemo()}
            disabled={forge.busy}
            className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2.5 py-1 text-[11px] text-bone hover:border-brass disabled:opacity-50"
            title="Load the generated sample library: BAM v1 and v2 animations, an icon, a voice and a spell file"
            data-testid="load-samples"
          >
            <Wand2 size={12} aria-hidden /> Samples
          </button>
          <button
            type="button"
            onClick={() => folderInput.current?.click()}
            className="hidden items-center gap-1.5 rounded-sm border border-line px-2.5 py-1 text-[11px] text-bone hover:border-brass sm:inline-flex"
            title="Open a folder of BAM, WAV and PNG files"
          >
            <FolderOpen size={12} aria-hidden /> Folder
          </button>
          <button
            type="button"
            onClick={choose}
            className="inline-flex items-center gap-1.5 rounded-sm border border-line-strong bg-raised px-2.5 py-1 text-[11px] text-bone hover:border-brass"
          >
            <Plus size={12} aria-hidden /> Files
          </button>
        </div>
      </div>

      {cardOpen && library && (
        <div
          role="dialog"
          aria-label="Card library"
          className="absolute right-4 top-[52px] z-30 flex max-h-[70%] w-[440px] max-w-[calc(100%-2rem)] flex-col border border-line-strong bg-cabinet shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <HardDrive size={13} className="text-brass" aria-hidden />
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-bone">
              {library.game} · on this machine
            </span>
            <button
              type="button"
              onClick={() => setCardOpen(false)}
              aria-label="Close the card library"
              className="ml-auto rounded-sm p-0.5 text-muted hover:text-bone"
            >
              <X size={13} />
            </button>
          </div>

          <div className="border-b border-line px-3 py-2">
            <div className="relative">
              <Search size={11} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <input
                autoFocus
                value={cardFilter}
                onChange={(event) => setCardFilter(event.target.value)}
                placeholder="Filter real files"
                aria-label="Filter card files"
                spellCheck={false}
                className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 font-mono text-[10px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
              />
            </div>
            <p className="mt-1 font-mono text-[9px] text-muted">
              {library.bams.length} BAM · {library.wavs.length} WAV · {library.spls.length} SPL
              {frameSets ? ` · ${frameSets.length} frame sets` : ''} · frames, cycles and
              containers read from the files themselves
            </p>
          </div>

          {cardError && (
            <p role="alert" className="border-b border-line bg-ember/10 px-3 py-1.5 font-mono text-[9px] leading-relaxed text-bone">
              {cardError}
            </p>
          )}

          <div className="min-h-0 flex-1 overflow-auto">
            {cardMatches.bams.length > 0 && (
              <div>
                <p className="sticky top-0 bg-cabinet px-3 pb-1 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                  Sprites
                </p>
                {cardMatches.bams.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => void openCardFile(entry)}
                    disabled={opening !== null}
                    aria-label={`Open ${entry.name}`}
                    className="flex w-full items-baseline gap-2 border-b border-line/40 px-3 py-1.5 text-left hover:bg-raised disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-bone">
                      {entry.name}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted">
                      {entry.frames} f · {entry.cycles} cyc · {formatBytes(entry.bytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {cardMatches.wavs.length > 0 && (
              <div>
                <p className="sticky top-0 bg-cabinet px-3 pb-1 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                  Voices
                </p>
                {cardMatches.wavs.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => void openCardFile(entry)}
                    disabled={opening !== null}
                    aria-label={`Open ${entry.name}`}
                    className="flex w-full items-baseline gap-2 border-b border-line/40 px-3 py-1.5 text-left hover:bg-raised disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-bone">
                      {entry.name}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted">
                      {entry.format.toUpperCase()} · {formatBytes(entry.bytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {cardMatches.spls.length > 0 && (
              <div>
                <p className="sticky top-0 bg-cabinet px-3 pb-1 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                  Spells
                </p>
                {cardMatches.spls.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => void openCardFile(entry)}
                    disabled={opening !== null}
                    aria-label={`Open ${entry.name}`}
                    className="flex w-full items-baseline gap-2 border-b border-line/40 px-3 py-1.5 text-left hover:bg-raised disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-bone">
                      {entry.name}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted">
                      SPL · {formatBytes(entry.bytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {frameMatches.length > 0 && (
              <div>
                <p className="sticky top-0 bg-cabinet px-3 pb-1 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                  Creature frames
                </p>
                {frameMatches.slice(0, 240).map((entry) => (
                  <button
                    key={entry.stem}
                    type="button"
                    onClick={() => void openCardFrames(entry)}
                    disabled={opening !== null}
                    aria-label={`Open frames ${entry.stem}`}
                    className="flex w-full items-baseline gap-2 border-b border-line/40 px-3 py-1.5 text-left hover:bg-raised disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-bone">
                      {entry.stem}
                    </span>
                    <span className="shrink-0 font-mono text-[9px] text-muted">
                      {entry.frames} f · {entry.dir}
                    </span>
                  </button>
                ))}
                {frameMatches.length > 240 && (
                  <p className="px-3 py-1.5 font-mono text-[9px] leading-relaxed text-muted">
                    Showing 240 of {frameMatches.length} frame sets — type a stem to narrow.
                  </p>
                )}
              </div>
            )}
            {cardMatches.bams.length === 0 &&
              cardMatches.wavs.length === 0 &&
              cardMatches.spls.length === 0 &&
              frameMatches.length === 0 && (
                <p className="px-3 py-4 font-mono text-[10px] text-muted">No file matches that filter.</p>
              )}
          </div>

          <p className="border-t border-line px-3 py-1.5 font-mono text-[9px] leading-relaxed text-muted">
            {opening
              ? `Reading ${opening}…`
              : 'A click opens the file or frame set in the Forge. Nothing leaves this machine.'}
          </p>
        </div>
      )}

      {forge.busy && (
        <div role="status" aria-live="polite" className="flex h-7 shrink-0 items-center gap-2 border-b border-line bg-cabinet px-4">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brass" aria-hidden />
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-brass">Reading</span>
          <span className="min-w-0 truncate font-mono text-[10px] text-muted">{forge.progress ?? 'working…'}</span>
        </div>
      )}

      {forge.problems.length > 0 && (
        <div className="flex shrink-0 items-start gap-2 border-b border-line bg-ember/10 px-4 py-1.5">
          <FileWarning size={12} className="mt-0.5 shrink-0 text-ember" aria-hidden />
          <ul className="min-w-0 flex-1 space-y-0.5">
            {forge.problems.slice(0, 4).map((problem) => (
              <li key={problem} className="font-mono text-[9px] leading-relaxed text-bone">
                {problem}
              </li>
            ))}
            {forge.problems.length > 4 && (
              <li className="font-mono text-[9px] text-muted">+{forge.problems.length - 4} more</li>
            )}
          </ul>
          <button type="button" onClick={forge.clearProblems} aria-label="Dismiss file warnings" className="shrink-0 text-muted hover:text-bone">
            ×
          </button>
        </div>
      )}

      {tab === 'animate' && (
        <SpriteTab
          docs={forge.docs}
          busy={forge.busy}
          onAddFiles={choose}
          onLoadDemo={() => void forge.loadDemo()}
          onUpdateDoc={forge.updateDoc}
          onRemoveDoc={forge.removeDoc}
        />
      )}
      {tab === 'voice' && (
        <SoundTab
          sounds={forge.sounds}
          busy={forge.busy}
          onAddFiles={choose}
          onLoadDemo={() => void forge.loadDemo()}
          onRemoveSound={forge.removeSound}
        />
      )}
      {tab === 'spell' && (
        <SpellTab
          summary={summary}
          query={query}
          docs={forge.docs}
          sounds={forge.sounds}
          spells={forge.spells}
        />
      )}

      {dragDepth > 0 && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center border-2 border-dashed border-brass bg-ink/80">
          <div className="border border-line-strong bg-cabinet px-6 py-4 text-center">
            <p className="font-display text-[20px] text-bone">Drop game files here</p>
            <p className="mt-1 font-mono text-[10px] text-muted">.bam · .wav/.wavc · .ogg · .png</p>
          </div>
        </div>
      )}
    </div>
  );
}
