import { Diamond, Hexagon, Images, Play, Sparkles, Swords, Volume2, Wand2 } from 'lucide-react';
import type { ImportSummary, Kind } from '@/catalog/protocol';
import { KIND_PLURAL, shortCount } from './format';
import { cn } from '@/lib/utils';

type Props = {
  kind: Kind;
  onKind: (kind: Kind) => void;
  summary: ImportSummary | null;
  /** Frame sets indexed from the folders picked so far; null before any pick. */
  frameCount: number | null;
  onChooseAssets: () => void;
  /** Items whose type code is a wielded weapon; null until the count query answers. */
  weaponCount: number | null;
  onWeapons: () => void;
  /** Card clips plus the generated sample voices, so this is never a dead zero. */
  voiceCount: number;
  onVoices: () => void;
  /** Generated sample sprites added to the animation total. */
  sampleAnimations: number;
  onSamples: () => void;
  onCardFrames: () => void;
};

const ICONS: Record<Kind, typeof Hexagon> = {
  creature: Hexagon,
  item: Diamond,
  spell: Sparkles,
  animation: Play,
};

export function LibraryRail({
  kind,
  onKind,
  summary,
  frameCount,
  onChooseAssets,
  weaponCount,
  onWeapons,
  voiceCount,
  onVoices,
  sampleAnimations,
  onSamples,
  onCardFrames,
}: Props) {
  const counts = summary?.counts ?? null;

  const row = (item: Kind, secondary = false) => {
    const Icon = ICONS[item];
    const active = item === kind;
    const base = counts ? counts[item] : null;
    const count = item === 'animation' && base !== null ? base + sampleAnimations : base;
    return (
      <button
        key={item}
        type="button"
        onClick={() => onKind(item)}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'flex h-10 w-full items-center gap-2.5 rounded-sm px-2 text-left text-[13px] transition-colors',
          active ? 'bg-raised text-bone' : 'text-muted hover:bg-raised/60 hover:text-bone',
          secondary && 'mt-1',
        )}
      >
        <Icon size={15} strokeWidth={1.5} className={active ? 'text-brass' : 'text-muted'} aria-hidden />
        <span className="flex-1 truncate">{KIND_PLURAL[item]}</span>
        {item === 'animation' && (
          <span className="rounded-sm border border-line px-1 font-mono text-[9px] uppercase text-muted">
            bam
          </span>
        )}
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {count === null ? '0' : shortCount(count)}
        </span>
        {active && <span className="h-1 w-1 bg-brass" aria-hidden />}
      </button>
    );
  };

  const extra = (options: {
    label: string;
    icon: typeof Hexagon;
    count: number | null;
    onClick: () => void;
    testId: string;
    hint: string;
  }) => {
    const Icon = options.icon;
    return (
      <button
        type="button"
        onClick={options.onClick}
        data-testid={options.testId}
        title={options.hint}
        className="flex h-10 w-full items-center gap-2.5 rounded-sm px-2 text-left text-[13px] text-muted transition-colors hover:bg-raised/60 hover:text-bone"
      >
        <Icon size={15} strokeWidth={1.5} className="text-muted" aria-hidden />
        <span className="flex-1 truncate">{options.label}</span>
        <span className="font-mono text-[11px] tabular-nums text-muted">
          {options.count === null ? '—' : shortCount(options.count)}
        </span>
      </button>
    );
  };

  return (
    <div className="p-3">
      <p className="px-2 pb-1.5 text-[11px] uppercase tracking-[0.12em] text-muted">Library</p>
      <div className="space-y-0.5">
        {row('creature')}
        {row('item')}
        {extra({
          label: 'Weapons',
          icon: Swords,
          count: weaponCount,
          onClick: onWeapons,
          testId: 'library-weapons',
          hint: 'Items whose ITEMTYPE.IDS code is a wielded weapon',
        })}
        {row('spell')}
      </div>
      <div className="my-2 border-t border-line" />
      {row('animation', true)}
      {extra({
        label: 'Voices',
        icon: Volume2,
        count: voiceCount,
        onClick: onVoices,
        testId: 'library-voices',
        hint: 'Card WAVC/ACM clips plus the generated sample voices',
      })}
      <p className="mt-2 px-2 text-[10px] leading-snug text-muted/80">
        This lane lists extracted manifest rows, not frames. The card's playable creature frame
        sets open in the Forge's Card panel; the generated samples are always openable, so no
        lane is a dead end without a game install.
      </p>

      <button
        type="button"
        onClick={onSamples}
        data-testid="open-samples"
        className="mt-3 flex w-full items-center gap-2 rounded-sm border border-brass/60 bg-raised px-2 py-1.5 text-left text-[11px] text-bone hover:border-brass"
        title="Load the generated sample library in the Forge: BAM v1, BAM v2/PVRZ, an icon, a voice and a spell"
      >
        <Wand2 size={13} aria-hidden className="shrink-0 text-brass" />
        <span className="flex-1">Open samples</span>
        <span className="font-mono text-[9px] text-muted">forge</span>
      </button>

      <button
        type="button"
        onClick={onCardFrames}
        data-testid="open-card-frames"
        className="mt-1 flex w-full items-center gap-2 rounded-sm border border-line-strong px-2 py-1.5 text-left text-[11px] text-bone hover:border-brass"
        title="Open the card's creature-animation frame sets in the Forge"
      >
        <Play size={13} aria-hidden className="shrink-0 text-brass" />
        <span className="flex-1">Card frames</span>
        <span className="font-mono text-[9px] text-muted">forge</span>
      </button>

      <div className="mt-3 border-t border-line px-2 pt-3">
        <button
          type="button"
          onClick={onChooseAssets}
          className="flex w-full items-center gap-2 rounded-sm border border-line-strong px-2 py-1.5 text-left text-[11px] text-bone hover:border-brass"
          title="Choose the folder that holds icons/creatures, icons/spells and the spell map"
        >
          <Images size={13} aria-hidden className="shrink-0 text-muted" />
          <span className="flex-1">Frame folder</span>
          <span className="font-mono tabular-nums text-muted">
            {frameCount === null ? '—' : frameCount.toLocaleString('en-US')}
          </span>
        </button>
        <p className="mt-1.5 text-[10px] leading-snug text-muted/80">
          The folder that holds <span className="font-mono">icons/</span> and{' '}
          <span className="font-mono">parsed/spell_animations.csv</span>.
        </p>
      </div>
    </div>
  );
}
