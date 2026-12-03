/**
 * The spell-file workshop: a `.spl` opened as data.
 *
 * The header fields are patched into a copy of the original bytes, never re-synthesised, so
 * extended headers, feature blocks and every byte this editor does not understand survive an
 * export untouched. The sample spell also carries a cast animation and a voice, because a
 * generated `.spl` cannot reference a BAM the workbench has not opened.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Mic, Play, Save, Sparkles, Square, X } from 'lucide-react';
import {
  encodeSpl,
  splCastingLabel,
  splSchoolLabel,
  splSecondaryLabel,
  splTypeLabel,
  type SplFields,
} from '@/formats/spl';
import { downloadBytes } from '@/lib/download';
import { sampleCastFor } from '@/lib/samples';
import { cn } from '@/lib/utils';
import { playBuffer, type Playback } from './audioEngine';
import { AnimCanvas } from './AnimCanvas';
import { framesOf, sequenceOf } from './spriteDoc';
import type { SoundDoc, SpellFile, SpriteDoc } from './types';

type Props = {
  spell: SpellFile;
  docs: SpriteDoc[];
  sounds: SoundDoc[];
  onClose: () => void;
};

const TYPE_VALUES = [0, 1, 2, 3, 4, 5];
const SCHOOL_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SECONDARY_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const CASTING_VALUES = [0, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34];

function baseName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? path).toLowerCase();
}

/** The resref a `.spl` would be loaded under: its file name, uppercased. */
export function splResref(spell: SpellFile): string {
  const stem = spell.fileName.replace(/\.[^.]+$/, '');
  return stem.slice(0, 8).toUpperCase();
}

export function SpellFilePanel({ spell, docs, sounds, onClose }: Props) {
  const [fields, setFields] = useState<SplFields>(spell.fields);
  const hint = useMemo(() => sampleCastFor(spell.fileName), [spell.fileName]);
  const [animationDocId, setAnimationDocId] = useState<string | null>(null);
  const [sequence, setSequence] = useState(hint?.animationSequence ?? 0);
  const [soundDocId, setSoundDocId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [frame, setFrame] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const playback = useRef<Playback | null>(null);
  const timer = useRef<number | null>(null);

  // The documents load before the panel opens in the sample path, but a file opened in the
  // same pick as its animation can resolve a tick later; seed whenever they arrive.
  useEffect(() => {
    if (animationDocId) return;
    const match = hint ? docs.find((doc) => baseName(doc.fileName) === hint.animationFile) : null;
    if (match) setAnimationDocId(match.id);
  }, [docs, hint, animationDocId]);
  useEffect(() => {
    if (soundDocId) return;
    const match = hint ? sounds.find((sound) => baseName(sound.fileName) === hint.soundFile) : null;
    if (match) setSoundDocId(match.id);
  }, [sounds, hint, soundDocId]);

  const iconDoc = useMemo(
    () => docs.find((doc) => doc.label.toUpperCase() === fields.icon.trim().toUpperCase()) ?? null,
    [docs, fields.icon],
  );
  const animationDoc = useMemo(
    () => docs.find((doc) => doc.id === animationDocId) ?? null,
    [docs, animationDocId],
  );
  const sequenceIndex = Math.min(sequence, Math.max(0, (animationDoc?.sequences.length ?? 1) - 1));
  const frames = useMemo(
    () => (animationDoc ? framesOf(animationDoc, sequenceIndex) : []),
    [animationDoc, sequenceIndex],
  );
  const attachedSound = sounds.find((sound) => sound.id === soundDocId) ?? null;

  const stop = () => {
    playback.current?.stop();
    playback.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setPreviewing(false);
    setFrame(0);
  };

  useEffect(() => () => {
    playback.current?.stop();
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    if (!previewing || frames.length === 0) return;
    const interval = window.setInterval(() => setFrame((current) => (current + 1) % frames.length), 90);
    return () => window.clearInterval(interval);
  }, [previewing, frames.length]);

  function previewCast() {
    stop();
    setPreviewing(true);
    setFrame(0);
    if (attachedSound?.buffer) {
      playback.current = playBuffer(attachedSound.buffer, { volume: 0.85 }, () => {
        playback.current = null;
      });
    }
    const span = Math.max(1200, frames.length * 90 + 300);
    timer.current = window.setTimeout(() => {
      setPreviewing(false);
      setFrame(0);
      timer.current = null;
    }, span);
  }

  function exportSpl() {
    try {
      const bytes = encodeSpl(spell.bytes, fields);
      downloadBytes(bytes, `${splResref(spell)}.spl`, 'application/octet-stream');
      setNote(
        `Exported ${bytes.length} bytes: ${splTypeLabel(fields.type)} level ${fields.level}, ${splSchoolLabel(fields.school)}. Open that file again to see the same fields.`,
      );
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }
  }

  const patch = (changes: Partial<SplFields>) => setFields((current) => ({ ...current, ...changes }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Spell file ${spell.fileName}`}
      data-testid="spell-file-panel"
    >
      <div className="flex max-h-full w-full max-w-[1040px] flex-col overflow-hidden border border-line-strong bg-cabinet shadow-xl">
        <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Spell file</p>
            <h2 className="truncate font-display text-[20px] leading-tight text-bone">
              {spell.label} <span className="font-mono text-[11px] text-muted">{spell.fileName}</span>
            </h2>
          </div>
          <span className="ml-auto font-mono text-[10px] text-muted">
            {spell.bytes.length} bytes · SPL v1
          </span>
          <button
            type="button"
            onClick={() => {
              stop();
              onClose();
            }}
            aria-label="Close spell file"
            className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
          >
            <X size={13} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 overflow-auto md:grid-cols-[minmax(0,1fr)_300px]">
          <section className="min-w-0 border-b border-line md:border-b-0 md:border-r">
            <div className="grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-2">
              <Field label="Spell type">
                <select
                  aria-label="Spell type"
                  value={fields.type}
                  onChange={(event) => patch({ type: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {[...new Set([...TYPE_VALUES, fields.type])].map((value) => (
                    <option key={value} value={value}>
                      {value} · {splTypeLabel(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Spell level">
                <input
                  aria-label="Spell level"
                  type="number"
                  min={0}
                  max={9}
                  value={fields.level}
                  onChange={(event) => patch({ level: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </Field>
              <Field label="School">
                <select
                  aria-label="School"
                  value={fields.school}
                  onChange={(event) => patch({ school: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {[...new Set([...SCHOOL_VALUES, fields.school])].map((value) => (
                    <option key={value} value={value}>
                      {value} · {splSchoolLabel(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Secondary type">
                <select
                  aria-label="Secondary type"
                  value={fields.secondaryType}
                  onChange={(event) => patch({ secondaryType: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {[...new Set([...SECONDARY_VALUES, fields.secondaryType])].map((value) => (
                    <option key={value} value={value}>
                      {value} · {splSecondaryLabel(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Casting graphics">
                <select
                  aria-label="Casting graphics"
                  value={fields.castingGraphics}
                  onChange={(event) => patch({ castingGraphics: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {[...new Set([...CASTING_VALUES, fields.castingGraphics])].sort((a, b) => a - b).map((value) => (
                    <option key={value} value={value}>
                      {value} · {splCastingLabel(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Exclusion flags">
                <input
                  aria-label="Exclusion flags"
                  type="number"
                  min={0}
                  value={fields.exclusion}
                  onChange={(event) => patch({ exclusion: Number(event.target.value) })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </Field>
              <Field label="Spellbook icon">
                <input
                  aria-label="Spellbook icon"
                  value={fields.icon}
                  maxLength={8}
                  onChange={(event) => patch({ icon: event.target.value.toUpperCase() })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </Field>
              <Field label="Completion sound">
                <input
                  aria-label="Completion sound"
                  value={fields.completionSound}
                  maxLength={8}
                  onChange={(event) => patch({ completionSound: event.target.value.toUpperCase() })}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2">
              <button
                type="button"
                onClick={exportSpl}
                data-testid="export-spl"
                className="inline-flex items-center gap-1.5 rounded-sm border border-brass/70 bg-raised px-2.5 py-1 text-[11px] text-bone hover:border-brass"
              >
                <Save size={11} aria-hidden /> Export SPL
              </button>
              <span className="font-mono text-[9px] text-muted">
                patches this file&apos;s header; every other byte is kept
              </span>
              {note && (
                <span role="status" className="min-w-0 flex-1 truncate text-right text-[10px] text-verdigris">
                  {note}
                </span>
              )}
            </div>

            {spell.warnings.length > 0 && (
              <ul className="border-t border-line px-4 py-2 text-[10px] leading-relaxed text-muted">
                {spell.warnings.map((warning) => (
                  <li key={warning}>· {warning}</li>
                ))}
              </ul>
            )}
          </section>

          <aside className="flex min-h-0 flex-col overflow-auto bg-cabinet">
            <div className="border-b border-line px-3 py-2.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Spellbook icon</span>
              <div className="relative mt-2 border border-line bg-ink" data-testid="spell-icon">
                <AnimCanvas frame={iconDoc?.frames[0] ?? null} zoom={3} className="h-[92px]" revision={0} />
                {!iconDoc && (
                  <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-3 text-center font-mono text-[9px] leading-relaxed text-muted">
                    {fields.icon ? `${fields.icon}: no BAM with that resref is open` : 'No icon resref'}
                  </p>
                )}
              </div>
              <p className="mt-1.5 font-mono text-[9px] text-muted">
                {iconDoc ? `${iconDoc.fileName} · ${iconDoc.frames[0]?.width ?? 0}×${iconDoc.frames[0]?.height ?? 0}` : 'icon resref'}
              </p>
            </div>

            <div className="border-b border-line px-3 py-2.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Cast preview</span>
              <div className="relative mt-2 border border-line bg-ink">
                <AnimCanvas
                  frame={frames[frame] ?? frames[0] ?? null}
                  zoom={3}
                  className="h-[150px]"
                  revision={frame}
                />
                {frames.length === 0 && (
                  <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center font-mono text-[9px] leading-relaxed text-muted">
                    No animation attached
                  </p>
                )}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={previewing ? stop : previewCast}
                  aria-label={previewing ? 'Stop cast' : 'Preview cast'}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-sm border border-line-strong bg-raised px-2 py-1 text-[10px] text-bone hover:border-brass"
                >
                  {previewing ? <Square size={11} /> : <Play size={11} />}
                  {previewing ? 'Stop' : 'Preview cast'}
                </button>
                <span className="font-mono text-[9px] text-muted">{frames.length} f</span>
              </div>
              <p className="mt-1.5 font-mono text-[9px] leading-relaxed text-muted">
                {animationDoc
                  ? `${animationDoc.label} · ${sequenceOf(animationDoc, sequenceIndex).label}`
                  : 'Attach an animation below'}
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
                  aria-label="Cast animation"
                  value={animationDocId ?? ''}
                  onChange={(event) => {
                    setAnimationDocId(event.target.value || null);
                    setSequence(0);
                    stop();
                  }}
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
                    aria-label="Cast sequence"
                    value={sequenceIndex}
                    onChange={(event) => {
                      setSequence(Number(event.target.value));
                      setFrame(0);
                    }}
                    className="mt-1 h-7 w-full rounded-sm border border-line bg-ink px-1.5 text-[10px] text-bone focus:border-brass focus:outline-none"
                  >
                    {animationDoc.sequences.map((entry, position) => (
                      <option key={`${entry.label}-${position}`} value={position}>
                        {entry.label} ({entry.frames.length} f)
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
                  aria-label="Cast sound"
                  value={soundDocId ?? ''}
                  onChange={(event) => setSoundDocId(event.target.value || null)}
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
              <p className={cn('mt-2 text-[9px] leading-relaxed text-muted/80')}>
                The preview plays this sequence and clip together. The SPL keeps its own icon resref,
                casting graphics and completion sound; the animation is a workbench attachment.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-[0.12em] text-muted">{label}</span>
      {children}
    </label>
  );
}
