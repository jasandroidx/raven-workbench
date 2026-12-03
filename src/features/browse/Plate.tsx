import { useEffect, useRef, useState } from 'react';
import type { RecordIcon } from '@/catalog/protocol';
import { cn } from '@/lib/utils';
import { toNumber, toText } from './format';

/** A picked icon is a File; a card-backed one is the server URL it lives at. */
export type IconSource = File | string;

type Props = {
  resource: Record<string, unknown>;
  /** The manifest row the worker resolved for this item, or null. */
  icon: RecordIcon | null;
  readIcon: (pngPath: string) => IconSource | null;
};

/**
 * The item plate, DESIGN.md §8.2. It has three honest states: `ICON` when the manifest's
 * frame is drawn, `DERIVED` when the plate is built from the record's own numbers, and
 * `MISSING` when neither exists. The frame the manifest resolved is named in the caption,
 * because the frame choice is an inference from the declared size, not a field.
 */
export function ItemPlate({ resource, icon, readIcon }: Props) {
  const { url, failed, onError } = useIconSource(icon?.pngPath ?? null, readIcon);
  const content = plateContent(resource);
  // A manifest row whose PNG failed to decode is not an `ICON` plate: the diamond is drawn.
  const shown = Boolean(url) && !failed;
  const state = shown ? 'ICON' : content.label === 'No combat data' ? 'MISSING' : 'DERIVED';
  // Same fit rule as SpritePlate: manifest icons are ~32px, so an integer multiple stays
  // crisp; an oversized icon is fitted on both axes rather than stretched on one.
  const fit = icon?.width && icon?.height ? Math.min(128 / icon.width, 128 / icon.height) : 1;
  const scale = fit >= 1 ? Math.min(4, Math.floor(fit)) : fit;

  return (
    <div className="relative mt-3 min-h-[158px] border border-line bg-ink px-3 py-2">
      <CornerTicks />
      <div className="flex items-baseline justify-between font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
        <span>Plate</span>
        <span className={cn(state === 'MISSING' ? 'text-ember' : 'text-brass')}>
          {shown && icon ? `ICON · f${icon.frameIndex}` : state}
        </span>
      </div>

      <div className="mt-1 flex min-h-[128px] items-center gap-3">
        {shown && url ? (
          <img
            src={url}
            alt=""
            onError={onError}
            className="shrink-0 object-contain"
            style={{
              width: icon?.width ? icon.width * scale : undefined,
              height: icon?.height ? icon.height * scale : undefined,
              imageRendering: scale >= 1 ? 'pixelated' : 'auto',
            }}
          />
        ) : (
          <DiamondMark />
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-[34px] leading-none text-bone">{content.value}</p>
          <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">{content.label}</p>
          {content.detail && (
            <>
              <div className="my-2 h-px w-full bg-line" />
              <p className="font-mono text-[10px] text-muted">{content.detail}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The plate's number, its caption and one detail line: dice, then enchantment, then weight. */
function plateContent(resource: Record<string, unknown>): {
  value: string;
  label: string;
  detail: string | null;
} {
  const dice = toText(resource.damage_dice);
  if (dice) {
    const damageType = toNumber(resource.damage_type);
    const speed = toNumber(resource.damage_speed);
    return {
      value: dice,
      label: 'damage dice',
      detail: `${damageType === null ? 'type —' : `type ${damageType}`} · ${
        speed === null ? 'spd —' : `spd ${speed}`
      }`,
    };
  }
  const enchant = toNumber(resource.enchant);
  if (enchant !== null && enchant > 0) {
    return { value: `+${enchant}`, label: 'enchantment', detail: null };
  }
  const weight = toNumber(resource.weight);
  if (weight !== null) return { value: String(weight), label: 'weight', detail: null };
  return { value: '—', label: 'No combat data', detail: null };
}

function useIconSource(
  pngPath: string | null,
  readIcon: (path: string) => IconSource | null,
): { url: string | null; failed: boolean; onError: () => void } {
  return useFileUrl(pngPath ? readIcon(pngPath) : null);
}

/**
 * One File → one blob URL. URLs live until the plate unmounts: revoking the previous
 * record's URL while its <img> is still mounted makes the browser log a failed load
 * between paints, and a plated record is only a few KB.
 */
function useFileUrl(source: IconSource | null): { url: string | null; failed: boolean; onError: () => void } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const urls = useRef<Map<File, string>>(new Map());

  useEffect(() => {
    const cache = urls.current;
    return () => {
      for (const value of cache.values()) URL.revokeObjectURL(value);
      cache.clear();
    };
  }, []);

  useEffect(() => {
    if (!source) {
      setUrl(null);
      setFailed(false);
      return;
    }
    // A server URL is already a URL: do not wrap it in a blob that must be revoked.
    if (typeof source === 'string') {
      setUrl(source);
      setFailed(false);
      return;
    }
    const cache = urls.current;
    let next = cache.get(source);
    if (!next) {
      next = URL.createObjectURL(source);
      cache.set(source, next);
    }
    setUrl(next);
    setFailed(false);
  }, [source]);

  return { url, failed, onError: () => setFailed(true) };
}

/**
 * A plate for a record whose image is already known: a spell's manifest icon or a
 * creature's first sprite frame. The image is drawn at its own size up to 128px; no
 * frame number is claimed when the frame set is not what supplied it.
 */
export function SpritePlate({
  label,
  state,
  file,
}: {
  label: string;
  state: string;
  file: IconSource | null;
}) {
  const { url, failed, onError } = useFileUrl(file);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const shown = Boolean(url) && !failed;
  useEffect(() => setNatural(null), [file]);
  // Icons are 32px art; draw them at an integer multiple so they read on a 128px plate.
  // A tall or wide frame is fitted on both axes; `max` would stretch it to 128 on one side.
  const fit = natural ? Math.min(128 / natural.width, 128 / natural.height) : 1;
  const scale = fit >= 1 ? Math.min(4, Math.floor(fit)) : fit;

  return (
    <div className="relative mt-3 min-h-[158px] border border-line bg-ink px-3 py-2">
      <CornerTicks />
      <div className="flex items-baseline justify-between font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
        <span>{label}</span>
        <span className={cn(shown ? 'text-brass' : 'text-ember')}>
          {shown ? state : file ? 'UNDECODED' : state}
        </span>
      </div>
      <div className="mt-1 flex min-h-[128px] items-center justify-center">
        {shown && url ? (
          <img
            src={url}
            alt=""
            onError={onError}
            onLoad={(event) => {
              const image = event.currentTarget;
              setNatural({ width: image.naturalWidth, height: image.naturalHeight });
            }}
            className="max-h-[128px] max-w-[128px] object-contain"
            style={{
              width: natural ? natural.width * scale : undefined,
              height: natural ? natural.height * scale : undefined,
              imageRendering: 'pixelated',
            }}
          />
        ) : (
          <DiamondMark />
        )}
      </div>
    </div>
  );
}

function DiamondMark() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 40 40"
      aria-hidden
      className="shrink-0 text-line-strong"
    >
      <rect
        x="20"
        y="4"
        width="22.6"
        height="22.6"
        rx="1"
        transform="rotate(45 20 4)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
      <rect
        x="20"
        y="12"
        width="11.3"
        height="11.3"
        transform="rotate(45 20 12)"
        fill="currentColor"
        opacity="0.35"
      />
    </svg>
  );
}

function CornerTicks() {
  const common = 'pointer-events-none absolute h-[6px] w-[6px] border-line-strong';
  return (
    <>
      <span className={cn(common, 'left-0 top-0 border-l border-t')} aria-hidden />
      <span className={cn(common, 'right-0 top-0 border-r border-t')} aria-hidden />
      <span className={cn(common, 'bottom-0 left-0 border-b border-l')} aria-hidden />
      <span className={cn(common, 'bottom-0 right-0 border-b border-r')} aria-hidden />
    </>
  );
}
