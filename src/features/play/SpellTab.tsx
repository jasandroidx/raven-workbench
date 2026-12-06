/**
 * Spells in action: a spell row, the card's `.spl` facts, and a cast stage.
 *
 * The pack maps no spell to a BAM and ships none of the `CAS_*` completion WAVs, so the two
 * attachments below are labelled preview choices rather than the spell's own game data. A
 * `.spl`'s real completion-sound resref and icon resref are shown beside them, including
 * whether the card actually carries that WAV.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, Volume2, VolumeX } from 'lucide-react';
import type { Bam } from '@/formats/bam';
import { decodeBamAsync } from '@/formats/bam';
import { decodeSpl, splCastingLabel, splSchoolLabel, splTypeLabel, type SplFields } from '@/formats/spl';
import { toAudioBuffer, type DecodedAudio } from '@/formats/wav';
import { audioContext, playBuffer, type Playback } from '@/features/forge/audioEngine';
import {
  fetchCardFile,
  type CardBam,
  type CardSpl,
  type CardWav,
} from '@/features/forge/card';
import { usePlayback } from '@/features/bench/FramePlayer';
import {
  bamSequences,
  facingAt,
  isCastBam,
  preferredCastSound,
  stepFacing,
} from './facings';
import { loadBamFrames, loadCardSound, type PlayFrame } from './media';
import { Facings, Stage, ZoomControls } from './Stage';
import { Transport } from './Transport';
import { cn } from '@/lib/utils';

type Props = {
  spls: CardSpl[];
  bams: CardBam[];
  wavs: CardWav[];
  /** Display names from the pack's spell rows, by uppercased resref. */
  names: Map<string, string>;
};

type SpellFacts = {
  resref: string;
  fields: SplFields;
} | null;

export function SpellTab({ spls, bams, wavs, names }: Props) {
  const [selected, setSelected] = useState<string | null>(spls[0]?.name ?? null);
  const [filter, setFilter] = useState('');
  const [facts, setFacts] = useState<SpellFacts>(null);
  const [factsLoading, setFactsLoading] = useState(false);
  const [factsProblem, setFactsProblem] = useState<string | null>(null);

  // Only the card's `CA` strips are cast animations. Falling back to every BAM put the whole
  // 10,918-strip library in the dropdown and auto-played the first one ("0202A.bam", a 9-frame
  // BAMC animation) as though it were this spell's cast art. Nothing is picked until asked.
  const castBams = useMemo(() => bams.filter((entry) => isCastBam(entry.name)), [bams]);
  const [castBamName, setCastBamName] = useState<string | null>(null);
  const [castSoundName, setCastSoundName] = useState<string | null>(
    preferredCastSound(wavs)?.name ?? null,
  );

  const [bam, setBam] = useState<Bam | null>(null);
  const [bamProblem, setBamProblem] = useState<string | null>(null);
  const [bamLoading, setBamLoading] = useState(false);
  const [sequenceIndex, setSequenceIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const [frames, setFrames] = useState<PlayFrame[]>([]);
  const [framesLoading, setFramesLoading] = useState(false);
  const [index, setIndex] = useState(0);
  // Paused until the visitor presses Cast; opening the tab must not start an animation.
  const [playing, setPlaying] = useState(false);
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');

  const [soundLoading, setSoundLoading] = useState(false);
  const [soundProblem, setSoundProblem] = useState<string | null>(null);
  const [soundReady, setSoundReady] = useState(false);
  const [casting, setCasting] = useState(false);
  const sound = useRef<{ name: string; audio: DecodedAudio } | null>(null);
  const playback = useRef<Playback | null>(null);
  const castTimer = useRef<number | null>(null);

  const entry = useMemo(() => spls.find((item) => item.name === selected) ?? spls[0] ?? null, [spls, selected]);
  const resref = entry ? entry.name.replace(/\.spl$/i, '').toUpperCase() : '';
  const displayName = names.get(resref) ?? resref;

  const castEntry = useMemo(
    () => (castBamName ? castBams.find((item) => item.name === castBamName) ?? null : null),
    [castBams, castBamName],
  );
  const sounds = wavs;
  const soundEntry = useMemo(
    () => sounds.find((item) => item.name === castSoundName) ?? sounds[0] ?? null,
    [sounds, castSoundName],
  );
  const sequences = useMemo(() => (bam ? bamSequences(bam.cycles) : []), [bam]);
  const sequence = sequences[sequenceIndex] ?? sequences[0] ?? null;
  const available = useMemo(
    () => (sequence ? [...sequence.facings].map((facing) => facing.direction).sort((a, b) => a - b) : []),
    [sequence],
  );

  // The spell's own file, when the card carries it. Its header is the only per-spell visual
  // fact this pack has: casting graphics, school, level, icon and completion sound.
  useEffect(() => {
    if (!entry) {
      setFacts(null);
      return;
    }
    let cancelled = false;
    setFacts(null);
    setFactsProblem(null);
    setFactsLoading(true);
    void (async () => {
      try {
        const file = await fetchCardFile(entry);
        const decoded = decodeSpl(new Uint8Array(await file.arrayBuffer()));
        if (!cancelled) setFacts({ resref, fields: decoded.fields });
      } catch (error) {
        if (!cancelled) setFactsProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setFactsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entry, resref]);

  useEffect(() => {
    if (!castEntry) {
      setBam(null);
      return;
    }
    let cancelled = false;
    setBam(null);
    setBamProblem(null);
    setBamLoading(true);
    setFrames([]);
    setSequenceIndex(0);
    setDirection(0);
    setIndex(0);
    void (async () => {
      try {
        const file = await fetchCardFile(castEntry);
        const decoded = await decodeBamAsync(new Uint8Array(await file.arrayBuffer()));
        if (!cancelled) {
          setBam(decoded);
          setPlaying(false);
        }
      } catch (error) {
        if (!cancelled) setBamProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setBamLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [castEntry]);

  useEffect(() => {
    if (!sequence) {
      setFrames([]);
      return;
    }
    const current = facingAt(sequence.facings, direction) ?? sequence.facings[0] ?? null;
    if (!current || !bam) {
      setFrames([]);
      return;
    }
    if (current.direction !== direction) setDirection(current.direction);
    let cancelled = false;
    setFramesLoading(true);
    setFrames([]);
    setIndex(0);
    void (async () => {
      try {
        const loaded = await loadBamFrames(bam, current.frameIndices);
        if (!cancelled) setFrames(loaded);
      } catch (error) {
        if (!cancelled) setBamProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setFramesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bam, sequence, direction]);

  // Decode the chosen clip once so the Cast button only has to start a buffer.
  useEffect(() => {
    if (!soundEntry) {
      sound.current = null;
      setSoundReady(false);
      return;
    }
    let cancelled = false;
    sound.current = null;
    setSoundReady(false);
    setSoundProblem(null);
    setSoundLoading(true);
    void (async () => {
      try {
        const loaded = await loadCardSound(soundEntry);
        if (cancelled) return;
        sound.current = { name: soundEntry.name, audio: loaded.audio };
        setSoundReady(true);
      } catch (error) {
        if (!cancelled) setSoundProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setSoundLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [soundEntry]);

  usePlayback({ count: frames.length, fps, playing, loop, index, onIndex: setIndex, onPlaying: setPlaying });

  useEffect(
    () => () => {
      playback.current?.stop();
      if (castTimer.current !== null) window.clearTimeout(castTimer.current);
    },
    [],
  );

  const stopSound = () => {
    playback.current?.stop();
    playback.current = null;
    if (castTimer.current !== null) window.clearTimeout(castTimer.current);
    castTimer.current = null;
    setCasting(false);
  };

  function cast() {
    stopSound();
    setIndex(0);
    setPlaying(true);
    const clip = sound.current;
    if (!clip) return;
    try {
      const context = audioContext();
      void context.resume();
      const buffer = toAudioBuffer(context, clip.audio);
      setCasting(true);
      playback.current = playBuffer(buffer, { volume: 0.9 }, () => {
        setCasting(false);
        playback.current = null;
      });
      if (castTimer.current !== null) window.clearTimeout(castTimer.current);
      castTimer.current = window.setTimeout(
        () => setCasting(false),
        Math.max(400, buffer.duration * 1000),
      );
    } catch (error) {
      setSoundProblem(error instanceof Error ? error.message : String(error));
      setCasting(false);
    }
  }

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return spls;
    return spls.filter((item) => {
      const stem = item.name.replace(/\.spl$/i, '').toUpperCase();
      return (
        item.name.toLowerCase().includes(needle) ||
        stem.includes(needle.toUpperCase()) ||
        (names.get(stem) ?? '').toLowerCase().includes(needle)
      );
    });
  }, [spls, filter, names]);

  const completionOnCard = Boolean(
    facts?.fields.completionSound &&
      wavs.some(
        (item) => item.name.replace(/\.(wav|wavc)$/i, '').toUpperCase() ===
          facts.fields.completionSound.toUpperCase(),
      ),
  );

  const frame = frames[index] ?? null;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-line bg-cabinet">
        <div className="border-b border-line px-2 py-2">
          <div className="relative">
            <Search
              size={11}
              aria-hidden
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter spells"
              aria-label="Filter spells"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 font-mono text-[10px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {matches.length === 0 ? (
            <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
              {spls.length === 0 ? 'The card lists no .spl files.' : 'No spell matches this filter.'}
            </p>
          ) : (
            matches.map((item) => {
              const stem = item.name.replace(/\.spl$/i, '').toUpperCase();
              const label = names.get(stem);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => setSelected(item.name)}
                  aria-pressed={item.name === entry?.name}
                  className={cn(
                    'flex w-full items-baseline gap-2 border-b border-line/50 px-3 py-2 text-left',
                    item.name === entry?.name ? 'bg-raised' : 'hover:bg-raised/60',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-bone">{label ?? stem}</span>
                    <span className="block truncate font-mono text-[9px] text-muted">{stem}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
        <p className="shrink-0 border-t border-line px-3 py-2 font-mono text-[9px] text-muted">
          {matches.length} of {spls.length} spell files
        </p>
      </aside>

      <section className="flex min-h-0 flex-col overflow-auto p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-[10px] uppercase tracking-[0.14em] text-muted">Spell</span>
          <span className="font-display text-[16px] leading-none text-bone">{displayName}</span>
          <span className="font-mono text-[10px] text-muted">{resref}</span>
          {facts && (
            <span className="font-mono text-[10px] text-muted">
              level {facts.fields.level} · {splTypeLabel(facts.fields.type)} ·{' '}
              {splSchoolLabel(facts.fields.school)}
            </span>
          )}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_260px]">
          <div className="flex min-h-0 flex-col">
            {!castEntry ? (
              <Empty
                title="Pick a cast strip"
                body={
                  castBams.length === 0
                    ? 'The card lists no CA cast strip.'
                    : 'Choose one under Cast attachments on the right; nothing plays until you do.'
                }
              />
            ) : bamLoading ? (
              <Empty title="Reading the cast strip" body={castEntry.name} busy />
            ) : bamProblem ? (
              <Empty title="The cast animation did not decode" body={bamProblem} />
            ) : (
              <Stage frame={frame} zoom={zoom} className="min-h-[260px] flex-1">
                <div className="pointer-events-none absolute inset-x-2 bottom-1 flex items-end justify-between font-mono text-[10px] text-muted">
                  <span>
                    {framesLoading
                      ? 'DECODING…'
                      : `FRAME ${frame ? String(index + 1).padStart(2, '0') : '—'} / ${frames.length}`}
                  </span>
                  <span className="truncate text-right">
                    {castEntry?.name ?? '—'} · {sequence?.label ?? '—'}
                  </span>
                </div>
              </Stage>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={cast}
                disabled={!castEntry || !soundReady || frames.length === 0}
                className="inline-flex items-center gap-1.5 rounded-sm border border-brass bg-raised px-3 py-1.5 text-[11px] text-bone hover:bg-brass/15 disabled:opacity-40"
              >
                {casting ? <Volume2 size={13} aria-hidden /> : <VolumeX size={13} aria-hidden />}
                Cast
              </button>
              <span className="font-mono text-[9px] text-muted">
                {soundLoading
                  ? 'reading the clip…'
                  : soundProblem
                    ? soundProblem
                    : soundReady
                      ? `${soundEntry?.name ?? ''} · ${(
                          (sound.current?.audio.info.durationMs ?? 0) / 1000
                        ).toFixed(2)} s`
                      : 'no clip loaded'}
              </span>
            </div>

            <div className="mt-2">
              <Transport
                index={index}
                total={frames.length}
                playing={playing}
                fps={fps}
                loop={loop}
                onIndex={setIndex}
                onPlaying={setPlaying}
                onFps={setFps}
                onLoop={setLoop}
                onRotate={
                  sequence && sequence.facings.length > 1
                    ? (delta) => {
                        setDirection((current) => stepFacing(sequence.facings, current, delta));
                        setIndex(0);
                      }
                    : undefined
                }
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              {sequence && sequence.facings.length > 1 && (
                <Facings
                  available={available}
                  value={direction}
                  onChange={(next) => {
                    setDirection(next);
                    setIndex(0);
                  }}
                />
              )}
              <ZoomControls zoom={zoom} onZoom={setZoom} />
            </div>
          </div>

          <aside className="flex flex-col gap-2 border border-line bg-cabinet p-3">
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-brass">Spell facts</p>
            {factsLoading ? (
              <p className="flex items-center gap-2 font-mono text-[10px] text-muted">
                <Loader2 size={11} className="animate-spin" aria-hidden /> reading {entry?.name}…
              </p>
            ) : factsProblem ? (
              <p className="font-mono text-[10px] leading-relaxed text-ember">{factsProblem}</p>
            ) : facts ? (
              <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-2 gap-y-1 font-mono text-[10px]">
                <dt className="text-muted">Level</dt>
                <dd className="text-bone">{facts.fields.level}</dd>
                <dt className="text-muted">Type</dt>
                <dd className="truncate text-bone">{splTypeLabel(facts.fields.type)}</dd>
                <dt className="text-muted">School</dt>
                <dd className="truncate text-bone">{splSchoolLabel(facts.fields.school)}</dd>
                <dt className="text-muted">Graphics</dt>
                <dd className="truncate text-bone">{splCastingLabel(facts.fields.castingGraphics)}</dd>
                <dt className="text-muted">Icon</dt>
                <dd className="truncate text-bone">{facts.fields.icon || '—'}</dd>
                <dt className="text-muted">Sound</dt>
                <dd className="truncate text-bone">
                  {facts.fields.completionSound || '—'}
                  <span className={cn('ml-1 text-[9px]', completionOnCard ? 'text-verdigris' : 'text-ember')}>
                    {facts.fields.completionSound
                      ? completionOnCard
                        ? 'on card'
                        : 'not on card'
                      : ''}
                  </span>
                </dd>
              </dl>
            ) : (
              <p className="font-mono text-[10px] text-muted">No spell file selected.</p>
            )}

            <div className="mt-1 border-t border-line pt-2">
              <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-brass">
                Cast attachments
              </p>
              <label className="mt-1 block font-mono text-[9px] text-muted">
                Animation
                <select
                  value={castEntry?.name ?? ''}
                  onChange={(event) => {
                    setCastBamName(event.target.value);
                    setSoundProblem(null);
                  }}
                  className="mt-0.5 h-7 w-full rounded-sm border border-line bg-ink px-1 text-[10px] text-bone focus:border-brass focus:outline-none"
                >
                  {castBams.length === 0 ? (
                    <option value="">No cast animation on the card</option>
                  ) : (
                    <option value="">Pick a cast strip</option>
                  )}
                  {castBams.map((item) => (
                    <option key={item.path} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              {sequences.length > 1 && (
                <label className="mt-1 block font-mono text-[9px] text-muted">
                  Sequence
                  <select
                    value={sequenceIndex}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setSequenceIndex(next);
                      setDirection(sequences[next]?.facings[0]?.direction ?? 0);
                      setIndex(0);
                    }}
                    className="mt-0.5 h-7 w-full rounded-sm border border-line bg-ink px-1 text-[10px] text-bone focus:border-brass focus:outline-none"
                  >
                    {sequences.map((item) => (
                      <option key={item.index} value={item.index}>
                        {item.label} · {item.facings.length} facing
                        {item.facings.length === 1 ? '' : 's'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="mt-1 block font-mono text-[9px] text-muted">
                Clip
                <select
                  value={soundEntry?.name ?? ''}
                  onChange={(event) => {
                    stopSound();
                    setCastSoundName(event.target.value);
                  }}
                  className="mt-0.5 h-7 w-full rounded-sm border border-line bg-ink px-1 text-[10px] text-bone focus:border-brass focus:outline-none"
                >
                  {wavs.map((item) => (
                    <option key={item.path} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className="mt-auto border-t border-line pt-2 font-mono text-[9px] leading-relaxed text-muted/80">
              The card maps no spell to a BAM and ships none of the spell files’ `CAS_*` sounds.
              The strip and clip above are preview attachments, not a game-accurate cast. The
              spell’s own icon, school, level and completion-sound resref come from its .spl.
            </p>
          </aside>
        </div>
      </section>
    </div>
  );
}

function Empty({ title, body, busy = false }: { title: string; body: string; busy?: boolean }) {
  return (
    <div className="flex min-h-[260px] flex-1 items-center justify-center border border-line bg-ink p-6">
      <div className="max-w-[420px] text-center">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Cast stage</p>
        <h3 className="mt-2 flex items-center justify-center gap-2 font-display text-[22px] leading-tight text-bone">
          {busy && <Loader2 size={16} className="animate-spin text-brass" aria-hidden />}
          {title}
        </h3>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}
