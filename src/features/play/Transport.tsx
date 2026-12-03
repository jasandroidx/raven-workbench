/** Playback controls shared by every Play tab: play/pause, step, scrub, speed, loop, rotate. */
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';

export const RATES = [6, 12, 15, 24, 30];

type Props = {
  index: number;
  total: number;
  playing: boolean;
  fps: number;
  loop: boolean;
  onIndex: (index: number) => void;
  onPlaying: (playing: boolean) => void;
  onFps: (fps: number) => void;
  onLoop: (loop: boolean) => void;
  /** Real facing steps, when the source has more than one facing. */
  onRotate?: (delta: number) => void;
};

export function Transport({
  index,
  total,
  playing,
  fps,
  loop,
  onIndex,
  onPlaying,
  onFps,
  onLoop,
  onRotate,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onIndex(Math.max(0, index - 1))}
          disabled={total === 0}
          aria-label="Previous frame"
          className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone disabled:opacity-40"
        >
          <ChevronLeft size={12} />
        </button>
        <button
          type="button"
          onClick={() => onPlaying(!playing)}
          disabled={total < 2}
          aria-label={playing ? 'Pause animation' : 'Play animation'}
          className="rounded-sm border border-line-strong p-1.5 text-bone hover:border-brass disabled:opacity-40"
        >
          {playing ? <Pause size={12} /> : <Play size={12} />}
        </button>
        <button
          type="button"
          onClick={() => onIndex(Math.min(Math.max(0, total - 1), index + 1))}
          disabled={total === 0}
          aria-label="Next frame"
          className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone disabled:opacity-40"
        >
          <ChevronRight size={12} />
        </button>
        <button
          type="button"
          onClick={() => {
            onIndex(0);
            onPlaying(true);
          }}
          disabled={total < 2}
          aria-label="Restart"
          title="Restart"
          className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone disabled:opacity-40"
        >
          <RotateCcw size={12} />
        </button>
      </div>

      <input
        type="range"
        min={0}
        max={Math.max(0, total - 1)}
        value={Math.min(index, Math.max(0, total - 1))}
        onChange={(event) => onIndex(Number(event.target.value))}
        aria-label="Frame"
        disabled={total < 2}
        className="h-1 min-w-[90px] flex-1 accent-brass disabled:opacity-40"
      />

      <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
        {total === 0 ? '—' : `${index + 1} / ${total}`}
      </span>

      <label className="flex items-center gap-1 text-[10px] text-muted">
        Speed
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

      <button
        type="button"
        onClick={() => onLoop(!loop)}
        aria-pressed={loop}
        className={cn(
          'rounded-sm border px-1.5 py-0.5 text-[10px]',
          loop ? 'border-brass text-bone' : 'border-line text-muted hover:text-bone',
        )}
      >
        Loop
      </button>

      {onRotate && (
        <span className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRotate(-1)}
            aria-label="Rotate to the previous facing"
            title="Previous facing"
            className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
          >
            <RotateCcw size={12} />
          </button>
          <button
            type="button"
            onClick={() => onRotate(1)}
            aria-label="Rotate to the next facing"
            title="Next facing"
            className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
          >
            <RotateCw size={12} />
          </button>
        </span>
      )}
    </div>
  );
}
