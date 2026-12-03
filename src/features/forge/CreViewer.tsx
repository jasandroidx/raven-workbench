/**
 * CRE creature file viewer.
 *
 * Displays creature statistics, colors, animation info, spells, and equipment
 * parsed from CRE files. Uses AssetViewer for consistent presentation.
 */

import { useState, useMemo } from 'react';
import { Upload, FileText, Copy, Check, ExternalLink, Shield, Swords, ShieldAlert, Crown, Monitor, Timer, Award } from 'lucide-react';
import { parseCre, getCreatureStats, getAnimationInfo, isValidCre } from '@/formats/cre';
import { AssetViewer, type CreatureStatsProps } from '@/components/AssetViewer';
import { cn } from '@/lib/utils';

/** Props for the CRE viewer */
interface CreViewerProps {
  /** CRE file binary data */
  data?: Uint8Array;
  /** Whether to show the viewer */
  open?: boolean;
  /** Callback when viewer is closed */
  onClose?: () => void;
  /** Custom className */
  className?: string;
}

export function CreViewer({
  data,
  open = true,
  onClose,
  className,
}: CreViewerProps) {
  const [copied, setCopied] = useState(false);

  const cre = useMemo(() => {
    if (!data) return null;
    if (!isValidCre(data)) return null;
    return parseCre(data);
  }, [data]);

  const stats = useMemo(() => {
    if (!cre) return null;
    return getCreatureStats(cre);
  }, [cre]);

  const animation = useMemo(() => {
    if (!cre) return null;
    return getAnimationInfo(cre);
  }, [cre]);

  const creatureStatsProps: CreatureStatsProps | null = useMemo(() => {
    if (!stats) return null;
    return {
      name: stats.name,
      shortName: stats.shortName,
      level: stats.level,
      hp: stats.hp,
      thac0: stats.thac0,
      armorClass: stats.armorClass,
      hitDice: stats.hitDice,
      attacks: stats.attacks,
      damage: stats.damage,
      animationId: stats.animationId,
      animationType: animation?.animationType ?? '',
      stats: stats.stats,
      saves: stats.saves,
      colors: stats.colors,
    };
  }, [stats, animation]);

  const handleCopyStats = () => {
    if (!stats) return;
    const text = [
      `Name: ${stats.name}`,
      `Level: ${stats.level}`,
      `HP: ${stats.hp}`,
      `THAC0: ${stats.thac0}`,
      `AC: ${stats.armorClass}`,
      `Hit Dice: ${stats.hitDice}`,
      `Attacks: ${stats.attacks}`,
      `Damage: ${stats.damage}`,
      '',
      'Ability Scores:',
      `STR: ${stats.stats.strength}  DEX: ${stats.stats.dexterity}  CON: ${stats.stats.constitution}`,
      `INT: ${stats.stats.intelligence}  WIS: ${stats.stats.wisdom}  CHA: ${stats.stats.charisma}`,
      '',
      'Saving Throws:',
      `Death: ${stats.saves.death}  Wand: ${stats.saves.wand}  Polymorph: ${stats.saves.polymorph}`,
      `Petrification: ${stats.saves.petrification}  Breath: ${stats.saves.breath}  Spell: ${stats.saves.spell}`,
    ].join('\n');

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!open) return null;

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col border-t border-line bg-cabinet/90 p-4 shadow-lg',
        className
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Swords size={14} className="text-emerald" aria-hidden />
          <h3 className="font-display text-[12px] uppercase tracking-wide text-bone">
            Creature Viewer
          </h3>
          {stats && (
            <span className="font-mono text-[9px] text-muted">
              {stats.name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {stats && (
            <button
              type="button"
              onClick={handleCopyStats}
              className={cn(
                'flex items-center gap-1 rounded-sm border px-2 py-1 text-[10px]',
                copied
                  ? 'border-emerald bg-emerald/10 text-emerald'
                  : 'border-line text-muted hover:border-brass hover:text-bone'
              )}
              title="Copy stats to clipboard"
            >
              {copied ? <Check size={10} /> : <Copy size={10} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm p-0.5 text-muted hover:text-bone"
              aria-label="Close viewer"
            >
              <Timer size={14} />
            </button>
          )}
        </div>
      </div>

      {/* No data state */}
      {!data && (
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-line/60 bg-ink/40">
              <Upload size={20} className="text-muted" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-muted">No CRE file loaded</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              Import a .cre file to view creature stats
            </p>
          </div>
        </div>
      )}

      {/* Invalid file state */}
      {data && !cre && (
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-ember/60 bg-ember/10">
              <FileText size={20} className="text-ember" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-ember">Invalid CRE file</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              This doesn't appear to be a valid CRE V1.0 file
            </p>
          </div>
        </div>
      )}

      {/* Creature stats */}
      {creatureStatsProps && (
        <div className="min-h-0 flex-1">
          <AssetViewer
            assetType="creature"
            metadata={{
              name: stats?.name ?? 'Unknown',
              type: 'creature',
              size: data?.length,
              format: 'CRE V1.0',
            }}
            creatureStats={creatureStatsProps}
          />

          {/* Animation info */}
          {animation && (
            <div className="mt-3 border-t border-line/60 pt-3">
              <div className="flex items-center gap-2 mb-2">
                <Monitor size={12} className="text-brass" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Animation Info
                </span>
                <a
                  href={`https://gibberlings3.github.io/iesdp/ie_formats/cre.html#AnimationID`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto flex items-center gap-1 text-[10px] text-brass hover:underline"
                >
                  <ExternalLink size={9} />
                  IESDP Reference
                </a>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="flex items-center gap-2 text-muted">
                  <Award size={10} aria-hidden />
                  Animation ID:
                </div>
                <div className="text-bone">
                  0x{animation.animationId.toString(16).toUpperCase().padStart(4, '0')}
                </div>
                <div className="flex items-center gap-2 text-muted">
                  <Crown size={10} aria-hidden />
                  Type:
                </div>
                <div className="text-bone">{animation.animationType}</div>
              </div>
            </div>
          )}

          {/* Known spells count */}
          {cre && cre.knownSpells.length > 0 && (
            <div className="mt-3 border-t border-line/60 pt-3">
              <div className="flex items-center gap-2">
                <Award size={12} className="text-purple" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Known Spells
                </span>
                <span className="font-mono text-[11px] text-bone">
                  {cre.knownSpells.length} spells
                </span>
              </div>
            </div>
          )}

          {/* Memorized spells */}
          {cre && cre.memorizedSpells.length > 0 && (
            <div className="mt-2 border-t border-line/60 pt-2">
              <div className="flex items-center gap-2 mb-1.5">
                <Award size={12} className="text-amber" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Memorized Spells
                </span>
              </div>
              <div className="space-y-1">
                {cre.memorizedSpells.map((spell, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-sm bg-ink/40 px-2 py-1 font-mono text-[10px]"
                  >
                    <span className="text-bone">{spell.spellResref}</span>
                    <span className="text-muted">
                      Level {spell.level}
                      {spell.sphere != null && spell.sphere > 0 && (
                        <> · Sphere {spell.sphere}</>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Items */}
          {cre && cre.items.length > 0 && (
            <div className="mt-2 border-t border-line/60 pt-2">
              <div className="flex items-center gap-2 mb-1.5">
                <Award size={12} className="text-yellow" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Inventory
                </span>
                <span className="font-mono text-[11px] text-muted">
                  {cre.items.length} items
                </span>
              </div>
              <div className="space-y-1">
                {cre.items.map((item, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 rounded-sm bg-ink/40 px-2 py-1 font-mono text-[10px]"
                  >
                    <span className="text-bone">{item.resref}</span>
                    <span className="text-muted">
                      {item.identified ? 'Identified' : 'Unidentified'}
                      {item.quantity > 1 && ` · ${item.quantity}`}
                    </span>
                    {item.name && (
                      <span className="text-muted/80 truncate ml-auto">
                        {item.name}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Equipment */}
          {cre && cre.itemSlots.length > 0 && (
            <div className="mt-2 border-t border-line/60 pt-2">
              <div className="flex items-center gap-2 mb-1.5">
                <Shield size={12} className="text-blue" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Equipment
                </span>
                <span className="font-mono text-[11px] text-muted">
                  {cre.itemSlots.filter((s) => s.item).length} / {cre.itemSlots.length} slots
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {cre.itemSlots.map((slot, i) => (
                  <div
                    key={i}
                    className={cn(
                      'flex items-center gap-2 rounded-sm px-2 py-1 font-mono text-[10px]',
                      slot.item
                        ? 'bg-ink/40'
                        : 'bg-ink/20 opacity-60'
                    )}
                  >
                    <span className="text-muted">Slot {slot.slotType}</span>
                    {slot.item ? (
                      <>
                        <span className="text-bone">{slot.item.resref}</span>
                        <span className="text-muted text-[9px]">
                          {slot.item.quantity > 1 ? `x${slot.item.quantity}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted/50">Empty</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* XP and Gold */}
      {stats && (
        <div className="mt-3 border-t border-line/60 pt-2 flex items-center gap-4 font-mono text-[10px]">
          <div className="flex items-center gap-1.5 text-muted">
            <Award size={10} aria-hidden />
            XP:
          </div>
          <div className="text-bone">
            {stats.xp.toLocaleString()}
          </div>
          <div className="flex items-center gap-1.5 text-muted">
            <Award size={10} aria-hidden />
            Gold:
          </div>
          <div className="text-bone">
            {stats.gold.toLocaleString()}
          </div>
        </div>
      )}

      {/* Flags */}
      {stats && stats.flags !== 0 && (
        <div className="mt-2 border-t border-line/60 pt-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={12} className="text-ember" aria-hidden />
            <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
              Flags
            </span>
            <span className="font-mono text-[11px] text-bone">
              0x{stats.flags.toString(16).toUpperCase().padStart(8, '0')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
