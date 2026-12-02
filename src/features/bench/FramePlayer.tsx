import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { FrameFile, FrameSet } from '@/catalog/assets';
import { frameSpan } from '@/catalog/assets';
import { cn } from '@/lib/utils';

type PlaybackOptions = {
  count: number;
  fps: number;
  playing: boolean;
  loop: boolean;
  index: number;
  onIndex: (index: number) => void;
  onPlaying: (playing: boolean) => void;
};

/** One interval per playback run; the frame index is read from a ref, not the closure. */
export function usePlayback({
  count,
  fps,
  playing,
  loop,
  index,
  onIndex,
  onPlaying,
}: PlaybackOptions): void {
  const indexRef = useRef(index);
  indexRef.current = index;
  const onIndexRef = useRef(onIndex);
  onIndexRef.current = onIndex;
  const onPlayingRef = useRef(onPlaying);
  onPlayingRef.current = onPlaying;

  useEffect(() => {
    if (!playing || count < 2) return;
    const timer = window.setInterval(() => {
      const next = indexRef.current + 1;
      if (next >= count) {
        if (loop) onIndexRef.current(0);
        else onPlayingRef.current(false);
      } else {
        onIndexRef.current(next);
      }
    }, Math.max(16, Math.round(1000 / fps)));
    return () => window.clearInterval(timer);
  }, [playing, count, fps, loop]);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

type PlayerProps = {
  set: FrameSet;
  index: number;
  /** Draw the previous frame at 18% opacity. */
  onion?: boolean;
  className?: string;
  /** Floor on the integer scale so small frames stay readable in a compact plate. */
  minScale?: number;
};

/**
 * The specimen stage: the frame on a measured grid, at an integer scale, with the frame
 * number and scale printed underneath. No smoothing, no idle motion.
 */
export function FramePlayer({ set, index, onion = false, className, minScale = 1 }: PlayerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [ghost, setGhost] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Object URLs are revoked on unmount, not on every frame: revoking the previous frame
  // while its <img> is still mounted makes the browser report ERR_FILE_NOT_FOUND between
  // paints. One URL per frame touched is a few KB of handles for a whole session.
  const urls = useRef<Map<string, string>>(new Map());
  const urlFor = useCallback((frame: FrameFile | null | undefined): string | null => {
    if (!frame) return null;
    const cache = urls.current;
    const existing = cache.get(frame.path);
    if (existing) return existing;
    const url = URL.createObjectURL(frame.file);
    cache.set(frame.path, url);
    return url;
  }, []);

  useEffect(() => {
    const cache = urls.current;
    return () => {
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new set can have a different frame size; the previous set's measurement is stale.
  useEffect(() => {
    setNatural(null);
    setFailed(false);
  }, [set.stem]);

  const frame = set.frames[index];
  const previous = onion && index > 0 ? set.frames[index - 1] : null;

  useEffect(() => {
    setSrc(urlFor(frame));
    setGhost(urlFor(previous));
    setFailed(false);
  }, [frame, previous, urlFor]);

  const scale = useMemo(() => {
    if (!natural || box.width === 0 || box.height === 0) return minScale;
    const fit = Math.min((box.width * 0.82) / natural.width, (box.height * 0.78) / natural.height);
    // Integer scales stay crisp for pixel art; a frame larger than the stage must shrink
    // instead of being cropped, and 0.7× is a real scale, not a floor of 1×.
    const capped = Math.min(8, fit);
    return fit >= 1 ? Math.max(minScale, Math.floor(capped)) : capped;
  }, [natural, box.width, box.height, minScale]);

  const span = frameSpan(set);

  return (
    <div className={cn('relative flex min-h-0 flex-col', className)}>
      <div
        ref={stageRef}
        role="img"
        aria-label={`Frame ${frame ? frame.number + 1 : 0} of ${set.frames.length} — ${set.stem}`}
        className="relative flex min-h-[140px] flex-1 items-center justify-center overflow-hidden border border-line bg-ink"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.5]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(233,224,203,.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(233,224,203,.045) 1px, transparent 1px)',
            backgroundSize: '8px 8px',
          }}
        />
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-bone/[0.04]" />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-bone/[0.04]" />
        <CornerTicks />

        {ghost && scale > 0 && (
          <img
            src={ghost}
            alt=""
            aria-hidden
            className="pointer-events-none absolute opacity-[0.18]"
            style={{
              width: natural ? natural.width * scale : undefined,
              height: natural ? natural.height * scale : undefined,
              imageRendering: scale >= 1 ? 'pixelated' : 'auto',
            }}
          />
        )}

        {src && !failed ? (
          <img
            src={src}
            alt=""
            onLoad={(event) => {
              const image = event.currentTarget;
              setNatural({ width: image.naturalWidth, height: image.naturalHeight });
            }}
            onError={() => setFailed(true)}
            className="relative"
            style={{
              width: natural ? natural.width * scale : undefined,
              height: natural ? natural.height * scale : undefined,
              maxWidth: natural ? undefined : '82%',
              maxHeight: natural ? undefined : '78%',
              imageRendering: scale >= 1 ? 'pixelated' : 'auto',
            }}
          />
        ) : (
          <p className="relative px-6 text-center font-mono text-[11px] text-ember">
            {failed ? 'This frame did not decode as an image.' : 'No frame selected.'}
          </p>
        )}

        <div className="pointer-events-none absolute inset-x-2 bottom-1 flex items-end justify-between font-mono text-[10px] text-muted">
          <span>
            FRAME {frame ? String(index + 1).padStart(2, '0') : '—'} / {set.frames.length}
            {natural ? ` · ${scale >= 1 ? `${scale}×` : `${Math.round(scale * 100)}%`}` : ''}
          </span>
          <span className="max-w-[50%] truncate text-right">{set.stem}</span>
        </div>
      </div>

      <div className="mt-1 flex items-baseline justify-between gap-3 font-mono text-[9px] text-muted">
        <span>
          {span.first}–{span.last}
          {span.gaps > 0 ? ` · ${span.gaps} missing` : ''}
        </span>
        <span className="truncate">{formatBytes(set.bytes)}</span>
      </div>
    </div>
  );
}

type MiniProps = {
  set: FrameSet;
  fps?: number;
  className?: string;
};

/** The inspector's compact player: it plays on arrival, and can be paused. */
export function MiniPlayer({ set, fps = 12, className }: MiniProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  usePlayback({
    count: set.frames.length,
    fps,
    playing,
    loop: true,
    index,
    onIndex: setIndex,
    onPlaying: setPlaying,
  });

  useEffect(() => {
    setIndex(0);
  }, [set.stem]);

  return (
    <div className={cn('min-h-0', className)}>
      <FramePlayer set={set} index={index} className="h-[168px]" />
      <div className="mt-1.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPlaying((value) => !value)}
          aria-label={playing ? 'Pause animation' : 'Play animation'}
          className="rounded-sm border border-line-strong p-1 text-muted hover:border-brass hover:text-bone"
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
        </button>
        <FrameStrip set={set} index={index} onIndex={setIndex} compact />
        <span className="shrink-0 font-mono text-[9px] tabular-nums text-muted">
          {index + 1}/{set.frames.length}
        </span>
      </div>
    </div>
  );
}

type StripProps = {
  set: FrameSet;
  index: number;
  onIndex: (index: number) => void;
  className?: string;
  compact?: boolean;
};

/**
 * One tick per frame, current in brass, every tenth taller. Long sets are sampled to
 * 120 ticks: every tick still names a real frame, but a 945-frame set does not create
 * 945 buttons. The printed frame number is always exact.
 */
export function FrameStrip({ set, index, onIndex, className, compact = false }: StripProps) {
  const total = set.frames.length;
  const sampled = total > (compact ? 60 : 240);
  const positions = sampled
    ? Array.from({ length: compact ? 40 : 120 }, (_, i) =>
        Math.min(total - 1, Math.round((i / ((compact ? 40 : 120) - 1)) * (total - 1))),
      )
    : Array.from({ length: total }, (_, i) => i);

  return (
    <div
      className={cn('flex min-w-0 flex-1 items-end gap-px overflow-hidden', className)}
      role="slider"
      aria-label={`Frame ${index + 1} of ${total}`}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={index + 1}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          onIndex(Math.max(0, index - 1));
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          onIndex(Math.min(total - 1, index + 1));
        } else if (event.key === 'Home') {
          event.preventDefault();
          onIndex(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          onIndex(total - 1);
        }
      }}
    >
      {positions.map((position) => {
        const active = position === index;
        const major = position % 10 === 0;
        return (
          <button
            key={position}
            type="button"
            onClick={() => onIndex(position)}
            aria-label={`Frame ${position + 1}`}
            title={`Frame ${position + 1}`}
            tabIndex={-1}
            className={cn(
              'w-1 shrink-0 rounded-[1px] transition-colors',
              compact ? 'h-2' : major ? 'h-3.5' : 'h-2.5',
              active ? 'bg-brass' : major ? 'bg-line-strong' : 'bg-line hover:bg-muted',
            )}
          />
        );
      })}
    </div>
  );
}

/** Transport row shared by the bench; the inspector uses its own two-button row. */
export function Transport({
  index,
  total,
  playing,
  onIndex,
  onPlaying,
}: {
  index: number;
  total: number;
  playing: boolean;
  onIndex: (index: number) => void;
  onPlaying: (playing: boolean) => void;
}) {
  const step = useCallback(
    (delta: number) => onIndex(Math.min(total - 1, Math.max(0, index + delta))),
    [index, total, onIndex],
  );
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label="First frame"
        onClick={() => onIndex(0)}
        className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
      >
        <ChevronLeft size={12} className="-mr-1" />
        <ChevronLeft size={12} />
      </button>
      <button
        type="button"
        aria-label="Previous frame"
        onClick={() => step(-1)}
        className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
      >
        <ChevronLeft size={12} />
      </button>
      <button
        type="button"
        aria-label={playing ? 'Pause animation' : 'Play animation'}
        onClick={() => onPlaying(!playing)}
        className="rounded-sm border border-line-strong p-1.5 text-bone hover:border-brass"
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>
      <button
        type="button"
        aria-label="Next frame"
        onClick={() => step(1)}
        className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
      >
        <ChevronRight size={12} />
      </button>
      <button
        type="button"
        aria-label="Last frame"
        onClick={() => onIndex(total - 1)}
        className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
      >
        <ChevronRight size={12} className="-mr-1" />
        <ChevronRight size={12} />
      </button>
    </div>
  );
}

function CornerTicks() {
  const common = 'pointer-events-none absolute h-2 w-2 border-line-strong';
  return (
    <>
      <span className={cn(common, 'left-0 top-0 border-l border-t')} aria-hidden />
      <span className={cn(common, 'right-0 top-0 border-r border-t')} aria-hidden />
      <span className={cn(common, 'bottom-0 left-0 border-b border-l')} aria-hidden />
      <span className={cn(common, 'bottom-0 right-0 border-b border-r')} aria-hidden />
    </>
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
