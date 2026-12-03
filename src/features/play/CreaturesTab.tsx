/**
 * The creature reel: the card's own `<family><sequence><variant><facing>` PNG sets.
 *
 * One stem holds one facing's frames. Rotating swaps to the sibling stem for that facing —
 * the card's real art, not a turned copy — and zoom is the canvas draw scale. The pack ships
 * no action names, so a sequence is numbered exactly as the card numbers it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { usePlayback, prefersReducedMotion } from '@/features/bench/FramePlayer';
import type { CreatureGroup } from './facings';
import { facingAt, stepFacing } from './facings';
import { fetchCardSetFrames, loadPngFrames, maybeMergeTiles, type PlayFrame } from './media';
import { Facings, Stage, ZoomControls } from './Stage';
import { Transport } from './Transport';
import { cn } from '@/lib/utils';

type Props = { groups: CreatureGroup[] };

type FacingFrames = { direction: number; frames: PlayFrame[] };

export function CreaturesTab({ groups }: Props) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [facings, setFacings] = useState<FacingFrames[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const [noFrames, setNoFrames] = useState<boolean>(false);
  const [direction, setDirection] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');

  const group = useMemo(
    () => (selectedKey ? groups.find((entry) => entry.key === selectedKey) ?? null : null),
    [groups, selectedKey],
  );

  useEffect(() => {
    if (!group) {
      setFacings([]);
      setStatus('idle');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    setProblem(null);
    setFacings([]);
    setIndex(0);
    void (async () => {
      // Progressive loading: load first facing immediately, rest in background
      const facings = group.facings;
      if (facings.length === 0) {
        setStatus('error');
        setNoFrames(true);
        setProblem('the card listed no facings for this sequence');
        return;
      }

      // Load first facing proactively
      const firstFacing = facings[0];
      let firstResult: FacingFrames | null = null;
      try {
        const refs = await fetchCardSetFrames(firstFacing.stem);
        const frames = await loadPngFrames(refs);
        firstResult = { direction: firstFacing.direction, frames: await maybeMergeTiles(frames) };
      } catch (error) {
        // First facing failed, try to load others
        console.error('Failed to load first facing:', error);
      }

      if (cancelled) return;

      // Show first facing immediately if it loaded
      if (firstResult && firstResult.frames.length > 0) {
        setFacings([firstResult]);
        setDirection(firstResult.direction);
        setStatus('ready');
        setPlaying(!prefersReducedMotion());
        setNoFrames(false);
      } else {
        // First facing failed or has no frames, load all facings
        setStatus('loading');
      }

      // Load remaining facings in background
      const remainingPromises = facings.slice(1).map(async (facing): Promise<FacingFrames> => {
        const refs = await fetchCardSetFrames(facing.stem);
        const frames = await loadPngFrames(refs);
        return { direction: facing.direction, frames: await maybeMergeTiles(frames) };
      });

      try {
        const remainingResults = await Promise.allSettled(remainingPromises);
        if (cancelled) return;

        const loaded = remainingResults
          .filter((result): result is PromiseFulfilledResult<FacingFrames> => result.status === 'fulfilled')
          .map((result) => result.value)
          .filter((entry) => entry.frames.length > 0);

        if (firstResult && firstResult.frames.length > 0) {
          // Add remaining facings to the ones we already have
          setFacings([firstResult, ...loaded]);
        } else if (loaded.length > 0) {
          // First failed, use the ones that loaded
          setFacings(loaded);
          setDirection(loaded[0]?.direction ?? 0);
          setStatus('ready');
          setPlaying(!prefersReducedMotion());
          setNoFrames(false);
        } else {
          // Nothing loaded
          setStatus('error');
          setNoFrames(true);
          setProblem('the card listed no filled frames for this sequence');
        }
      } catch (error) {
        if (cancelled) return;
        // If background loading failed but we have firstFacing, keep showing it
        if (firstResult && firstResult.frames.length > 0) {
          setFacings([firstResult]);
        } else {
          setStatus('error');
          setNoFrames(true);
          setProblem(error instanceof Error ? error.message : 'Failed to load frames');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [group]);

  const available = useMemo(
    () => [...facings].sort((left, right) => left.direction - right.direction).map((entry) => entry.direction),
    [facings],
  );
  const active = facingAt(facings, direction);
  const frames = active?.frames ?? [];

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, frames.length - 1)));
  }, [frames.length, direction]);

  usePlayback({ count: frames.length, fps, playing, loop, index, onIndex: setIndex, onPlaying: setPlaying });

  const keyboard = useRef({ index, frames: frames.length, playing });
  keyboard.current = { index, frames: frames.length, playing };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName)) return;
      if (target && target.isContentEditable) return;
      const total = keyboard.current.frames;
      if (total === 0) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((value) => Math.max(0, value - (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((value) => Math.min(total - 1, value + (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'Home') {
        event.preventDefault();
        setIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setIndex(total - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return groups;
    return groups.filter(
      (entry) =>
        entry.key.toLowerCase().includes(needle) || entry.family.toLowerCase().includes(needle),
    );
  }, [groups, filter]);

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
              placeholder="Filter sequences"
              aria-label="Filter creature sequences"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 font-mono text-[10px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {matches.length === 0 ? (
            <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
              {groups.length === 0
                ? 'The card lists no creature animation sequence.'
                : 'No sequence matches this filter.'}
            </p>
          ) : (
            matches.map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={() => {
                  setSelectedKey(entry.key);
                  setPlaying(true);
                }}
                aria-pressed={entry.key === group?.key}
                className={cn(
                  'flex w-full items-baseline gap-2 border-b border-line/50 px-3 py-2 text-left',
                  entry.key === group?.key ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[11px] text-bone">
                    {entry.family}
                    <span className="text-muted"> · </span>
                    {entry.sequence}
                  </span>
                  <span className="block font-mono text-[9px] text-muted">
                    {entry.facings.length} facing{entry.facings.length === 1 ? '' : 's'} on card
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
        <p className="shrink-0 border-t border-line px-3 py-2 font-mono text-[9px] leading-relaxed text-muted">
          {matches.length} of {groups.length} sequences
          <span className="mt-0.5 block text-muted/70">
            Sequences are named by the card. The pack carries no action names, so none are
            invented here.
          </span>
        </p>
      </aside>

      <section className="flex min-h-0 flex-col p-3">
        {!group ? (
          <Empty title="No creature animation selected" body="Pick a sequence on the left to see its frames." />
        ) : status === 'loading' ? (
          <Empty title={`Reading ${group.family} · ${group.sequence}`} body="Fetching its facings and their filled frames from the card." busy />
        ) : status === 'error' ? (
          noFrames ? (
            <div className="flex min-h-[320px] flex-1 items-center justify-center border border-line bg-ink p-6">
              <div className="max-w-[420px] text-center">
                <p className="text-[10px] uppercase tracking-[0.16em] text-muted">No frames on the card</p>
                <h3 className="mt-2 font-display text-[20px] leading-tight text-bone">
                  {group.family} · {group.sequence}
                </h3>
                <p className="mt-3 text-[11px] leading-relaxed text-muted">
                  {group.facings.length} facing{group.facings.length === 1 ? '' : 's'} on the card, but none carry pixels.
                </p>
                <p className="mt-2 font-mono text-[10px] text-muted">
                  {group.key}
                </p>
              </div>
            </div>
          ) : (
            <Empty title="The frames did not load" body={problem ?? 'The card did not answer.'} />
          )
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-muted">Creature</span>
              <span className="font-display text-[16px] leading-none text-bone">
                {group.family} · {group.sequence}
              </span>
              <span className="font-mono text-[10px] text-muted">
                {available.length} facings · {frames.length} frames in this facing
              </span>
            </div>

            <Stage frame={frame} zoom={zoom} className="min-h-0 flex-1">
              <div className="pointer-events-none absolute inset-x-2 bottom-1 flex items-end justify-between font-mono text-[10px] text-muted">
                <span>
                  FRAME {frame ? String(index + 1).padStart(2, '0') : '—'} / {frames.length} ·{' '}
                  {frame ? `${frame.width}×${frame.height}` : '—'}
                </span>
                <span className="truncate text-right">
                  {group.family}
                  {group.sequence}
                  {String(direction).padStart(2, '0')}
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
                onRotate={(delta) => {
                  setDirection((current) => stepFacing(group.facings, current, delta));
                  setIndex(0);
                }}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Facings available={available} value={direction} onChange={(next) => { setDirection(next); setIndex(0); }} />
              <ZoomControls zoom={zoom} onZoom={setZoom} />
            </div>

            <p className="mt-2 border-t border-line pt-2 font-mono text-[9px] leading-relaxed text-muted">
              Rotation uses the card’s real facing frames — one stem per facing — so a turn is
              new art, not a flipped or spun image. The pack names no actions, so sequence{' '}
              {group.sequence} is not labelled walk, attack or cast.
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
      <div className="max-w-[420px] text-center">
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
