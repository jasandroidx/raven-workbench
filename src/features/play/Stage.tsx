/**
 * The Play stage: one frame on an ink field, at a real pixel scale.
 *
 * Zoom is a draw scale, not a CSS stretch: nearest-neighbour on the canvas keeps a 100×173
 * dragon frame as crisp at 8× as at 1×. Fit floors to an integer when the frame is smaller
 * than the stage, and shrinks honestly when it is larger.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PlayFrame } from './media';
import { cn } from '@/lib/utils';

type Props = {
  frame: PlayFrame | null;
  zoom: number | 'fit';
  className?: string;
  /** Printed under the stage; kept as a render prop so the caller owns the wording. */
  children?: ReactNode;
};

export function Stage({ frame, zoom, className, children }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = wrap.current;
    if (!element) return;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element || box.width === 0 || box.height === 0) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.max(1, Math.round(box.width * ratio));
    element.height = Math.max(1, Math.round(box.height * ratio));
    element.style.width = `${box.width}px`;
    element.style.height = `${box.height}px`;
    const context = element.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, box.width, box.height);
    if (!frame || frame.width === 0 || frame.height === 0) return;

    const fit = Math.min((box.width - 40) / frame.width, (box.height - 40) / frame.height);
    const scale =
      zoom === 'fit' ? (fit >= 1 ? Math.max(1, Math.floor(fit)) : Math.max(0.05, fit)) : zoom;
    const drawWidth = frame.width * scale;
    const drawHeight = frame.height * scale;
    context.imageSmoothingEnabled = false;
    context.drawImage(
      frame.image,
      Math.round((box.width - drawWidth) / 2),
      Math.round((box.height - drawHeight) / 2),
      Math.round(drawWidth),
      Math.round(drawHeight),
    );
  }, [frame, zoom, box]);

  return (
    <div
      ref={wrap}
      className={cn(
        'relative min-h-[240px] overflow-hidden border border-line bg-ink',
        'bg-[radial-gradient(circle_at_50%_45%,rgba(198,162,76,0.06),transparent_62%)]',
        className,
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.45]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(233,224,203,.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(233,224,203,.045) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
        }}
      />
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-bone/[0.04]" />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-bone/[0.04]" />
      <canvas ref={canvas} className="relative block" />
      {children}
    </div>
  );
}

export const ZOOMS: (number | 'fit')[] = ['fit', 1, 2, 4, 8];

export function ZoomControls({
  zoom,
  onZoom,
}: {
  zoom: number | 'fit';
  onZoom: (zoom: number | 'fit') => void;
}) {
  return (
    <label className="flex items-center gap-1 text-[10px] text-muted">
      Zoom
      <span className="flex overflow-hidden rounded-sm border border-line">
        {ZOOMS.map((level) => (
          <button
            key={String(level)}
            type="button"
            onClick={() => onZoom(level)}
            aria-pressed={zoom === level}
            className={cn(
              'px-1.5 py-0.5 font-mono text-[10px]',
              zoom === level ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
            )}
          >
            {level === 'fit' ? 'Fit' : `${level}×`}
          </button>
        ))}
      </span>
    </label>
  );
}

export function Facings({
  available,
  value,
  onChange,
}: {
  available: number[];
  value: number;
  onChange: (direction: number) => void;
}) {
  return (
    <div className="flex items-center gap-1 text-[10px] text-muted">
      Facing
      <div className="flex overflow-hidden rounded-sm border border-line" role="group" aria-label="Facing">
        {Array.from({ length: 9 }, (_, direction) => {
          const present = available.includes(direction);
          return (
            <button
              key={direction}
              type="button"
              onClick={() => onChange(direction)}
              disabled={!present}
              aria-pressed={value === direction}
              aria-label={`Facing ${direction + 1}${present ? '' : ', not on the card'}`}
              title={present ? `Facing ${direction + 1}` : `Facing ${direction + 1} is not on the card`}
              className={cn(
                'px-1.5 py-0.5 font-mono text-[10px] disabled:opacity-30',
                value === direction ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
              )}
            >
              {direction + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
