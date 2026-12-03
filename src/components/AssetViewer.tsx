/**
 * Unified asset viewer for different Infinity Engine asset types.
 *
 * Displays preview and metadata for BAM animations, SPL spells, and CRE creatures
 * in a consistent card layout. Used by ForgeScreen tabs to show asset details.
 */

import { type ReactNode } from 'react';
import { PanelLeftClose, TabletSmartphone, BookOpen, Sparkles, Swords, Shield, Heart, ShieldAlert, Brain, Scale, Crown, Monitor, Clock, Wind, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Asset types that can be viewed */
export type AssetType = 'animation' | 'spell' | 'creature' | 'item' | 'sound';

/** Common asset metadata */
export interface AssetMetadata {
  name: string;
  type: AssetType;
  size?: number; // bytes
  format?: string;
}

/** Animation preview props */
export interface AnimationPreviewProps {
  frames: ReactNode;
  frameCount?: number;
  cycleCount?: number;
  currentFrame?: number;
}

/** Spell info props */
export interface SpellInfoProps {
  name: string;
  level?: number;
  school?: string;
  opcodeCount?: number;
  castingTime?: string;
  range?: string;
  target?: string;
}

/** Creature stats props */
export interface CreatureStatsProps {
  name: string;
  shortName?: string;
  level?: number;
  hp?: string;
  thac0?: number;
  armorClass?: number;
  hitDice?: string;
  attacks?: number;
  damage?: string;
  animationId?: number;
  animationType?: string;
  stats?: {
    strength: number;
    dexterity: number;
    constitution: number;
    intelligence: number;
    wisdom: number;
    charisma: number;
  };
  saves?: {
    death: number;
    wand: number;
    polymorph: number;
    petrification: number;
    breath: number;
    spell: number;
  };
  colors?: {
    metal: number;
    minor: number;
    major: number;
    skin: number;
    leather: number;
    armor: number;
  };
}

/** Sound info props */
export interface SoundInfoProps {
  name: string;
  format?: string;
  duration?: number; // seconds
  sampleRate?: number;
  channels?: number;
}

/** Asset viewer props */
export interface AssetViewerProps {
  /** The asset type to display */
  assetType: AssetType;
  /** Asset metadata (name, size, etc.) */
  metadata?: AssetMetadata;
  /** Children or specific preview content */
  children?: ReactNode;
  /** For animations: frame preview content */
  animationPreview?: AnimationPreviewProps;
  /** For spells: spell information */
  spellInfo?: SpellInfoProps;
  /** For creatures: creature statistics */
  creatureStats?: CreatureStatsProps;
  /** For sounds: sound information */
  soundInfo?: SoundInfoProps;
  /** Custom className */
  className?: string;
  /** Show/hide the metadata panel */
  showMetadata?: boolean;
}

const ASSET_ICONS = {
  animation: TabletSmartphone,
  spell: Sparkles,
  creature: Swords,
  item: Shield,
  sound: Wind,
} as const;

const ASSET_COLORS = {
  animation: 'text-brass',
  spell: 'text-amber',
  creature: 'text-emerald',
  item: 'text-blue',
  sound: 'text-purple',
} as const;

function formatBytes(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatRow({ label, value, icon: Icon, color }: {
  label: string;
  value: string | number;
  icon: typeof Heart;
  color: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={12} className={cn('shrink-0', color)} aria-hidden />
      <span className="font-mono text-[10px] uppercase tracking-wide text-muted w-16 shrink-0">
        {label}
      </span>
      <span className="font-mono text-[11px] text-bone">
        {value}
      </span>
    </div>
  );
}

export function AssetViewer({
  assetType,
  metadata,
  children,
  animationPreview,
  spellInfo,
  creatureStats,
  soundInfo,
  className,
  showMetadata = true,
}: AssetViewerProps) {
  const Icon = ASSET_ICONS[assetType];
  const colorClass = ASSET_COLORS[assetType];

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {/* Header */}
      <div className="flex items-center gap-2 border-b border-line pb-2">
        <Icon size={14} className={cn('shrink-0', colorClass)} aria-hidden />
        <h3 className="font-display text-[12px] uppercase tracking-wide text-bone">
          {metadata?.name ?? 'Untitled'}
        </h3>
        {metadata?.format && (
          <span className="ml-auto font-mono text-[9px] uppercase text-muted">
            {metadata.format}
          </span>
        )}
        {metadata?.size != null && (
          <span className="font-mono text-[9px] text-muted">
            {formatBytes(metadata.size)}
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {/* Type-specific content */}
        {assetType === 'animation' && animationPreview?.frames && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line/60 pb-1.5">
              <PanelLeftClose size={11} className="text-muted" aria-hidden />
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">Preview</span>
              {animationPreview.frameCount != null && (
                <span className="font-mono text-[9px] text-muted">
                  {animationPreview.frameCount} frames
                  {animationPreview.cycleCount != null ? ` · ${animationPreview.cycleCount} cycles` : ''}
                </span>
              )}
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center bg-ink/40 rounded-sm">
              {animationPreview.frames}
            </div>
          </div>
        )}

        {assetType === 'spell' && spellInfo && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line/60 pb-1.5">
              <BookOpen size={11} className="text-muted" aria-hidden />
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">Spell Info</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 py-2">
              {spellInfo.level != null && (
                <StatRow label="Level" value={spellInfo.level} icon={Monitor} color="text-muted" />
              )}
              {spellInfo.school && (
                <StatRow label="School" value={spellInfo.school} icon={Sparkles} color="text-amber" />
              )}
              {spellInfo.castingTime && (
                <StatRow label="Casting" value={spellInfo.castingTime ?? ''} icon={Clock} color="text-muted" />
              )}
              {spellInfo.range && (
                <StatRow label="Range" value={spellInfo.range} icon={Monitor} color="text-muted" />
              )}
              {spellInfo.target && (
                <StatRow label="Target" value={spellInfo.target} icon={Shield} color="text-muted" />
              )}
              {spellInfo.opcodeCount != null && (
                <StatRow label="Opcodes" value={spellInfo.opcodeCount} icon={Brain} color="text-muted" />
              )}
            </div>
          </div>
        )}

        {assetType === 'creature' && creatureStats && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line/60 pb-1.5">
              <Swords size={11} className="text-muted" aria-hidden />
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">Creature Stats</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 py-2">
              {creatureStats.level != null && (
                <StatRow label="Level" value={creatureStats.level} icon={Crown} color="text-brass" />
              )}
              {creatureStats.hp && (
                <StatRow label="HP" value={creatureStats.hp} icon={Heart} color="text-red" />
              )}
              {creatureStats.thac0 != null && (
                <StatRow label="THAC0" value={creatureStats.thac0} icon={ShieldAlert} color="text-muted" />
              )}
              {creatureStats.armorClass != null && (
                <StatRow label="AC" value={creatureStats.armorClass} icon={Shield} color="text-muted" />
              )}
              {creatureStats.hitDice && (
                <StatRow label="Hit Dice" value={creatureStats.hitDice} icon={Scale} color="text-muted" />
              )}
              {creatureStats.attacks != null && (
                <StatRow label="Attacks" value={creatureStats.attacks} icon={Swords} color="text-muted" />
              )}
              {creatureStats.damage && (
                <StatRow label="Damage" value={creatureStats.damage} icon={Swords} color="text-muted" />
              )}
              {creatureStats.animationType && (
                <StatRow label="Animation" value={creatureStats.animationType} icon={TabletSmartphone} color="text-brass" />
              )}
            </div>

            {/* Ability scores and saves */}
            {(creatureStats.stats || creatureStats.saves) && (
              <div className="border-t border-line/60 pt-2">
                {creatureStats.stats && (
                  <div className="mb-2">
                    <p className="mb-1 font-mono text-[9px] uppercase tracking-wide text-muted">Ability Scores</p>
                    <div className="grid grid-cols-3 gap-x-4 gap-y-1">
                      <StatRow label="STR" value={creatureStats.stats.strength} icon={Heart} color="text-red" />
                      <StatRow label="DEX" value={creatureStats.stats.dexterity} icon={Monitor} color="text-muted" />
                      <StatRow label="CON" value={creatureStats.stats.constitution} icon={Heart} color="text-red" />
                      <StatRow label="INT" value={creatureStats.stats.intelligence} icon={Brain} color="text-blue" />
                      <StatRow label="WIS" value={creatureStats.stats.wisdom} icon={Lightbulb} color="text-yellow" />
                      <StatRow label="CHA" value={creatureStats.stats.charisma} icon={Crown} color="text-brass" />
                    </div>
                  </div>
                )}
                {creatureStats.saves && (
                  <div>
                    <p className="mb-1 font-mono text-[9px] uppercase tracking-wide text-muted">Saving Throws</p>
                    <div className="grid grid-cols-3 gap-x-4 gap-y-1">
                      <StatRow label="Death" value={creatureStats.saves.death} icon={ShieldAlert} color="text-red" />
                      <StatRow label="Wand" value={creatureStats.saves.wand} icon={Wind} color="text-purple" />
                      <StatRow label="Poly" value={creatureStats.saves.polymorph} icon={Monitor} color="text-muted" />
                      <StatRow label="Petri" value={creatureStats.saves.petrification} icon={Shield} color="text-muted" />
                      <StatRow label="Breath" value={creatureStats.saves.breath} icon={Wind} color="text-muted" />
                      <StatRow label="Spell" value={creatureStats.saves.spell} icon={Sparkles} color="text-amber" />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Colors */}
            {creatureStats.colors && (
              <div className="border-t border-line/60 pt-2">
                <p className="mb-1 font-mono text-[9px] uppercase tracking-wide text-muted">Colors</p>
                <div className="flex gap-2">
                  {Object.entries(creatureStats.colors).map(([key, value]) => (
                    <div
                      key={key}
                      className="flex items-center gap-1.5 rounded-sm border border-line/40 bg-ink/40 px-2 py-1"
                      title={`${key}: ${value}`}
                    >
                      <div
                        className="h-3 w-3 rounded-sm"
                        style={{
                          backgroundColor: value > 0
                            ? `hsl(${value * 40}, 70%, 50%)`
                            : 'transparent',
                        }}
                      />
                      <span className="font-mono text-[9px] text-muted">
                        {value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {assetType === 'sound' && soundInfo && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line/60 pb-1.5">
              <Wind size={11} className="text-muted" aria-hidden />
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">Sound Info</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 py-2">
              {soundInfo.format && (
                <StatRow label="Format" value={soundInfo.format} icon={Monitor} color="text-muted" />
              )}
              {soundInfo.duration != null && (
                <StatRow label="Duration" value={`${soundInfo.duration.toFixed(2)}s`} icon={Clock} color="text-muted" />
              )}
              {soundInfo.sampleRate != null && (
                <StatRow label="Sample Rate" value={`${soundInfo.sampleRate} Hz`} icon={Monitor} color="text-muted" />
              )}
              {soundInfo.channels != null && (
                <StatRow label="Channels" value={soundInfo.channels} icon={Monitor} color="text-muted" />
              )}
            </div>
          </div>
        )}

        {/* Generic children content */}
        {children && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex items-center gap-2 border-b border-line/60 pb-1.5">
              <Monitor size={11} className="text-muted" aria-hidden />
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">Details</span>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center bg-ink/40 rounded-sm p-4">
              {children}
            </div>
          </div>
        )}
      </div>

      {/* Metadata footer */}
      {showMetadata && metadata && (
        <div className="flex items-center gap-3 border-t border-line/60 pt-2 font-mono text-[9px] text-muted">
          <span className="flex items-center gap-1">
            <Sparkles size={9} aria-hidden />
            {assetType}
          </span>
          {metadata.name && (
            <span className="truncate">{metadata.name}</span>
          )}
        </div>
      )}
    </div>
  );
}

