import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { creatureSet, spellLinks, spellSets, type AssetLibrary } from '@/catalog/assets';
import type { Kind, RecordIcon } from '@/catalog/protocol';
import type { RecordResponse } from '@/catalog/client';
import { cn } from '@/lib/utils';
import { MiniPlayer } from '@/features/bench/FramePlayer';
import { ItemPlate, SpritePlate } from './Plate';
import {
  KIND_LABEL,
  copyText,
  displayName,
  intCell,
  isUnnamed,
  resistanceFill,
  resrefFile,
  signedCell,
  textCell,
  toNumber,
  toText,
} from './format';

type Props = {
  kind: Kind;
  record: RecordResponse | null;
  /** Why the selected record did not load; null when nothing failed. */
  error: string | null;
  loading: boolean;
  packLabel: string | null;
  /** The item's inventory icon, resolved by the worker from the manifest. */
  icon: RecordIcon | null;
  readIcon: (pngPath: string) => File | string | null;
  iconCoverage: { covered: number; total: number } | null;
  spellIconCoverage: { covered: number; total: number } | null;
  /** Frames and the spell map found in the folders the user picked. */
  library: AssetLibrary | null;
  onOpenBench: (tab: 'spell' | 'creature', resref: string) => void;
  /** Only set where the panel floats over the ledger, so it needs its own way out. */
  onClose?: () => void;
};

type Resource = Record<string, unknown>;

export function Inspector({
  kind,
  record,
  error,
  loading,
  packLabel,
  icon,
  readIcon,
  iconCoverage,
  spellIconCoverage,
  library,
  onOpenBench,
  onClose,
}: Props) {
  const [copied, setCopied] = useState(false);
  const resource = record?.resource ?? null;
  const resref = resource ? textCell(resource.resref) : '';

  useEffect(() => setCopied(false), [resref]);

  if (!record || !resource) {
    return (
      <div className="flex h-full flex-col bg-cabinet">
        {onClose && (
          <div className="flex justify-end px-4 pt-3">
            <CloseButton onClose={onClose} />
          </div>
        )}
        <div className="flex flex-1 items-center justify-center p-6 text-center">
          {loading ? (
            <p className="max-w-[240px] text-[12px] leading-relaxed text-muted">Loading record…</p>
          ) : error ? (
            <div className="max-w-[280px]">
              <p className="text-[12px] text-bone">This record did not load.</p>
              <p className="mt-2 break-words border-l-2 border-ember pl-2 text-left font-mono text-[10px] leading-relaxed text-ember">
                {error}
              </p>
            </div>
          ) : (
            <p className="max-w-[240px] text-[12px] leading-relaxed text-muted">
              Select a row to pin its specimen here.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <aside className="flex h-full flex-col overflow-hidden bg-cabinet" aria-label="Record inspector">
      <header className="border-b border-line px-5 pb-4 pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] uppercase tracking-[0.16em] text-muted">
            {KIND_LABEL[kind]} · {packLabel ?? 'pack'}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyText(resref);
                if (ok) {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1200);
                }
              }}
              className="inline-flex items-center gap-1 rounded-sm border border-line-strong px-2 py-1 font-mono text-[10px] text-muted hover:border-brass hover:text-bone"
              title="Copy resref"
            >
              {copied ? <Check size={11} /> : <Copy size={11} />}
              {copied ? 'copied' : 'copy'}
            </button>
            {onClose && <CloseButton onClose={onClose} />}
          </div>
        </div>
        <h2
          className={cn(
            'mt-2 font-display text-[26px] leading-[1.15]',
            isUnnamed(resource) ? 'italic text-muted' : 'text-bone',
          )}
        >
          {displayName(resource)}
        </h2>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted">
            {resrefFile(kind, resref)}
          </span>
          {record.nameCount > 1 && (
            <span className="text-[10px] text-muted">{record.nameCount} with this name</span>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
        {kind === 'creature' && (
          <CreatureBody
            resource={resource}
            resref={resref}
            library={library}
            onOpenBench={onOpenBench}
          />
        )}
        {kind === 'item' && (
          <ItemBody
            resource={resource}
            icon={icon}
            readIcon={readIcon}
            iconCoverage={iconCoverage}
          />
        )}
        {kind === 'spell' && (
          <SpellBody
            resource={resource}
            resref={resref}
            icon={icon}
            readIcon={readIcon}
            iconCoverage={spellIconCoverage}
            library={library}
            onOpenBench={onOpenBench}
          />
        )}
        {kind === 'animation' && <AnimationBody resource={resource} />}
      </div>
    </aside>
  );
}

/**
 * Below 1280px there is no third column, so a selected record would otherwise load and never
 * appear. The sheet is the same panel over the ledger, dismissed by Escape, its button or a
 * click outside.
 */
export function InspectorSheet(props: Props & { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-30 flex justify-end xl:hidden">
      <div className="absolute inset-0 bg-ink/70" onClick={props.onClose} aria-hidden />
      <div className="relative flex h-full w-[400px] max-w-[92vw] border-l border-line bg-cabinet shadow-[-24px_0_48px_rgba(0,0,0,0.55)]">
        <Inspector {...props} />
      </div>
    </div>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close record"
      title="Close record"
      className="rounded-sm border border-line-strong p-1 text-muted hover:border-brass hover:text-bone"
    >
      <X size={12} />
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-3 first:border-t-0 first:pt-0">
      <h3 className="pb-2 text-[10px] uppercase tracking-[0.16em] text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex h-7 items-baseline justify-between gap-3">
      <span className="text-[11px] text-muted">{label}</span>
      <span className={cn('truncate text-[12px] text-bone', mono && 'font-mono tabular-nums')}>
        {value}
      </span>
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-x-4">{children}</div>;
}

function CreatureBody({
  resource,
  resref,
  library,
  onOpenBench,
}: {
  resource: Resource;
  resref: string;
  library: AssetLibrary | null;
  onOpenBench: (tab: 'spell' | 'creature', resref: string) => void;
}) {
  const ac = toNumber(resource.ac);
  const acNat = toNumber(resource.ac_nat);
  const acText =
    ac !== null && acNat !== null && ac !== acNat
      ? `${ac} (nat ${acNat})`
      : intCell(resource.ac);
  const sprite = creatureSet(library, resref);

  return (
    <>
      <Section title="Sprite">
        <SpritePlate
          label="Sprite"
          state={sprite ? `${sprite.frames.length} frames` : library ? 'MISSING' : 'NO FOLDER'}
          file={sprite?.frames[0]?.file ?? null}
        />
        {sprite ? (
          <>
            <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
              Its first frame is from <span className="font-mono">{sprite.folder}</span>. The extraction does
              not map creatures to animation codes, so this set is read by the <em>resref</em>{' '}
              name and never guessed.
            </p>
            <button
              type="button"
              onClick={() => onOpenBench('creature', resref)}
              className="mt-2 rounded-sm border border-line-strong px-2 py-1 text-[11px] text-bone hover:border-brass"
            >
              Watch the sprite in the bench
            </button>
          </>
        ) : (
          <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
            {library ? (
              <>
                No <span className="font-mono">{resref}_fN.png</span> set in the frame folder. Point
                the bench at the folder that holds <span className="font-mono">icons/creatures</span>.
              </>
            ) : (
              <>
                No frame folder loaded. Use <span className="font-mono">Frame folder</span> in the
                library rail to point the workbench at the folder that holds{' '}
                <span className="font-mono">icons/creatures</span>.
              </>
            )}
          </p>
        )}
      </Section>

      <Section title="Combat">
        <Grid>
          <Field label="HP" value={intCell(resource.hp)} />
          <Field label="AC" value={acText} />
          <Field label="THAC0" value={intCell(resource.thac0)} />
          <Field label="Attacks" value={intCell(resource.attacks)} />
          <Field label="XP" value={intCell(resource.xp)} />
          <Field label="Gold" value={intCell(resource.gold)} />
        </Grid>
        {toNumber(resource.attacks_raw) === 255 && (
          <p className="mt-1 text-[10px] text-ember">invalid sentinel (255)</p>
        )}
      </Section>

      <Section title="Attributes">
        <div className="grid grid-cols-6 gap-1 text-center">
          {['str', 'dex', 'con', 'int_', 'wis', 'cha'].map((key) => (
            <div key={key}>
              <p className="text-[9px] uppercase text-muted">{key === 'int_' ? 'int' : key}</p>
              <p className="font-mono text-[13px] text-bone">{intCell(resource[key])}</p>
            </div>
          ))}
        </div>
        <Field label="Morale" value={intCell(resource.morale)} />
      </Section>

      <Section title="Saves">
        <Grid>
          <Field label="Death" value={intCell(resource.save_death)} />
          <Field label="Wand" value={intCell(resource.save_wand)} />
          <Field label="Poly" value={intCell(resource.save_poly)} />
          <Field label="Breath" value={intCell(resource.save_breath)} />
          <Field label="Spell" value={intCell(resource.save_spell)} />
        </Grid>
      </Section>

      <Section title="Resistances">
        <div className="space-y-1.5">
          {RESISTANCES.map(([key, label]) => (
            <ResistBar key={key} label={label} value={toNumber(resource[key])} />
          ))}
        </div>
      </Section>

      <Section title="Identity">
        <Grid>
          <Field label="Class" value={textCell(resource.class_label)} mono={false} />
          <Field label="Race" value={textCell(resource.race_label)} mono={false} />
          <Field label="Alignment" value={textCell(resource.alignment_label)} mono={false} />
          <Field label="Gender" value={textCell(resource.gender)} />
          <Field label="EA" value={textCell(resource.ea)} />
          <Field label="General" value={textCell(resource.general)} />
          <Field label="Specific" value={textCell(resource.specific)} />
          <Field label="Kit" value={textCell(resource.kit)} />
        </Grid>
        <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
          Kit is a hex bitfield; kit names are not extracted. Creature→animation is not mapped in
          this extraction.
        </p>
      </Section>

      <Section title="Named links">
        <Field label="Dialog" value={textCell(resource.dialog)} />
        <Field label="Script" value={textCell(resource.script)} />
        <Field label="Deathvar" value={textCell(resource.deathvar)} />
        <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
          Named, not in this pack: dialog and script resources are not part of these CSVs.
        </p>
      </Section>
    </>
  );
}

const RESISTANCES: [string, string][] = [
  ['res_fire', 'Fire'],
  ['res_cold', 'Cold'],
  ['res_elec', 'Elec'],
  ['res_acid', 'Acid'],
  ['res_magic', 'Magic'],
  ['res_slash', 'Slash'],
  ['res_crush', 'Crush'],
  ['res_pierce', 'Pierce'],
  ['res_missile', 'Missile'],
];

function ResistBar({ label, value }: { label: string; value: number | null }) {
  const fill = resistanceFill(value);
  const negative = (value ?? 0) < 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-[11px] text-muted">{label}</span>
      <div className="relative h-1.5 flex-1 bg-line">
        <span className="absolute left-1/2 top-0 h-full w-px bg-line-strong" aria-hidden />
        <span
          className={cn('absolute top-0 h-full', negative ? 'bg-ember-deep' : 'bg-brass/70')}
          style={
            negative
              ? { right: '50%', width: `${fill / 2}%` }
              : { left: '50%', width: `${fill / 2}%` }
          }
          aria-hidden
        />
      </div>
      <span
        className={cn(
          'w-10 shrink-0 text-right font-mono text-[11px] tabular-nums',
          negative ? 'text-ember' : 'text-bone',
        )}
      >
        {value === null ? '—' : signedCell(value)}
      </span>
      {value !== null && value > 100 && (
        <span className="text-[9px] uppercase text-muted">above cap</span>
      )}
    </div>
  );
}

function ItemBody({
  resource,
  icon,
  readIcon,
  iconCoverage,
}: {
  resource: Resource;
  icon: RecordIcon | null;
  readIcon: (pngPath: string) => File | string | null;
  iconCoverage: { covered: number; total: number } | null;
}) {
  const dice = toText(resource.damage_dice);
  const typeLabel = toText(resource.type_label);
  const labelUnverified = typeLabel !== null && /^Type \d+$/.test(typeLabel);
  const iconFile = icon ? readIcon(icon.pngPath) : null;

  return (
    <>
      <ItemPlate resource={resource} icon={icon} readIcon={readIcon} />

      <Section title="Combat">
        {dice ? (
          <Grid>
            <Field label="Type code" value={intCell(resource.damage_type)} />
            <Field label="THAC0 bonus" value={signedCell(resource.damage_thac0)} />
            <Field label="Speed" value={intCell(resource.damage_speed)} />
            <Field label="Range" value={intCell(resource.damage_range)} />
            <Field label="Attacks" value={intCell(resource.damage_attacks)} />
          </Grid>
        ) : (
          <p className="text-[12px] text-muted">No combat data</p>
        )}
        {dice && (
          <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
            The damage string is parsed as extracted; the damage type is the CSV's numeric code
            (there is no DAMAGE.IDS table in this pack), so it is not renamed here.
          </p>
        )}
      </Section>

      <Section title="Value">
        <Grid>
          <Field label="Price" value={intCell(resource.price)} />
          <Field label="Weight" value={intCell(resource.weight)} />
          <Field label="Stack" value={intCell(resource.stack)} />
          <Field
            label="Enchant"
            value={toNumber(resource.enchant) === null ? '—' : `+${toNumber(resource.enchant)}`}
          />
        </Grid>
      </Section>

      <Section title="Requirements">
        <Field label="Minimum level" value="Not extracted" mono={false} />
        <p className="mt-1 text-[10px] leading-relaxed text-muted/80">
          The column is 0 for every row in this extraction, so it is shown as missing rather than as
          a real requirement.
        </p>
      </Section>

      <Section title="Icon">
        {icon ? (
          <>
            <Grid>
              <Field label="Frame" value={`f${icon.frameIndex} of ${intCell(icon.frames)}`} />
              <Field
                label="Size"
                value={
                  icon.width !== null && icon.height !== null
                    ? `${icon.width}\u00d7${icon.height}`
                    : '—'
                }
              />
            </Grid>
            <Field label="BAM" value={icon.bamResref} />
            <Field label="PNG" value={icon.pngPath} />
            {!iconFile && (
              <p className="mt-2 border-l-2 border-ember pl-2 text-[10px] leading-relaxed text-ember">
                The manifest lists this PNG, but the folder you opened does not contain it.
              </p>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
              The manifest does not label its frames. This build draws the frame that fits the
              game's 32×32 inventory slot and names it above rather than guessing.
            </p>
          </>
        ) : (
          <>
            <p className="text-[12px] text-muted">No inventory icon in the manifest.</p>
            {iconCoverage && (
              <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
                {iconCoverage.covered.toLocaleString('en-US')} of{' '}
                {iconCoverage.total.toLocaleString('en-US')} items in this pack carry one. A
                missing plate is coverage, not a broken image.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Type">
        <Field
          label="ITEMTYPE"
          value={`${intCell(resource.type_code)} · ${textCell(resource.type_label)}`}
        />
        {labelUnverified && (
          <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
            No verified ITEMTYPE.IDS label for this code, so the number is shown as extracted.
          </p>
        )}
      </Section>
    </>
  );
}

function SpellBody({
  resource,
  resref,
  icon,
  readIcon,
  iconCoverage,
  library,
  onOpenBench,
}: {
  resource: Resource;
  resref: string;
  icon: RecordIcon | null;
  readIcon: (pngPath: string) => File | string | null;
  iconCoverage: { covered: number; total: number } | null;
  library: AssetLibrary | null;
  onOpenBench: (tab: 'spell' | 'creature', resref: string) => void;
}) {
  const effects = parseEffects(resource.effects_json);
  const [pick, setPick] = useState(0);
  const sets = spellSets(library, resref);
  const links = spellLinks(library, resref);
  const active = sets[Math.min(pick, Math.max(0, sets.length - 1))]?.set ?? null;
  const iconFile = icon ? readIcon(icon.pngPath) : null;
  // The picker belongs to this spell, not to the panel's lifetime.
  useEffect(() => setPick(0), [resref]);

  return (
    <>
      <Section title="Icon">
        <SpritePlate label="Plate" state={iconFile ? 'ICON' : 'MISSING'} file={iconFile} />
        {icon ? (
          <>
            <Grid>
              <Field label="Frame" value={`f${icon.frameIndex}`} />
              <Field
                label="Size"
                value={
                  icon.width !== null && icon.height !== null
                    ? `${icon.width}\u00d7${icon.height}`
                    : '—'
                }
              />
            </Grid>
            <Field label="PNG" value={icon.pngPath} />
            {!iconFile && (
              <p className="mt-1 text-[10px] leading-relaxed text-muted/80">
                The manifest names this PNG, but the frame folder you picked does not contain it.
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
            {iconCoverage
              ? `${iconCoverage.covered.toLocaleString('en-US')} of ${iconCoverage.total.toLocaleString('en-US')} spells in this pack carry a manifest icon.`
              : 'No manifest icon row names this .spl.'}
          </p>
        )}
      </Section>

      <Section title="Animation">
        {active ? (
          <>
            <MiniPlayer set={active} />
            {sets.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {sets.map((entry, position) => (
                  <button
                    key={`${entry.set.stem}-${position}`}
                    type="button"
                    onClick={() => setPick(position)}
                    aria-pressed={position === pick}
                    className={cn(
                      'rounded-sm border px-1.5 py-0.5 font-mono text-[10px]',
                      position === pick
                        ? 'border-brass text-bone'
                        : 'border-line text-muted hover:text-bone',
                    )}
                  >
                    {entry.set.stem}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenBench('spell', resref)}
                className="rounded-sm border border-line-strong px-2 py-1 text-[11px] text-bone hover:border-brass"
              >
                Open in the bench
              </button>
              <span className="font-mono text-[9px] text-muted">
                {sets.length} of {links.length} mapped BAMs drawn
              </span>
            </div>
          </>
        ) : (
          <>
            <p className="text-[12px] leading-relaxed text-muted">
              {links.length === 0
                ? library?.map
                  ? 'The map has no animation row for this spell.'
                  : library
                    ? 'No spell→animation map in this folder.'
                    : 'No frame folder loaded.'
                : `The map links ${links.length} BAM${links.length === 1 ? '' : 's'}, but none has frames here.`}
            </p>
            {links.length > 0 && (
              <p className="mt-1 font-mono text-[10px] text-muted">
                {links.map((link) => link.bam).join(' · ')}
              </p>
            )}
            <button
              type="button"
              onClick={() => onOpenBench('spell', resref)}
              className="mt-2 rounded-sm border border-line-strong px-2 py-1 text-[11px] text-bone hover:border-brass"
            >
              Open the bench
            </button>
          </>
        )}
      </Section>

      <Section title="Casting">
        <Grid>
          <Field label="Type" value={textCell(resource.type_label)} mono={false} />
          <Field label="School" value={textCell(resource.school_label)} mono={false} />
          <Field label="Level" value={intCell(resource.spell_level)} />
          <Field label="Cast time" value={intCell(resource.cast_time)} />
          <Field label="Range" value={intCell(resource.cast_range)} />
          <Field label="Effects" value={intCell(resource.effect_count)} />
        </Grid>
      </Section>

      <Section title="Effects">
        {effects.length === 0 ? (
          <p className="text-[12px] text-muted">No effects extracted</p>
        ) : (
          <ul className="space-y-1">
            {effects.map((effect, index) => (
              <li
                key={`${effect.opcode}-${index}`}
                className="flex items-baseline justify-between gap-2 font-mono text-[11px] text-bone"
              >
                <span>Opcode {effect.opcode}</span>
                <span className="text-muted">
                  p1 {effect.p1} · p2 {effect.p2} · dur {effect.dur}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
          Opcode names are not in the CSV; only numbers are shown.
        </p>
      </Section>
    </>
  );
}

function parseEffects(value: unknown): { opcode: number; p1: number; p2: number; dur: number }[] {
  const text = toText(value);
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    return Array.isArray(parsed)
      ? (parsed as { opcode: number; p1: number; p2: number; dur: number }[])
      : [];
  } catch {
    return [];
  }
}

function AnimationBody({ resource }: { resource: Resource }) {
  return (
    <>
      <Section title="Manifest row">
        <Grid>
          <Field label="Frames" value={intCell(resource.frames)} />
          <Field label="Cycles" value={intCell(resource.cycles)} />
        </Grid>
        <Field label="Source" value={textCell(resource.source_label)} />
        <Field label="Extension" value={textCell(resource.extension_label)} />
      </Section>

      <Section title="Signature">
        <p className="text-[12px] text-muted">Not verified</p>
        <p className="mt-2 text-[10px] leading-relaxed text-muted/80">
          The manifest labels these files as <span className="font-mono">.tis</span>, which the
          extractor gets wrong. The BAMC check has not been run against the file set, so this build
          shows no signature rather than a guessed one.
        </p>
      </Section>
    </>
  );
}
