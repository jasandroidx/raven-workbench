/**
 * Export panel for downloading game assets in various formats.
 *
 * Supports exporting animations as PNG (single frame or sequence),
 * creatures as CRE files, and BIF archives as BIF files.
 */

import { useState } from 'react';
import {
  Download,
  Image,
  Layers,
  Swords,
  HardDrive,
  Loader2,
  Check,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  exportAsset,
  downloadBlob,
  type ExportOptions,
} from '@/lib/export-utils';

/** Asset types that can be exported */
type AssetType = 'animation' | 'creature' | 'bif';

/** Export formats */
type ExportFormat = 'png' | 'png-sequence' | 'cre' | 'bif';

/** Props for the ExportPanel component */
interface ExportPanelProps {
  /** Currently selected asset type */
  assetType: AssetType;
  /** Animation data (canvas or array of canvases) */
  animationData?: HTMLCanvasElement | HTMLCanvasElement[];
  /** Creature binary data */
  creatureData?: Uint8Array;
  /** BIF binary data */
  bifData?: Uint8Array;
  /** Whether to show the export panel */
  open?: boolean;
  /** Callback when export panel is closed */
  onClose?: () => void;
  /** Custom className */
  className?: string;
}

/** Format options for each asset type */
const FORMAT_OPTIONS: Record<AssetType, { format: ExportFormat; label: string; icon: typeof Image }[]> = {
  animation: [
    { format: 'png', label: 'PNG (single frame)', icon: Image },
    { format: 'png-sequence', label: 'PNG sequence', icon: Layers },
  ],
  creature: [
    { format: 'cre', label: 'CRE file', icon: Swords },
  ],
  bif: [
    { format: 'bif', label: 'BIF archive', icon: HardDrive },
  ],
};

export function ExportPanel({
  assetType,
  animationData,
  creatureData,
  bifData,
  open = true,
  onClose,
  className,
}: ExportPanelProps) {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [filename, setFilename] = useState('export');
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formatOptions = FORMAT_OPTIONS[assetType] ?? [];
  const selectedFormat = formatOptions.find((f) => f.format === format);

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    setExported(false);

    try {
      let data: unknown;

      switch (assetType) {
        case 'animation':
          data = animationData;
          break;
        case 'creature':
          data = creatureData;
          break;
        case 'bif':
          data = bifData;
          break;
      }

      if (data === undefined) {
        throw new Error(`No data available for ${assetType}`);
      }

      const options: ExportOptions = {
        format,
        filename,
        options: {
          startIndex: 0,
          digits: 3,
        },
      };

      const { blobs, filenames } = await exportAsset(
        assetType as 'animation' | 'creature' | 'spell' | 'item' | 'sound',
        data,
        options
      );

      // Download all blobs
      blobs.forEach((blob, i) => {
        downloadBlob(blob, filenames[i]);
      });

      setExported(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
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
          <Download size={14} className="text-brass" aria-hidden />
          <h3 className="font-display text-[12px] uppercase tracking-wide text-bone">
            Export
          </h3>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-0.5 text-muted hover:text-bone"
            aria-label="Close export panel"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Format selector */}
      <div className="mb-3">
        <label className="mb-1.5 block font-mono text-[9px] uppercase tracking-wide text-muted">
          Format
        </label>
        <div className="flex flex-wrap gap-1.5">
          {formatOptions.map((option) => {
            const Icon = option.icon;
            const isSelected = format === option.format;

            return (
              <button
                key={option.format}
                type="button"
                onClick={() => setFormat(option.format)}
                className={cn(
                  'flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-[11px]',
                  isSelected
                    ? 'border-brass bg-raised text-bone'
                    : 'border-line text-muted hover:border-brass hover:text-bone'
                )}
              >
                <Icon size={12} aria-hidden />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filename input */}
      <div className="mb-3">
        <label className="mb-1.5 block font-mono text-[9px] uppercase tracking-wide text-muted">
          Filename
        </label>
        <input
          type="text"
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          placeholder="enter-filename"
          className="h-7 w-full rounded-sm border border-line bg-ink pl-2 pr-2 font-mono text-[11px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
        />
      </div>

      {/* Export status */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {exporting && (
            <>
              <Loader2 size={14} className="animate-spin text-brass" aria-hidden />
              <span className="font-mono text-[10px] text-muted">Exporting…</span>
            </>
          )}
          {exported && (
            <>
              <Check size={14} className="text-emerald" aria-hidden />
              <span className="font-mono text-[10px] text-emerald">Exported successfully</span>
            </>
          )}
          {error && (
            <>
              <X size={14} className="text-ember" aria-hidden />
              <span className="font-mono text-[10px] text-ember">{error}</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || !selectedFormat}
          className={cn(
            'flex items-center gap-1.5 rounded-sm border border-brass bg-raised px-3 py-1.5 text-[11px] text-bone hover:border-brass/80 disabled:opacity-50',
            exporting && 'pointer-events-none'
          )}
        >
          {exporting ? (
            <Loader2 size={12} className="animate-spin" aria-hidden />
          ) : (
            <Download size={12} aria-hidden />
          )}
          {selectedFormat?.label.split(' ')[0]}
        </button>
      </div>
    </div>
  );
}
