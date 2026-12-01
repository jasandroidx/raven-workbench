import { useEffect, useState } from 'react';
import type { RecordIcon } from '@/catalog/protocol';
import { cn } from '@/lib/utils';
import { toNumber, toText } from './format';

type Props = {
  resource: Record<string, unknown>;
  /** The manifest row the worker resolved for this item, or null. */
  icon: RecordIcon | null;
  readIcon: (pngPath: string) => File | null;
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
              width: icon?.width ? icon.width * 4 : undefined,
              height: icon?.height ? icon.height * 4 : undefined,
              maxWidth: 128,
              maxHeight: 128,
              imageRendering: 'pixelated',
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
  readIcon: (path: string) => File | null,
): { url: string | null; failed: boolean; onError: () => void } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const file = pngPath ? readIcon(pngPath) : null;
    if (!file) {
      setUrl(null);
      setFailed(false);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    setFailed(false);
    return () => URL.revokeObjectURL(next);
  }, [pngPath, readIcon]);

  return { url, failed, onError: () => setFailed(true) };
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
