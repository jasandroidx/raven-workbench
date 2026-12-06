/**
 * BAM playback: the card's BAM and BAMC strips, decoded in the page by `src/formats/bam.ts`.
 *
 * A cycle is a sequence of frame indices; the files store cycles sequence-major, nine
 * facings per sequence, so the facing buttons are real cycles, not a transformed frame.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import type { Bam } from '@/formats/bam';
import { decodeBamAsync } from '@/formats/bam';
import { usePlayback, prefersReducedMotion } from '@/features/bench/FramePlayer';
import { fetchCardFile, formatBytes, type CardBam } from '@/features/forge/card';
import { bamSequences, facingAt, stepFacing } from './facings';
import { loadBamFrames, type PlayFrame } from './media';
import { Facings, Stage, ZoomControls } from './Stage';
import { Transport } from './Transport';
import { cn } from '@/lib/utils';

type Props = { bams: CardBam[] };

/** The card holds 10,918 strips; mounting a button for each blocks the main thread for seconds. */
const VISIBLE_LIMIT = 300;

export function BamTab({ bams }: Props) {
  // Nothing is selected until the visitor picks one. The first name in the list is arbitrary
  // — on the real card it is "0202A.bam", a 9-frame BAMC strip, which then played on loop as
  // if it were the point of the screen.
  const [name, setName] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [visible, setVisible] = useState(VISIBLE_LIMIT);
  const [bam, setBam] = useState<Bam | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sequenceIndex, setSequenceIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const [frames, setFrames] = useState<PlayFrame[]>([]);
  const [framesLoading, setFramesLoading] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');

  const entry = useMemo(
    () => (name ? bams.find((item) => item.name === name) ?? null : null),
    [bams, name],
  );
  useEffect(() => setVisible(VISIBLE_LIMIT), [filter, bams]);
  const sequences = useMemo(() => (bam ? bamSequences(bam.cycles) : []), [bam]);
  const sequence = sequences[sequenceIndex] ?? sequences[0] ?? null;
  const available = useMemo(
    () => (sequence ? [...sequence.facings].map((facing) => facing.direction).sort((a, b) => a - b) : []),
    [sequence],
  );

  useEffect(() => {
    if (!entry) {
      setBam(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setProblem(null);
    setBam(null);
    setFrames([]);
    setSequenceIndex(0);
    setDirection(0);
    setIndex(0);
    void (async () => {
      try {
        const file = await fetchCardFile(entry);
        const decoded = await decodeBamAsync(new Uint8Array(await file.arrayBuffer()));
        if (!cancelled) {
          setBam(decoded);
          setPlaying(!prefersReducedMotion());
        }
      } catch (error) {
        if (!cancelled) setProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entry]);

  useEffect(() => {
    if (!sequence) {
      setFrames([]);
      return;
    }
    const current = facingAt(sequence.facings, direction) ?? sequence.facings[0] ?? null;
    if (!current) {
      setFrames([]);
      return;
    }
    if (current.direction !== direction) setDirection(current.direction);
    if (!bam) return;
    let cancelled = false;
    setFramesLoading(true);
    setFrames([]);
    setIndex(0);
    void (async () => {
      try {
        const loaded = await loadBamFrames(bam, current.frameIndices);
        if (!cancelled) setFrames(loaded);
      } catch (error) {
        if (!cancelled) setProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setFramesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bam, sequence, direction]);

  usePlayback({ count: frames.length, fps, playing, loop, index, onIndex: setIndex, onPlaying: setPlaying });

  const totalRef = useRef(0);
  totalRef.current = frames.length;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;
      if (target && target.isContentEditable) return;
      const total = totalRef.current;
      if (total === 0) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((value) => Math.max(0, value - 1));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((value) => Math.min(total - 1, value + 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return bams;
    return bams.filter((item) => item.name.toLowerCase().includes(needle));
  }, [bams, filter]);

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
              placeholder="Filter BAMs"
              aria-label="Filter BAM files"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 font-mono text-[10px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {matches.length === 0 ? (
            <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
              {bams.length === 0 ? 'The card lists no BAM.' : 'No BAM matches this filter.'}
            </p>
          ) : (
            matches.slice(0, visible).map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => setName(item.name)}
                aria-pressed={item.name === entry?.name}
                className={cn(
                  'flex w-full items-baseline gap-2 border-b border-line/50 px-3 py-2 text-left',
                  item.name === entry?.name ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[11px] text-bone">{item.name}</span>
                  <span className="block font-mono text-[9px] text-muted">
                    {item.frames} frames · {item.cycles} cycles · {formatBytes(item.bytes)}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
        <p className="shrink-0 border-t border-line px-3 py-2 font-mono text-[9px] text-muted">
          {matches.length > VISIBLE_LIMIT
            ? `Showing ${Math.min(visible, matches.length)} of ${matches.length} matches`
            : `${matches.length} of ${bams.length} BAMs`}
          {visible < matches.length && (
            <button
              type="button"
              onClick={() => setVisible((count) => count + VISIBLE_LIMIT)}
              className="mt-1 block font-mono text-[9px] text-brass underline hover:text-bone"
            >
              Show {Math.min(VISIBLE_LIMIT, matches.length - visible)} more
            </button>
          )}
          <span className="mt-0.5 block text-muted/70">
            Frames, cycles and versions are read from each file’s header.
          </span>
        </p>
      </aside>

      <section className="flex min-h-0 flex-col p-3">
        {!entry ? (
          <Empty
            title={bams.length === 0 ? 'No BAM on the card' : 'Pick a BAM'}
            body={
              bams.length === 0
                ? "The server lists no readable BAM under the card's animation folders."
                : `The card lists ${bams.length.toLocaleString()} strips. Choose one on the left; nothing plays until you do.`
            }
          />
        ) : loading ? (
          <Empty title={`Reading ${entry.name}`} body="Decoding its palette, frame entries and cycles in this page." busy />
        ) : problem ? (
          <Empty title={`${entry.name} did not decode`} body={problem} />
        ) : !bam ? (
          <Empty title="No BAM selected" body="Pick a strip on the left." />
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-muted">BAM</span>
              <span className="font-display text-[16px] leading-none text-bone">{entry.name}</span>
              <span className="font-mono text-[10px] text-muted">
                BAM v{bam.version.slice(1)} · {bam.frameCount} frames · {bam.cycleCount} cycles ·{' '}
                {sequences.length} sequence{sequences.length === 1 ? '' : 's'}
              </span>
            </div>

            {sequences.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[10px] text-muted">Sequence</span>
                {sequences.map((item) => (
                  <button
                    key={item.index}
                    type="button"
                    onClick={() => {
                      setSequenceIndex(item.index);
                      setDirection(item.facings[0]?.direction ?? 0);
                      setIndex(0);
                    }}
                    aria-pressed={item.index === sequenceIndex}
                    className={cn(
                      'rounded-sm border px-1.5 py-0.5 font-mono text-[10px]',
                      item.index === sequenceIndex
                        ? 'border-brass text-bone'
                        : 'border-line text-muted hover:text-bone',
                    )}
                  >
                    {item.label}
                    <span className="ml-1 text-muted/70">{item.facings.length}</span>
                  </button>
                ))}
              </div>
            )}

            <Stage frame={frame} zoom={zoom} className="min-h-0 flex-1">
              <div className="pointer-events-none absolute inset-x-2 bottom-1 flex items-end justify-between font-mono text-[10px] text-muted">
                <span>
                  {framesLoading
                    ? 'DECODING…'
                    : `FRAME ${frame ? String(index + 1).padStart(2, '0') : '—'} / ${frames.length} · ${
                        frame ? `${frame.width}×${frame.height}` : '—'
                      }`}
                </span>
                <span className="truncate text-right">
                  {entry.name} · {sequence?.label ?? '—'}
                </span>
              </div>
            </Stage>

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
              {sequence && sequence.facings.length > 1 ? (
                <Facings
                  available={available}
                  value={direction}
                  onChange={(next) => {
                    setDirection(next);
                    setIndex(0);
                  }}
                />
              ) : (
                <span className="font-mono text-[10px] text-muted">
                  This file has one cycle, so it carries no separate facing.
                </span>
              )}
              <ZoomControls zoom={zoom} onZoom={setZoom} />
            </div>

            <p className="mt-2 border-t border-line pt-2 font-mono text-[9px] leading-relaxed text-muted">
              {bam.warnings.length > 0
                ? `Decoder notes: ${bam.warnings.slice(0, 2).join(' · ')}`
                : 'Each facing is a real cycle in the file; the rotate buttons pick that cycle at the same frame position.'}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function Empty({ title, body, busy = false }: { title: string; body: string; busy?: boolean }) {
  return (
    <div className="flex min-h-[320px] flex-1 items-center justify-center border border-line bg-ink p-6">
      <div className="max-w-[440px] text-center">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Specimen plate</p>
        <h3 className="mt-2 flex items-center justify-center gap-2 font-display text-[22px] leading-tight text-bone">
          {busy && <Loader2 size={16} className="animate-spin text-brass" aria-hidden />}
          {title}
        </h3>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}
