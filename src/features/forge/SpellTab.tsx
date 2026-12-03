/**
 * The spell workshop: pick a spell, rewrite it, attach one of the animations and one of the
 * clips opened in the other tabs, watch the two play together, and export the result.
 *
 * With a data pack loaded the list is the pack's own spells; without one it is a small set
 * of original demo spells, so the editor is usable before anything is imported. Either way a
 * draft is yours: it is stored in this browser under one versioned key, and the export is a
 * plain JSON/CSV description that another project can read.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileJson,
  FileSpreadsheet,
  Mic,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { ImportSummary, Row } from '@/catalog/protocol';
import { DEFAULT_SORT, EMPTY_FILTERS } from '@/catalog/protocol';
import type { CatalogHandle } from '@/features/browse/useCatalog';
import { downloadText } from '@/lib/download';
import { cn } from '@/lib/utils';
import { playBuffer, type Playback } from './audioEngine';
import { AnimCanvas } from './AnimCanvas';
import { SpellFilePanel } from './SpellFilePanel';
import { framesOf, sequenceOf } from './spriteDoc';
import type { SoundDoc, SpellDraft, SpellFile, SpriteDoc } from './types';

type Props = {
  summary: ImportSummary | null;
  query: CatalogHandle['query'];
  docs: SpriteDoc[];
  sounds: SoundDoc[];
  /** `.spl` files opened through the Forge's file picker or the sample library. */
  spells: SpellFile[];
};

const STORAGE_KEY = 'raven-forge-spells-v1';

/**
 * Original demo spells — names, numbers and text written for this workbench, not taken from
 * any game. They exist so the workshop opens with something to edit.
 */
const DEMO_SPELLS: Row[] = [
  {
    resref: 'RVEN01',
    name: 'Emberlance',
    type: '4',
    school: 'Evocation',
    level: '3',
    cast_time: '3',
    range: '60',
    effects: 'Hurls a lance of cinders: 1d6 fire damage per caster level, half on a save.',
  },
  {
    resref: 'RVEN02',
    name: 'Cinderward',
    type: '2',
    school: 'Abjuration',
    level: '2',
    cast_time: '2',
    range: '0',
    effects: 'A ring of warm ash absorbs the next 12 points of fire damage.',
  },
  {
    resref: 'RVEN03',
    name: 'Wispcall',
    type: '1',
    school: 'Conjuration',
    level: '4',
    cast_time: '5',
    range: '30',
    effects: 'Calls an ember wisp that fights for the caster for 6 rounds.',
  },
  {
    resref: 'RVEN04',
    name: 'Ashen Veil',
    type: '3',
    school: 'Illusion',
    level: '2',
    cast_time: '2',
    range: '0',
    effects: 'Smoke hides the caster: attackers suffer a -3 penalty to hit for 4 rounds.',
  },
  {
    resref: 'RVEN05',
    name: 'Grave Hymn',
    type: '4',
    school: 'Necromancy',
    level: '5',
    cast_time: '6',
    range: '20',
    effects: 'A low chord drains 2d4 hit points from every living creature in the area.',
  },
];

const FIELDS: { key: keyof SpellDraft; label: string; hint: string; wide?: boolean }[] = [
  { key: 'name', label: 'Name', hint: 'What the spellbook calls it' },
  { key: 'resref', label: 'Resref', hint: '8 characters or fewer, uppercase' },
  { key: 'level', label: 'Level', hint: 'Spell level 0–9' },
  { key: 'school', label: 'School', hint: 'e.g. Evocation' },
  { key: 'type', label: 'Type', hint: 'Pack type code' },
  { key: 'castTime', label: 'Cast time', hint: 'Initiative cost' },
  { key: 'range', label: 'Range', hint: 'Feet' },
  { key: 'effects', label: 'Effects', hint: 'The rules text another project reads', wide: true },
  { key: 'notes', label: 'Author notes', hint: 'Not exported as rules text', wide: true },
];

export function SpellTab({ summary, query, docs, sounds, spells }: Props) {
  const [catalogRows, setCatalogRows] = useState<Row[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, SpellDraft>>(readDrafts);
  const [selected, setSelected] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewFrame, setPreviewFrame] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [fileOpen, setFileOpen] = useState<SpellFile | null>(null);
  const previewSound = useRef<Playback | null>(null);
  const previewTimer = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
    } catch {
      // A browser with storage disabled still works; the drafts simply do not persist.
    }
  }, [drafts]);

  useEffect(() => {
    if (!summary) {
      setCatalogRows(null);
      return;
    }
    let cancelled = false;
    setCatalogError(null);
    query({
      kind: 'spell',
      text: '',
      filters: { ...EMPTY_FILTERS },
      sort: DEFAULT_SORT.spell,
      offset: 0,
      limit: 5000,
    })
      .then((response) => {
        if (!cancelled && response) setCatalogRows(response.rows);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCatalogError(error instanceof Error ? error.message : String(error));
        setCatalogRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [summary, query]);

  const source = summary ? catalogRows : DEMO_SPELLS;
  const rows = useMemo(() => {
    const list = source ?? [];
    const needle = search.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((row) => {
      const name = String(row.name ?? '').toLowerCase();
      const resref = resrefOf(row).toLowerCase();
      return name.includes(needle) || resref.includes(needle);
    });
  }, [source, search]);

  useEffect(() => {
    if (selected || rows.length === 0) return;
    const first = rows[0];
    if (first) setSelected(resrefOf(first));
  }, [rows, selected]);

  const draft = useMemo(() => {
    if (!selected) return null;
    const saved = drafts[selected];
    if (saved) return saved;
    const row = (source ?? []).find((entry) => resrefOf(entry) === selected);
    return row ? seedDraft(row) : null;
  }, [selected, drafts, source]);

  const stopPreview = () => {
    previewSound.current?.stop();
    previewSound.current = null;
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    previewTimer.current = null;
    setPreviewing(false);
    setPreviewFrame(0);
  };

  useEffect(() => {
    stopPreview();
    // A different spell must not keep the previous one's cast playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id]);

  useEffect(() => () => {
    previewSound.current?.stop();
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
  }, []);

  const animationDoc = useMemo(
    () => docs.find((entry) => entry.id === (draft?.animationDocId ?? '')) ?? null,
    [docs, draft?.animationDocId],
  );
  const animationSequence = Math.min(
    draft?.animationSequence ?? 0,
    Math.max(0, (animationDoc?.sequences.length ?? 1) - 1),
  );
  const previewFrames = useMemo(
    () => (animationDoc ? framesOf(animationDoc, animationSequence) : []),
    [animationDoc, animationSequence],
  );
  const attachedSound = sounds.find((entry) => entry.id === (draft?.soundDocId ?? '')) ?? null;

  useEffect(() => {
    if (!previewing || previewFrames.length === 0) return;
    const timer = window.setInterval(() => {
      setPreviewFrame((current) => (current + 1) % previewFrames.length);
    }, 90);
    return () => window.clearInterval(timer);
  }, [previewing, previewFrames.length]);

  function patch(changes: Partial<SpellDraft>) {
    if (!selected) return;
    setDrafts((current) => {
      const base = current[selected] ?? draft;
      if (!base) return current;
      return {
        ...current,
        [selected]: { ...base, ...changes, updatedAt: new Date().toISOString() },
      };
    });
  }

  function resetToSource() {
    if (!selected) return;
    setDrafts((current) => {
      const next = { ...current };
      delete next[selected];
      return next;
    });
    setNote('Reset to the source row.');
  }

  function removeDraft() {
    if (!selected) return;
    setDrafts((current) => {
      const next = { ...current };
      delete next[selected];
      return next;
    });
    setSelected(null);
    setNote('Draft deleted; the spell is back to its source row.');
  }

  function previewCast() {
    if (!draft) return;
    stopPreview();
    setPreviewing(true);
    setPreviewFrame(0);
    if (attachedSound?.buffer) {
      previewSound.current = playBuffer(attachedSound.buffer, { volume: 0.85 }, () => {
        previewSound.current = null;
      });
    }
    const span = Math.max(1400, previewFrames.length * 90 + 300);
    previewTimer.current = window.setTimeout(() => {
      setPreviewing(false);
      setPreviewFrame(0);
      previewTimer.current = null;
    }, span);
  }

  function exportJson() {
    const entries = Object.values(drafts).map(exportShape);
    if (entries.length === 0) {
      setNote('Nothing to export yet: edit a spell first.');
      return;
    }
    downloadText(
      `${JSON.stringify({ schema: 1, generator: 'Raven Workbench Forge', spells: entries }, null, 2)}\n`,
      'raven-spells.json',
    );
    setNote(`Exported ${entries.length} spell draft${entries.length === 1 ? '' : 's'} as JSON.`);
  }

  function exportCsv() {
    const entries = Object.values(drafts);
    if (entries.length === 0) {
      setNote('Nothing to export yet: edit a spell first.');
      return;
    }
    const header = ['resref', 'name', 'type', 'school', 'level', 'cast_time', 'range', 'effects', 'notes', 'animation', 'sound'];
    const lines = [header.join(',')];
    for (const entry of entries) {
      const shaped = exportShape(entry);
      lines.push(
        [
          shaped.resref,
          shaped.name,
          shaped.type,
          shaped.school,
          shaped.level,
          shaped.castTime,
          shaped.range,
          shaped.effects,
          shaped.notes,
          shaped.animation ? `${shaped.animation.source}#${shaped.animation.sequence}` : '',
          shaped.sound ? shaped.sound.source : '',
        ]
          .map(csvCell)
          .join(','),
      );
    }
    downloadText(`${lines.join('\n')}\n`, 'raven-spells.csv', 'text/csv');
    setNote(`Exported ${entries.length} spell draft${entries.length === 1 ? '' : 's'} as CSV.`);
  }

  function exportShape(entry: SpellDraft) {
    const animation = docs.find((doc) => doc.id === entry.animationDocId) ?? null;
    const sequence = animation ? sequenceOf(animation, entry.animationSequence) : null;
    const sound = sounds.find((doc) => doc.id === entry.soundDocId) ?? null;
    return {
      ...entry,
      animation: animation
        ? {
            source: animation.fileName,
            label: animation.label,
            sequence: sequence?.label ?? 'All frames',
            frameCount: sequence?.frames.length ?? 0,
            fps: 12,
          }
        : null,
      sound: sound
        ? {
            source: sound.fileName,
            label: sound.label,
            format: sound.info.codec,
            durationMs: sound.durationMs,
          }
        : null,
    };
  }

  const edited = Object.keys(drafts).length;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] md:grid-cols-[248px_minmax(0,1fr)_300px]">
      <aside className="hidden min-h-0 flex-col border-r border-line bg-cabinet md:flex">
        <div className="shrink-0 border-b border-line px-2 py-2">
          <div className="relative">
            <Search size={11} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter spells"
              aria-label="Filter spells"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 text-[11px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>
          <p className="mt-1.5 font-mono text-[9px] text-muted">
            {summary ? `${rows.length} from the pack` : `${rows.length} demo spells`}
            {edited > 0 ? ` · ${edited} edited` : ''}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {spells.length > 0 && (
            <div className="border-b border-line/70">
              <p className="px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                Open spell files
              </p>
              {spells.map((spell) => (
                <button
                  key={spell.id}
                  type="button"
                  onClick={() => setFileOpen(spell)}
                  data-testid={`spell-file-${spell.label}`}
                  className="flex w-full items-baseline gap-2 border-b border-line/40 px-2 py-1.5 text-left hover:bg-raised/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-bone/90">{spell.fileName}</span>
                    <span className="block truncate font-mono text-[9px] text-muted">
                      {spell.label} · SPL v1 · level {spell.fields.level}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                    {spell.fields.level}
                  </span>
                </button>
              ))}
            </div>
          )}
          {summary && catalogRows === null && (
            <p className="px-3 py-3 text-[10px] text-muted">Reading the spell rows…</p>
          )}
          {catalogError && (
            <p className="px-3 py-2 text-[10px] leading-relaxed text-ember">{catalogError}</p>
          )}
          {rows.map((row) => {
            const resref = resrefOf(row);
            const active = resref === selected;
            const changed = Boolean(drafts[resref]);
            return (
              <button
                key={resref}
                type="button"
                onClick={() => setSelected(resref)}
                aria-pressed={active}
                className={cn(
                  'flex w-full items-baseline gap-2 border-b border-line/50 px-2 py-1.5 text-left',
                  active ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-[12px]', active ? 'text-bone' : 'text-bone/90')}>
                    {String(row.name ?? resref) || resref}
                  </span>
                  <span className="block truncate font-mono text-[9px] text-muted">
                    {resref}
                    {changed ? ' · edited' : ''}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                  {String(row.level ?? '—')}
                </span>
              </button>
            );
          })}
          {rows.length === 0 && !catalogError && (
            <p className="px-3 py-3 text-[10px] text-muted">No spell matches this filter.</p>
          )}
        </div>
      </aside>

      <section className="flex min-h-0 flex-col overflow-auto">
        {!draft ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <div className="max-w-[420px] border border-line bg-cabinet p-6">
              <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Spell workshop</p>
              <h2 className="mt-2 font-display text-[22px] leading-tight text-bone">
                {summary ? 'Pick a spell' : 'No pack: demo rows and a sample .spl'}
              </h2>
              <p className="mt-3 text-[11px] leading-relaxed text-muted">
                Choose a spell on the left to rewrite its name, level, school and effects, attach an
                animation and a clip, and export the result. With a pack loaded the list is the pack’s
                own spells. A <span className="font-mono">.spl</span> opened from Samples or Files
                appears above the list and edits the real header fields.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-4 py-2">
              <h2 className="font-display text-[20px] leading-none text-bone">{draft.name || draft.resref}</h2>
              <span className="font-mono text-[10px] text-muted">{draft.resref}</span>
              {drafts[draft.id] && (
                <span className="rounded-sm border border-brass/60 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-brass">
                  edited
                </span>
              )}
              <span className="ml-auto font-mono text-[9px] text-muted">
                draft · this browser only
              </span>
            </div>

            <div className="grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-2">
              {FIELDS.map((field) => (
                <label key={field.key} className={cn('block', field.wide && 'sm:col-span-2')}>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-[0.12em] text-muted">{field.label}</span>
                    <span className="text-[9px] text-muted/70">{field.hint}</span>
                  </span>
                  {field.wide ? (
                    <textarea
                      value={String(draft[field.key] ?? '')}
                      onChange={(event) => patch({ [field.key]: event.target.value } as Partial<SpellDraft>)}
                      rows={field.key === 'effects' ? 3 : 2}
                      spellCheck={false}
                      className="mt-1 w-full resize-y rounded-sm border border-line bg-ink px-2 py-1.5 text-[11px] leading-relaxed text-bone focus:border-brass focus:outline-none"
                    />
                  ) : (
                    <input
                      value={String(draft[field.key] ?? '')}
                      onChange={(event) => patch({ [field.key]: event.target.value } as Partial<SpellDraft>)}
                      spellCheck={false}
                      className="mt-1 h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                    />
                  )}
                </label>
              ))}
            </div>

            <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line px-4 py-2">
              <button
                type="button"
                onClick={resetToSource}
                className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2 py-1 text-[10px] text-bone hover:border-brass"
              >
                <RotateCcw size={11} aria-hidden /> Reset to source
              </button>
              <button
                type="button"
                onClick={removeDraft}
                className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2 py-1 text-[10px] text-muted hover:border-ember hover:text-bone"
              >
                <Trash2 size={11} aria-hidden /> Delete draft
              </button>
              {note && (
                <span role="status" className="min-w-0 flex-1 truncate text-right text-[10px] text-verdigris">
                  {note}
                </span>
              )}
            </div>
          </>
        )}
      </section>

      <aside className="flex min-h-0 flex-col overflow-auto border-l border-line bg-cabinet">
        <div className="border-b border-line px-3 py-2.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Cast preview</span>
          <div className="relative mt-2 border border-line bg-ink">
            <AnimCanvas
              frame={previewFrames[previewFrame] ?? previewFrames[0] ?? null}
              zoom={3}
              className="h-[150px]"
              revision={previewFrame}
            />
            {previewFrames.length === 0 && (
              <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center font-mono text-[9px] leading-relaxed text-muted">
                No animation attached
              </p>
            )}
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={previewing ? stopPreview : previewCast}
              disabled={!draft}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-sm border border-line-strong bg-raised px-2 py-1 text-[10px] text-bone hover:border-brass disabled:opacity-40"
            >
              {previewing ? <Square size={11} /> : <Play size={11} />}
              {previewing ? 'Stop' : 'Preview cast'}
            </button>
            <span className="font-mono text-[9px] text-muted">
              {animationDoc ? `${previewFrames.length} f` : 'no animation'}
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[9px] leading-relaxed text-muted">
            {previewFrames.length > 0
              ? `${animationDoc?.label} · ${sequenceOf(animationDoc!, animationSequence).label}`
              : 'Attach an animation below to see a cast.'}
            {attachedSound ? ` · ${attachedSound.label}` : ''}
          </p>
        </div>

        <div className="border-b border-line px-3 py-2.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Attachments</span>
          <label className="mt-2 block">
            <span className="flex items-center gap-1 text-[10px] text-muted">
              <Sparkles size={10} aria-hidden /> Animation
            </span>
            <select
              value={draft?.animationDocId ?? ''}
              onChange={(event) => patch({ animationDocId: event.target.value || null, animationSequence: 0 })}
              className="mt-1 h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[10px] text-bone focus:border-brass focus:outline-none"
            >
              <option value="">None</option>
              {docs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.label} ({doc.frames.length} f)
                </option>
              ))}
            </select>
          </label>
          {animationDoc && animationDoc.sequences.length > 1 && (
            <label className="mt-1.5 block">
              <span className="text-[10px] text-muted">Sequence</span>
              <select
                value={animationSequence}
                onChange={(event) => patch({ animationSequence: Number(event.target.value) })}
                className="mt-1 h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[10px] text-bone focus:border-brass focus:outline-none"
              >
                {animationDoc.sequences.map((sequence, position) => (
                  <option key={`${sequence.label}-${position}`} value={position}>
                    {sequence.label} ({sequence.frames.length} f)
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="mt-1.5 block">
            <span className="flex items-center gap-1 text-[10px] text-muted">
              <Mic size={10} aria-hidden /> Voice / sound
            </span>
            <select
              value={draft?.soundDocId ?? ''}
              onChange={(event) => patch({ soundDocId: event.target.value || null })}
              className="mt-1 h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[10px] text-bone focus:border-brass focus:outline-none"
            >
              <option value="">None</option>
              {sounds.map((sound) => (
                <option key={sound.id} value={sound.id}>
                  {sound.label}
                </option>
              ))}
            </select>
          </label>
          <p className="mt-2 text-[9px] leading-relaxed text-muted/80">
            The preview plays this sequence and the clip together. Attachments are written into the
            export by source file and sequence name, never by a guessed resref.
          </p>
        </div>

        <div className="border-b border-line px-3 py-2.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Export the workshop</span>
          <button
            type="button"
            onClick={exportJson}
            className="mt-2 flex w-full items-center justify-between gap-2 rounded-sm border border-line px-2 py-1 text-left text-[10px] text-bone hover:border-brass"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileJson size={11} aria-hidden /> Spells JSON
            </span>
            <span className="font-mono text-[9px] text-muted">{edited}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="mt-1 flex w-full items-center justify-between gap-2 rounded-sm border border-line px-2 py-1 text-left text-[10px] text-bone hover:border-brass"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileSpreadsheet size={11} aria-hidden /> Spells CSV
            </span>
            <span className="font-mono text-[9px] text-muted">{edited}</span>
          </button>
          <p className="mt-2 flex gap-1.5 text-[9px] leading-relaxed text-muted/80">
            <Download size={10} className="mt-0.5 shrink-0" aria-hidden />
            Your draft stays in this browser. The export is the portable copy: rules text, level,
            animation sequence and clip, in one file.
          </p>
        </div>
      </aside>
      {fileOpen && (
        <SpellFilePanel spell={fileOpen} docs={docs} sounds={sounds} onClose={() => setFileOpen(null)} />
      )}
    </div>
  );
}

function resrefOf(row: Row): string {
  return String(row.resref ?? row.file ?? '').toUpperCase();
}

function seedDraft(row: Row): SpellDraft {
  const resref = resrefOf(row);
  return {
    id: resref,
    resref,
    name: String(row.name ?? '') || resref,
    type: String(row.type ?? ''),
    school: String(row.school ?? ''),
    level: String(row.level ?? ''),
    castTime: String(row.cast_time ?? ''),
    range: String(row.range ?? ''),
    effects: String(row.effects ?? ''),
    notes: '',
    animationDocId: null,
    animationSequence: 0,
    soundDocId: null,
    updatedAt: new Date().toISOString(),
  };
}

function readDrafts(): Record<string, SpellDraft> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, SpellDraft> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<SpellDraft>;
      if (typeof entry.resref !== 'string' || typeof entry.name !== 'string') continue;
      out[key] = {
        id: entry.id ?? key,
        resref: entry.resref,
        name: entry.name,
        type: String(entry.type ?? ''),
        school: String(entry.school ?? ''),
        level: String(entry.level ?? ''),
        castTime: String(entry.castTime ?? ''),
        range: String(entry.range ?? ''),
        effects: String(entry.effects ?? ''),
        notes: String(entry.notes ?? ''),
        animationDocId: typeof entry.animationDocId === 'string' ? entry.animationDocId : null,
        animationSequence: Number(entry.animationSequence ?? 0) || 0,
        soundDocId: typeof entry.soundDocId === 'string' ? entry.soundDocId : null,
        updatedAt: String(entry.updatedAt ?? new Date().toISOString()),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function csvCell(value: string): string {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
