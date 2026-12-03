/**
 * BIF archive browser.
 *
 * Displays BIF archive contents: resource count, signature, and resource list
 * grouped by type. Supports extracting individual resources or all resources.
 */

import { useState, useMemo } from 'react';
import {
  FolderOpen,
  FileText,
  Download,
  Search,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Copy,
  Check,
  X,
  Layers,
  Image,
  Sparkles,
  Shield,
  Clock,
  BookOpen,
} from 'lucide-react';
import { parseBif, getResourceTypeName, extractResource, type BifFile, type ResourceInfo, BIF_RESOURCE_TYPE } from '@/formats/bif';
import { cn } from '@/lib/utils';

/** Resource type metadata for display */
const RESOURCE_TYPES: Record<number, { label: string; icon: typeof Image; color: string }> = {
  [BIF_RESOURCE_TYPE.BAM]: { label: 'BAM Animation', icon: Image, color: 'text-brass' },
  [BIF_RESOURCE_TYPE.SPL]: { label: 'SPL Spell', icon: Sparkles, color: 'text-amber' },
  [BIF_RESOURCE_TYPE.CRE]: { label: 'CRE Creature', icon: Shield, color: 'text-emerald' },
  [BIF_RESOURCE_TYPE.ITM]: { label: 'ITM Item', icon: Layers, color: 'text-purple' },
  [BIF_RESOURCE_TYPE.WAV]: { label: 'WAV Sound', icon: Clock, color: 'text-blue' },
  [BIF_RESOURCE_TYPE.DA2]: { label: '2DA Table', icon: BookOpen, color: 'text-muted' },
};

/** Props for the BIF browser */
interface BifBrowserProps {
  /** BIF file binary data */
  data?: Uint8Array;
  /** Whether to show the browser */
  open?: boolean;
  /** Callback when browser is closed */
  onClose?: () => void;
  /** Custom className */
  className?: string;
}

export function BifBrowser({
  data,
  open = true,
  onClose,
  className,
}: BifBrowserProps) {
  const [bif, setBif] = useState<BifFile | null>(null);
  const [expandedTypes, setExpandedTypes] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [extracted, setExtracted] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Parse BIF when data changes
  useMemo(() => {
    if (!data) {
      setBif(null);
      return;
    }

    const parsed = parseBif(data);
    setBif(parsed);
  }, [data]);

  const handleToggleType = (type: number) => {
    setExpandedTypes((prev) => ({
      ...prev,
      [type]: !prev[type],
    }));
  };

  const handleExtractResource = async (resource: ResourceInfo) => {
    if (!bif) return;

    setExtracting(true);
    setExtracted(false);

    try {
      const resourceData = extractResource(bif, bif.resources.indexOf(resource));
      if (resourceData) {
        const blob = new Blob([resourceData.buffer as ArrayBuffer], { type: 'application/octet-stream' });
        const safeName = resource.name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^.*[/\\]/, '').slice(0, 100);
        const filename = `${safeName}.${resource.type.toString(16).toLowerCase()}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setExtracted(true);
        setTimeout(() => setExtracted(false), 2000);
      }
    } catch {
      console.error('Failed to extract resource');
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractAll = async () => {
    if (!bif) return;

    setExtracting(true);
    setExtracted(false);

    try {
      // Extract all resources
      for (const resource of bif.resources) {
        await handleExtractResource(resource);
      }
      setExtracted(true);
      setTimeout(() => setExtracted(false), 2000);
    } catch {
      console.error('Failed to extract all resources');
    } finally {
      setExtracting(false);
    }
  };

  const handleCopyInfo = () => {
    if (!bif) return;
    const text = [
      `BIF Archive Information`,
      `Signature: ${bif.signature}`,
      `Resource Count: ${bif.resourceCount}`,
      '',
      'Resources by Type:',
      ...Object.entries(
        bif.resources.reduce((acc, r) => {
          acc[r.type] = (acc[r.type] || 0) + 1;
          return acc;
        }, {} as Record<number, number>)
      ).map(([type, count]) => {
        const name = getResourceTypeName(Number(type));
        return `  ${name} (${type}): ${count} resources`;
      }),
    ].join('\n');

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!open) return null;

  const filteredResources = useMemo(() => {
    if (!bif) return [];
    if (!searchQuery.trim()) return bif.resources;

    const query = searchQuery.toLowerCase();
    return bif.resources.filter((resource) => {
      return (
        resource.name.toLowerCase().includes(query) ||
        String(resource.type).includes(query)
      );
    });
  }, [bif, searchQuery]);

  const resourcesByType = useMemo(() => {
    if (!filteredResources.length) return [];

    return filteredResources.reduce((acc, resource) => {
      if (!acc[resource.type]) {
        acc[resource.type] = [];
      }
      acc[resource.type].push(resource);
      return acc;
    }, {} as Record<number, ResourceInfo[]>);
  }, [filteredResources]);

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
          <Layers size={14} className="text-brass" aria-hidden />
          <h3 className="font-display text-[12px] uppercase tracking-wide text-bone">
            BIF Archive Browser
          </h3>
          {bif && (
            <span className="font-mono text-[9px] text-muted">
              {bif.resourceCount} resources
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {bif && (
            <button
              type="button"
              onClick={handleCopyInfo}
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
              aria-label="Close browser"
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
              <FolderOpen size={20} className="text-muted" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-muted">No BIF archive loaded</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              Import a .bif file to browse its contents
            </p>
          </div>
        </div>
      )}

      {/* Invalid file state */}
      {data && !bif && (
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-ember/60 bg-ember/10">
              <X size={20} className="text-ember" aria-hidden />
            </div>
            <p className="font-mono text-[11px] text-ember">Invalid BIF file</p>
            <p className="mt-1 font-mono text-[9px] text-muted/60">
              This doesn't appear to be a valid BIFC archive
            </p>
          </div>
        </div>
      )}

      {/* BIF browser */}
      {bif && (
        <div className="min-h-0 flex-1 space-y-3">
          {/* Archive info */}
          <div className="flex items-center gap-4 border-b border-line/60 pb-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">
                Signature:
              </span>
              <span className="font-mono text-[11px] text-bone">{bif.signature}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wide text-muted">
                Resources:
              </span>
              <span className="font-mono text-[11px] text-bone">{bif.resourceCount}</span>
            </div>
            <a
              href="https://gibberlings3.github.io/iesdp/ie_formats/bif.html"
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto flex items-center gap-1 text-[10px] text-brass hover:underline"
            >
              <ExternalLink size={9} />
              IESDP Reference
            </a>
          </div>

          {/* Search */}
          <div className="relative">
            <Search size={10} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search resources..."
              className="h-7 w-full rounded-sm border border-line bg-ink pl-7 pr-2 font-mono text-[11px] text-bone placeholder:text-muted/60 focus:border-brass focus:outline-none"
            />
          </div>

          {/* Resource list */}
          {Object.keys(resourcesByType).length > 0 ? (
            <div className="space-y-2">
              {Object.entries(resourcesByType)
                .sort(([a], [b]) => Number(a) - Number(b))
                .map(([type, resources]) => {
                  const typeInfo = RESOURCE_TYPES[Number(type)] ?? {
                    label: getResourceTypeName(Number(type)),
                    icon: FileText,
                    color: 'text-muted',
                  };
                  const Icon = typeInfo.icon;
                  const isExpanded = expandedTypes[Number(type)] ?? true;

                  return (
                    <div key={type} className="border border-line/60 rounded-sm bg-ink/40">
                      <button
                        type="button"
                        onClick={() => handleToggleType(Number(type))}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-ink/60"
                      >
                        <span className="flex items-center gap-2">
                          <Icon size={12} className={typeInfo.color} aria-hidden />
                          <span className="font-mono text-[11px] text-bone">{typeInfo.label}</span>
                          <span className="font-mono text-[9px] text-muted">
                            ({resources.length})
                          </span>
                        </span>
                        {isExpanded ? (
                          <ChevronRight size={10} className="text-muted" />
                        ) : (
                          <ChevronDown size={10} className="text-muted" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="border-t border-line/60 max-h-[300px] overflow-auto">
                          {resources.map((resource, i) => (
                            <div
                              key={`${type}-${i}`}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 font-mono text-[10px] hover:bg-ink/60"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-muted truncate">{resource.name}</span>
                                <span className="text-muted/60">
                                  0x{resource.type.toString(16).toUpperCase()}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-muted/60">
                                  {resource.size} B
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleExtractResource(resource)}
                                  disabled={extracting}
                                  className={cn(
                                    'flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[9px]',
                                    extracting
                                      ? 'border-line/60 text-muted/50 cursor-not-allowed'
                                      : extracted
                                      ? 'border-emerald bg-emerald/10 text-emerald'
                                      : 'border-line text-muted hover:border-brass hover:text-bone'
                                  )}
                                  title="Download resource"
                                >
                                  {extracting ? (
                                    <div className="h-2 w-2 animate-spin rounded-full border-2 border-brass border-t-transparent" />
                                  ) : extracted ? (
                                    <Check size={8} />
                                  ) : (
                                    <Download size={8} />
                                  )}
                                  {extracting ? 'Extracting' : 'DL'}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="py-4 text-center font-mono text-[10px] text-muted">
              {searchQuery ? 'No resources match that search' : 'No resources in this archive'}
            </div>
          )}

          {/* Extract buttons */}
          {bif.resourceCount > 0 && (
            <div className="flex items-center gap-2 border-t border-line/60 pt-3">
              <button
                type="button"
                onClick={handleExtractAll}
                disabled={extracting}
                className={cn(
                  'flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-[10px]',
                  extracting
                    ? 'border-line/60 text-muted/50 cursor-not-allowed'
                    : extracted
                    ? 'border-emerald bg-emerald/10 text-emerald'
                    : 'border-line text-muted hover:border-brass hover:text-bone'
                )}
              >
                {extracting ? (
                  <div className="h-2 w-2 animate-spin rounded-full border-2 border-brass border-t-transparent" />
                ) : extracted ? (
                  <Check size={10} />
                ) : (
                  <Download size={10} />
                )}
                {extracting ? 'Extracting...' : extracted ? 'Extracted!' : 'Extract All'}
              </button>
              <span className="font-mono text-[9px] text-muted">
                {bif.resources.length} resources total
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
