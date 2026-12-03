/**
 * The Forge stage: one pixel frame drawn at an integer scale on a measured checker field.
 *
 * The editor needs to know exactly where the image sits to turn a pointer position into a
 * pixel, so the geometry is reported to the caller instead of being guessed there. Redraws
 * are driven by the `revision` counter, which lets the editor paint into a buffer and ask
 * for a repaint without cloning it on every pointer move.
 */
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { DocFrame } from './types';

export type StageGeometry = { left: number; top: number; scale: number; width: number; height: number };

type Props = {
  frame: DocFrame | null;
  ghost?: DocFrame | null;
  zoom: number | 'fit';
  className?: string;
  /** Called after every draw with where the image landed, or null with no frame. */
  onGeometry?: (geometry: StageGeometry | null) => void;
  checker?: boolean;
  /** Increase to repaint after an in-place buffer edit. */
  revision?: number;
};

const CHECKER_SIZE = 8;

// The tile is reused across mounts; the pattern is not, because a CanvasPattern belongs
// to the context that created it and a remounted canvas has a new context.
let checkerTile: HTMLCanvasElement | null = null;
function checker(context: CanvasRenderingContext2D): CanvasPattern | null {
  if (!checkerTile) {
    const tile = document.createElement('canvas');
    tile.width = CHECKER_SIZE * 2;
    tile.height = CHECKER_SIZE * 2;
    const paint = tile.getContext('2d');
    if (!paint) return null;
    paint.fillStyle = '#191510';
    paint.fillRect(0, 0, CHECKER_SIZE * 2, CHECKER_SIZE * 2);
    paint.fillStyle = '#221c14';
    paint.fillRect(0, 0, CHECKER_SIZE, CHECKER_SIZE);
    paint.fillRect(CHECKER_SIZE, CHECKER_SIZE, CHECKER_SIZE, CHECKER_SIZE);
    checkerTile = tile;
  }
  return context.createPattern(checkerTile, 'repeat');
}

export function AnimCanvas({ frame, ghost, zoom, className, onGeometry, checker: drawChecker = true, revision = 0 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<HTMLCanvasElement | null>(null);
  const geometryRef = useRef<StageGeometry | null>(null);
  const onGeometryRef = useRef(onGeometry);
  onGeometryRef.current = onGeometry;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const paint = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = host.getBoundingClientRect();
      const width = Math.max(0, Math.floor(rect.width));
      const height = Math.max(0, Math.floor(rect.height));
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const context = canvas.getContext('2d');
      if (!context) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      if (!frame) {
        geometryRef.current = null;
        onGeometryRef.current?.(null);
        return;
      }

      const fit = Math.min((width - 32) / frame.width, (height - 32) / frame.height);
      const scale =
        zoom === 'fit'
          ? fit >= 1
            ? Math.min(8, Math.floor(fit))
            : Math.max(0.1, fit)
          : zoom;
      const drawWidth = frame.width * scale;
      const drawHeight = frame.height * scale;
      const left = Math.round((width - drawWidth) / 2);
      const top = Math.round((height - drawHeight) / 2);

      if (drawChecker) {
        const pattern = checker(context);
        if (pattern) {
          context.save();
          context.fillStyle = pattern;
          context.fillRect(left, top, drawWidth, drawHeight);
          context.restore();
        }
      }

      const paintFrame = (target: DocFrame, alpha: number) => {
        const source = sourceRef.current ?? document.createElement('canvas');
        sourceRef.current = source;
        if (source.width !== target.width || source.height !== target.height) {
          source.width = target.width;
          source.height = target.height;
        }
        const sourceContext = source.getContext('2d');
        if (!sourceContext) return;
        sourceContext.clearRect(0, 0, target.width, target.height);
        // Build by dimensions and copy the buffer in: an ImageData over a shared
        // ArrayBufferLike does not satisfy the DOM's ArrayBuffer signature.
        const image = new ImageData(target.width, target.height);
        image.data.set(target.rgba);
        sourceContext.putImageData(image, 0, 0);
        context.save();
        context.globalAlpha = alpha;
        context.imageSmoothingEnabled = false;
        context.drawImage(source, left, top, drawWidth, drawHeight);
        context.restore();
      };

      if (ghost) paintFrame(ghost, 0.22);
      paintFrame(frame, 1);

      context.strokeStyle = 'rgba(106, 90, 66, 0.65)';
      context.lineWidth = 1;
      context.strokeRect(left - 0.5, top - 0.5, drawWidth + 1, drawHeight + 1);

      geometryRef.current = { left, top, scale, width: frame.width, height: frame.height };
      onGeometryRef.current?.(geometryRef.current);
    };

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(host);
    return () => observer.disconnect();
  }, [frame, ghost, zoom, drawChecker, revision]);

  return (
    <div ref={hostRef} className={cn('relative min-h-0 min-w-0 overflow-hidden', className)}>
      <canvas ref={canvasRef} className="block h-full w-full" aria-label={frame ? 'Animation stage' : 'Empty stage'} />
    </div>
  );
}
