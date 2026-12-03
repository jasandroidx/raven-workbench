/**
 * SPL spell editor.
 *
 * Displays and edits SPL spell files: header fields, feature blocks with opcodes,
 * and provides save/export functionality.
 */

import { useState, useMemo } from 'react';
import {
  Edit3,
  Plus,
  Trash2,
  Download,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Search,
  Copy,
  Check,
  X,
} from 'lucide-react';
import { parseSpl } from '@/formats/spl';
import { type SplFile, type SplHeader, type FeatureBlock } from '@/formats/spl';
import { AssetViewer } from '@/components/AssetViewer';
import { cn } from '@/lib/utils';

/** Spell schools from IESDP */
const SPELL_SCHOOLS = [
  'Evocation',
  'Necromancy',
  'Enchantment',
  'Somatic',
  'Mental',
  'Bolts',
  'Fire',
  'Frost',
  'Shock',
] as const;

/** Spell levels */
const SPELL_LEVELS = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'
] as const;

/** Feature block (opcode) editor props */
interface FeatureBlockEditorProps {
  block: FeatureBlock;
  index: number;
  onUpdate: (index: number, updates: Partial<FeatureBlock>) => void;
  onRemove: (index: number) => void;
}

function FeatureBlockEditor({ block, index, onUpdate, onRemove }: FeatureBlockEditorProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="border border-line/60 rounded-sm bg-ink/40">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-ink/60"
      >
        <span className="flex items-center gap-2 font-mono text-[11px] text-bone">
          <span className="text-muted">#{index}</span>
          <span className="text-brass">Opcode {block.opcode}</span>
          {block.resource && (
            <span className="text-muted/80">{block.resource}</span>
          )}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRemove(index)}
            className="rounded-sm p-0.5 text-muted hover:text-ember"
            title="Remove feature block"
          >
            <Trash2 size={10} />
          </button>
          {expanded ? <ChevronRight size={10} className="text-muted" /> : <ChevronDown size={10} className="text-muted" />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-line/60 px-3 py-2 space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wide text-muted w-16 shrink-0">
              Opcode
            </span>
            <input
              type="number"
              value={block.opcode}
              onChange={(e) => onUpdate(index, { opcode: parseInt(e.target.value) || 0 })}
              className="h-7 w-20 rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
            />
            <a
              href={`https://gibberlings3.github.io/iesdp/opcodes/bgee.htm#${block.opcode}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto flex items-center gap-1 text-[10px] text-brass hover:underline"
            >
              <ExternalLink size={9} />
              IESDP
            </a>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wide text-muted w-16 shrink-0">
              Resource
            </span>
            <input
              type="text"
              value={block.resource ?? ''}
              onChange={(e) => onUpdate(index, { resource: e.target.value || undefined })}
              placeholder="RESREF"
              className="flex-1 h-7 rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone placeholder:text-muted/60 focus:border-brass focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wide text-muted w-16 shrink-0">
              Parameters
            </span>
            <div className="flex flex-wrap gap-1.5">
              {block.parameters.slice(0, 4).map((param, i) => (
                <input
                  key={i}
                  type="number"
                  value={param}
                  onChange={(e) => {
                    const newParams = [...block.parameters];
                    newParams[i] = parseInt(e.target.value) || 0;
                    onUpdate(index, { parameters: newParams });
                  }}
                  className="h-7 w-16 rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Props for the SPL editor */
interface SplEditorProps {
  /** SPL file binary data */
  data?: Uint8Array;
  /** Whether to show the editor */
  open?: boolean;
  /** Callback when editor is closed */
  onClose?: () => void;
  /** Custom className */
  className?: string;
}

export function SplEditor({
  data,
  open = true,
  onClose,
  className,
}: SplEditorProps) {
  const [splData, setSplData] = useState<SplFile | null>(null);
  const [header, setHeader] = useState<SplHeader | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);

  // Parse SPL file when data changes
  useMemo(() => {
    if (!data) {
      setSplData(null);
      setHeader(null);
      return;
    }

    const parsed = parseSpl(data);
    if (parsed) {
      setSplData(parsed);
      setHeader(parsed.header);
    }
  }, [data]);

  const handleUpdateHeader = (field: keyof SplHeader, value: number | string) => {
    if (!header) return;
    setHeader({ ...header, [field]: value });
  };

  const handleAddFeatureBlock = () => {
    if (!splData) return;
    const newBlock: FeatureBlock = {
      opcode: 0,
      parameters: [0, 0, 0, 0, 0],
    };
    setSplData({
      ...splData,
      featureBlocks: [...splData.featureBlocks, newBlock],
    });
  };

  const handleUpdateFeatureBlock = (index: number, updates: Partial<FeatureBlock>) => {
    if (!splData) return;
    const newBlocks = [...splData.featureBlocks];
    newBlocks[index] = { ...newBlocks[index], ...updates };
    setSplData({ ...splData, featureBlocks: newBlocks });
  };

  const handleRemoveFeatureBlock = (index: number) => {
    if (!splData) return;
    const newBlocks = splData.featureBlocks.filter((_, i) => i !== index);
    setSplData({ ...splData, featureBlocks: newBlocks });
  };

  const handleCopyHeader = () => {
    if (!header) return;
    const text = [
      `SPL File Information`,
      `Signature: ${header.signature}`,
      `Version: ${header.version}`,
      `Spell Name: ${header.spellNameUnid}`,
      `Completion Sound: ${header.completionSound}`,
      `Flags: ${header.flags}`,
      `Spell Type: ${header.spellType}`,
      `Exclusion Flags: ${header.exclusionFlags}`,
      `Casting Graphics: ${header.castingGraphics}`,
      `Primary Type (School): ${header.primaryType}`,
      `Secondary Type: ${header.secondaryType}`,
      `Spell Level: ${header.spellLevel}`,
      `Spellbook Icon: ${header.spellbookIcon}`,
      `Description: ${header.descriptionUnid}`,
    ].join('\n');

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!open) return null;

  const filteredBlocks = useMemo(() => {
    if (!splData) return [];
    if (!searchQuery.trim()) return splData.featureBlocks;

    const query = searchQuery.toLowerCase();
    return splData.featureBlocks.filter((block) => {
      return (
        String(block.opcode).includes(query) ||
        block.resource?.toLowerCase().includes(query) ||
        block.parameters.some((p) => String(p).includes(query))
      );
    });
  }, [splData, searchQuery]);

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
          <Edit3 size={14} className="text-amber" aria-hidden />
          <h3 className="font-display text-[12px] uppercase tracking-wide text-bone">
            SPL Spell Editor
          </h3>
          {header && (
            <span className="font-mono text-[9px] text-muted">
              Level {header.spellLevel} · {SPELL_SCHOOLS[header.primaryType - 1] ?? 'Unknown'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {header && (
            <button
              type="button"
              onClick={handleCopyHeader}
              className={cn(
                'flex items-center gap-1 rounded-sm border px-2 py-1 text-[10px]',
                copied
                  ? 'border-emerald bg-emerald/10 text-emerald'
                  : 'border-line text-muted hover:border-brass hover:text-bone'
              )}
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
              aria-label="Close editor"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* No data state */}
      {!data && (
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-line/60 bg-ink/40">
              <Edit3 size={20} className="text-muted" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-muted">No spell file loaded</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              Import a .spl file to edit
            </p>
          </div>
        </div>
      )}

      {/* Invalid file state */}
      {data && !splData && (
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-ember/60 bg-ember/10">
              <X size={20} className="text-ember" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-ember">Invalid SPL file</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              This doesn't appear to be a valid SPL file
            </p>
          </div>
        </div>
      )}

      {/* Spell editor */}
      {splData && header && (
        <div className="min-h-0 flex-1 space-y-3">
          {/* Header info */}
          <AssetViewer
            assetType="spell"
            metadata={{
              name: `Spell ${header.spellLevel} - ${SPELL_SCHOOLS[header.primaryType - 1] ?? 'Unknown'}`,
              type: 'spell',
              size: data?.length,
              format: 'SPL V1',
            }}
            spellInfo={{
              name: `Spell #${header.spellNameUnid}`,
              level: header.spellLevel,
              school: SPELL_SCHOOLS[header.primaryType - 1] ?? 'Unknown',
              opcodeCount: splData.featureBlocks.length,
            }}
          />

          {/* Spell header details */}
          <div className="border-t border-line/60 pt-3">
            <div className="flex items-center gap-2 mb-2">
              <Edit3 size={12} className="text-amber" aria-hidden />
              <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                Spell Header
              </span>
              <a
                href="https://gibberlings3.github.io/iesdp/ie_formats/spl.html"
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto flex items-center gap-1 text-[10px] text-brass hover:underline"
              >
                <ExternalLink size={9} />
                IESDP Reference
              </a>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  Spell Level
                </label>
                <select
                  value={header.spellLevel}
                  onChange={(e) => handleUpdateHeader('spellLevel', parseInt(e.target.value))}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {SPELL_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level === '0' ? '0 (Special)' : level}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  School
                </label>
                <select
                  value={header.primaryType}
                  onChange={(e) => handleUpdateHeader('primaryType', parseInt(e.target.value))}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                >
                  {SPELL_SCHOOLS.map((school, i) => (
                    <option key={school} value={i + 1}>
                      {school}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  Spell Type
                </label>
                <input
                  type="number"
                  value={header.spellType}
                  onChange={(e) => handleUpdateHeader('spellType', parseInt(e.target.value))}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  Flags
                </label>
                <input
                  type="number"
                  value={header.flags}
                  onChange={(e) => handleUpdateHeader('flags', parseInt(e.target.value))}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  Exclusion Flags
                </label>
                <input
                  type="number"
                  value={header.exclusionFlags}
                  onChange={(e) => handleUpdateHeader('exclusionFlags', parseInt(e.target.value))}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[9px] uppercase tracking-wide text-muted">
                  Casting Graphics
                </label>
                <input
                  type="text"
                  value={header.castingGraphics}
                  onChange={(e) => handleUpdateHeader('castingGraphics', e.target.value)}
                  className="h-7 w-full rounded-sm border border-line bg-ink px-2 font-mono text-[11px] text-bone focus:border-brass focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Feature blocks */}
          <div className="border-t border-line/60 pt-3">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Edit3 size={12} className="text-brass" aria-hidden />
                <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
                  Feature Blocks ({splData.featureBlocks.length})
                </span>
              </div>
              <button
                type="button"
                onClick={handleAddFeatureBlock}
                className="flex items-center gap-1 rounded-sm border border-brass bg-raised px-2 py-1 text-[10px] text-bone hover:border-brass/80"
              >
                <Plus size={10} />
                Add Block
              </button>
            </div>

            {/* Search */}
            <div className="relative mb-2">
              <Search size={10} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search feature blocks..."
                className="h-7 w-full rounded-sm border border-line bg-ink pl-7 pr-2 font-mono text-[10px] text-bone placeholder:text-muted/60 focus:border-brass focus:outline-none"
              />
            </div>

            {/* Feature block list */}
            {filteredBlocks.length > 0 ? (
              <div className="space-y-2">
                {filteredBlocks.map((block, i) => (
                  <FeatureBlockEditor
                    key={i}
                    block={block}
                    index={i}
                    onUpdate={handleUpdateFeatureBlock}
                    onRemove={handleRemoveFeatureBlock}
                  />
                ))}
              </div>
            ) : (
              <div className="py-4 text-center font-mono text-[10px] text-muted">
                {searchQuery ? 'No feature blocks match that search' : 'No feature blocks yet'}
              </div>
            )}
          </div>

          {/* Export buttons */}
          <div className="mt-3 border-t border-line/60 pt-3 flex items-center gap-2">
            <button
              type="button"
              className="flex items-center gap-1.5 rounded-sm border border-line bg-raised px-3 py-1.5 text-[11px] text-bone hover:border-brass"
              onClick={() => {
                // Placeholder for export functionality
                alert('Export functionality will be added in a future update');
              }}
            >
              <Download size={12} />
              Export SPL
            </button>
            <span className="font-mono text-[9px] text-muted">
              {splData.featureBlocks.length} opcodes · {data?.length ?? 0} bytes
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
