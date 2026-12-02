import { useEffect } from 'react';
import { X } from 'lucide-react';
import { libraryCounts, type AssetLibrary } from '@/catalog/assets';
import type { ImportSummary } from '@/catalog/protocol';
import { digestShort, intCell } from './format';

type Props = { summary: ImportSummary; assets: AssetLibrary | null; onClose: () => void };

export function DataNotes({ summary, assets, onClose }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { gaps, normalization, counts, unnamed, duplicateNames } = summary;
  const assetCounts = libraryCounts(assets);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-ink/70" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Data notes"
        className="flex h-full w-[520px] max-w-full flex-col border-l border-line bg-cabinet"
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
          <div>
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Provenance</p>
            <h2 className="font-display text-[20px] text-bone">Data notes</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close data notes"
            className="rounded-sm border border-line-strong p-1.5 text-muted hover:border-brass hover:text-bone"
          >
            <X size={14} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-[11px] leading-relaxed text-muted">
          <Block title="Coverage">
            <Row label="Pack" value={summary.pack.label} />
            <Row label="Game" value={summary.pack.game} />
            <Row label="Schema" value={String(summary.pack.schemaVersion)} />
            <Row label="Imported" value={summary.pack.importedAt.replace('T', ' ').slice(0, 19)} />
            <Row label="Extractor" value={summary.pack.extractorVersion ?? 'not supplied'} />
            <Row label="Input digest" value={digestShort(summary.pack.inputDigest)} />
            <p className="pt-1 text-[10px] text-muted/80">
              input digest (computed in this browser) — it identifies the files you opened; it does
              not confirm any hash claim.
            </p>
          </Block>

          <Block title="Files">
            <table className="w-full text-left">
              <thead className="text-[9px] uppercase tracking-[0.12em] text-muted/70">
                <tr>
                  <th className="py-1">Role</th>
                  <th className="py-1">File</th>
                  <th className="py-1 text-right">Read</th>
                  <th className="py-1 text-right">Kept</th>
                  <th className="py-1 text-right">Rejected</th>
                  <th className="py-1 text-right">Cols</th>
                </tr>
              </thead>
              <tbody className="font-mono text-[10px] text-bone/90">
                {summary.files.map((file) => (
                  <tr key={file.role} className="border-t border-line/60">
                    <td className="py-1 pr-1">{file.role}</td>
                    <td className="max-w-[130px] truncate py-1 pr-1" title={file.fileName}>
                      {file.fileName.split('/').pop()}
                    </td>
                    <td className="py-1 text-right tabular-nums">{file.rowsRead}</td>
                    <td className="py-1 text-right tabular-nums">{file.rowsImported}</td>
                    <td className="py-1 text-right tabular-nums">{file.rowsRejected}</td>
                    <td className="py-1 text-right tabular-nums">{file.headerSize}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="pt-1 text-[10px] text-muted/80">
              Files are identified by their columns, not their names.
            </p>
          </Block>

          <Block title="Rows">
            <Row label="Creatures" value={intCell(counts.creature)} />
            <Row label="Items" value={intCell(counts.item)} />
            <Row label="Spells" value={intCell(counts.spell)} />
            <Row label="Animations" value={intCell(counts.animation)} />
            <Row
              label="Items with an inventory icon"
              value={`${intCell(summary.icons.itemsCovered)} / ${intCell(counts.item)}`}
            />
            <Row
              label="Spells with a manifest icon"
              value={`${intCell(summary.icons.spellsCovered)} / ${intCell(counts.spell)}`}
            />
            <Row label="Icon manifest rows" value={intCell(summary.icons.rows)} />
            <Row
              label="Unnamed"
              value={`${unnamed.creature} / ${unnamed.item} / ${unnamed.spell}`}
            />
            <Row
              label="Duplicate-name rows"
              value={`${duplicateNames.creature.rows} / ${duplicateNames.item.rows} / ${duplicateNames.spell.rows}`}
            />
            <p className="pt-1 text-[10px] text-muted/80">
              Unnamed and duplicate counts are creature / item / spell. Resrefs are always shown;
              a name is not an identifier.
            </p>
            <p className="pt-1 text-[10px] text-muted/80">
              Icons join on the manifest's source file (the .itm), not its resref, which is the BAM
              name.
            </p>
          </Block>

          <Block title="Assets">
            <Row label="Frame sets indexed" value={intCell(assetCounts.sets)} />
            <Row label="Frame PNGs in those sets" value={intCell(assetCounts.frames)} />
            <Row label="Image files in the pick" value={intCell(assetCounts.images)} />
            <Row
              label="Spell→animation map"
              value={
                assets?.map
                  ? `${assets.map.fileName} · ${assets.map.rows.toLocaleString('en-US')} rows · ${assets.map.links.size.toLocaleString('en-US')} spells`
                  : 'not supplied'
              }
            />
            <p className="pt-1 text-[10px] text-muted/80">
              Frames are read from the folder you pick as{' '}
              <span className="font-mono">&lt;BAM&gt;_f0.png</span>,{' '}
              <span className="font-mono">&lt;BAM&gt;_f1.png</span>, … The icon folders{' '}
              <span className="font-mono">items/</span> and <span className="font-mono">spells/</span>{' '}
              are plate art, not animation. The map is recognised by its columns, not its file
              name; without it, spells show their icon and say the animation is unmapped. PNG bytes
              are never copied into the database or this repository.
            </p>
          </Block>

          <Block title="Normalization">
            <Row label="Signed THAC0 rows" value={intCell(normalization.signedThac0Rows)} />
            <Row
              label="Rows with negative resistance"
              value={intCell(normalization.signedResistanceRows)}
            />
            <Row label="Attacks sentinel (255)" value={intCell(normalization.sentinelAttacksRows)} />
            <Row label="AC ≠ natural AC" value={intCell(normalization.acVsNatDifferingRows)} />
            <p className="pt-1 text-[10px] text-muted/80">
              Bytes above 127 are read as signed. Values 101–127 are positive and over cap: the bar
              clamps, the number does not.
            </p>
          </Block>

          <Block title="Known gaps">
            <Row
              label="Minimum level"
              value={gaps.minLevelAllZero ? 'not extracted (0 on every row)' : 'present'}
            />
            <Row label="Items without damage" value={intCell(gaps.itemsWithoutDamage)} />
            <Row label="Spells without effects" value={intCell(gaps.spellsWithoutEffects)} />
            <Row label="Items outside the type map" value={intCell(gaps.itemsWithoutTypeLabel)} />
            <Row
              label="Animations without signature"
              value={intCell(gaps.animationsWithoutSignature)}
            />
            <Row
              label="Manifest frames / cycles"
              value={`${intCell(summary.animationTotals.frames)} / ${intCell(summary.animationTotals.cycles)}`}
            />
            <p className="pt-1 text-[10px] text-muted/80">
              The manifest counts frames and cycles, not semantics: no direction, action or fps.
              Creature→animation is not mapped.
            </p>
          </Block>

          <Block title="Timings">
            <Row label="Parse" value={`${summary.timings.parseMs} ms`} />
            <Row label="Insert" value={`${summary.timings.insertMs} ms`} />
            <Row label="Index" value={`${summary.timings.indexMs} ms`} />
            <Row label="Total" value={`${summary.timings.totalMs} ms`} />
          </Block>

          {summary.rejected.length > 0 && (
            <Block title="Rejected rows">
              <ul className="space-y-0.5 font-mono text-[10px]">
                {summary.rejected.map((row) => (
                  <li key={`${row.role}-${row.line}`}>
                    {row.role} line {row.line}: {row.reason}
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </div>
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-3 first:border-t-0 first:pt-0">
      <h3 className="pb-2 text-[10px] uppercase tracking-[0.16em] text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <span className="text-muted">{label}</span>
      <span className="truncate text-right font-mono text-[10px] text-bone/90">{value}</span>
    </div>
  );
}
