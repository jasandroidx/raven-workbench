import { Check, FolderOpen, Minus } from 'lucide-react';
import {
  READ_LIMIT,
  REQUIRED_COLUMNS,
  ROLE_LABEL,
  ROLE_ORDER,
  basename,
  type PackCandidate,
  type PickDiscovery,
  type RoleConflict,
  type RoleKey,
} from '@/catalog/discover';
import { cn } from '@/lib/utils';
import type { ImportProgressState } from './useCatalog';

type Props = {
  onChooseFolder: () => void;
  /** A plain multi-file pick for browsers whose folder dialog will not select a folder. */
  onChooseFiles: () => void;
  onUseCandidate: (root: string) => void;
  importing: boolean;
  progress: ImportProgressState | null;
  error: string | null;
  /** What the last pick turned up; null before the first pick. */
  discovery: PickDiscovery | null;
  /** The folder the workbench chose for the import in progress. */
  detected: { root: string; label: string; icons: boolean } | null;
  /** True when a pack is already loaded and this card is a re-pick. */
  hasPack: boolean;
  /** Return to the loaded pack; null when there is nothing to return to. */
  onDismiss: (() => void) | null;
  /** Re-import the folder whose import failed; null unless that happened. */
  onRetry: (() => void) | null;
};

const PHASE_COPY: Record<string, string> = {
  parsing: 'Reading CSV files',
  hashing: 'Fingerprinting files',
  inserting: 'Writing the catalog',
  indexing: 'Indexing for search',
};

export function EmptyPack({
  onChooseFolder,
  onChooseFiles,
  onUseCandidate,
  importing,
  progress,
  error,
  discovery,
  detected,
  hasPack,
  onDismiss,
  onRetry,
}: Props) {
  const complete = discovery?.candidates.filter((candidate) => candidate.complete) ?? [];
  // Every complete folder is choosable; a couple of partial ones explain the near misses.
  const shown = discovery
    ? [...complete, ...discovery.candidates.filter((candidate) => !candidate.complete).slice(0, 2)]
    : [];
  const hidden = (discovery?.candidates.length ?? 0) - shown.length;
  const foundNothing = Boolean(discovery) && (discovery?.candidates.length ?? 0) === 0;
  const failedImport = Boolean(error) && Boolean(detected) && Boolean(onRetry) && !importing;
  const title = failedImport
    ? 'The import failed'
    : importing
      ? detected
        ? `Reading ${detected.label || 'the pack'}`
        : 'Reading the extraction'
      : complete.length > 1
        ? `Found ${complete.length} packs`
        : complete.length === 1
          ? 'Found your pack'
          : discovery
            ? foundNothing
              ? 'No record file here'
              : 'Found part of a pack'
            : 'Choose your data folder';

  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8">
      <div className="my-auto w-[520px] max-w-full border border-line bg-cabinet p-6">
        <p className="text-[10px] uppercase tracking-[0.16em] text-muted">
          {hasPack ? 'Pack not replaced' : 'No pack loaded'}
        </p>
        <h2 className="mt-2 font-display text-[26px] leading-tight text-bone">{title}</h2>

        {failedImport && detected ? (
          <>
            <p className="mt-3 text-[12px] leading-relaxed text-muted">
              Tried{' '}
              <span className="font-mono text-[11px] text-bone">{detected.root || detected.label}</span>
              . The folder was found, but the worker rejected the import; the path is kept here so
              you can try it again.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetry ?? undefined}
                className="inline-flex items-center gap-2 rounded-sm border border-brass bg-brass/15 px-3 py-2 text-[12px] text-bone hover:bg-brass/25"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={onChooseFolder}
                className="inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-2 text-[12px] text-bone hover:border-brass"
              >
                <FolderOpen size={14} aria-hidden />
                Choose another folder
              </button>
              <button
                type="button"
                onClick={onChooseFiles}
                className="rounded-sm px-2 py-2 text-[11px] text-muted hover:text-bone"
              >
                Select the four CSVs
              </button>
            </div>
          </>
        ) : importing ? (
          <>
            <p className="mt-3 text-[12px] leading-relaxed text-muted">
              {detected ? (
                <>
                  Found it in{' '}
                  <span className="font-mono text-[11px] text-bone">
                    {detected.root || detected.label}
                  </span>{' '}
                  — importing the four record files
                  {detected.icons ? ' and the icon manifest' : ' (no icon manifest in this folder)'}.
                </>
              ) : (
                'Reading the folder you picked and building the catalog in a worker.'
              )}
            </p>
            <div className="mt-5">
              <div className="flex items-baseline justify-between font-mono text-[11px] text-muted">
                <span>{progress ? PHASE_COPY[progress.phase] : 'Preparing'}</span>
                <span className="tabular-nums">
                  {progress ? `${progress.done} / ${progress.total}` : '—'}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={progress ? PHASE_COPY[progress.phase] : 'Preparing the import'}
                aria-valuemin={0}
                aria-valuemax={progress && progress.total > 0 ? progress.total : undefined}
                aria-valuenow={
                  progress && progress.total > 0 ? Math.min(progress.done, progress.total) : undefined
                }
                aria-live="polite"
                className="mt-2 h-1 w-full bg-line"
              >
                <div
                  className={`h-1 bg-brass transition-[width] duration-150 ${
                    progress && progress.total > 0 ? '' : 'animate-pulse'
                  }`}
                  style={{
                    width: progress && progress.total > 0
                      ? `${Math.min(100, (progress.done / progress.total) * 100)}%`
                      : '4%',
                  }}
                />
              </div>
            </div>
          </>
        ) : (
          <>
            {foundNothing && discovery ? (
              <ZeroCandidateCopy discovery={discovery} />
            ) : (
              <p className="mt-3 text-[12px] leading-relaxed text-muted">
                {discovery ? (
                  complete.length > 1 ? (
                    <>
                      <span className="font-mono text-[11px] text-bone">
                        {discovery.pick || 'The folder you picked'}
                      </span>{' '}
                      holds {complete.length} complete packs. Choose the one to load — each is
                      imported from its own four record files.
                      {hasPack && ' The pack you already loaded is still in place.'}
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-[11px] text-bone">
                        {discovery.pick || 'The folder you picked'}
                      </span>{' '}
                      holds {discovery.best ? Object.keys(discovery.best.roles).length : 0} of the 4
                      record files. The workbench reads the CSV headers inside a pick, so the pack
                      does not have to be the folder you start from — but it does have to be inside
                      it.
                      {hasPack && ' The pack you already loaded is still in place.'}
                    </>
                  )
                ) : (
                  <>
                    Pick any folder at or above the pack — Downloads, the extraction root, or the
                    pack itself. The workbench reads the CSV headers inside it, finds the folder
                    holding the four record files, and imports only those plus the icon manifest.
                    Nothing is uploaded.
                  </>
                )}
              </p>
            )}

            {!discovery && (
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                If your browser will not open a folder picker, use{' '}
                <span className="text-bone">Select the four CSVs</span> and choose{' '}
                <span className="font-mono text-[10px]">creatures.csv</span>,{' '}
                <span className="font-mono text-[10px]">items.csv</span>,{' '}
                <span className="font-mono text-[10px]">spells.csv</span> and{' '}
                <span className="font-mono text-[10px]">manifest-cd2.csv</span> (or{' '}
                <span className="font-mono text-[10px]">animations.csv</span>) together.
              </p>
            )}

            {discovery && shown.length > 0 && (
              <div className="mt-4 space-y-2">
                {shown.map((candidate) => (
                  <CandidateRow
                    key={candidate.root || '.'}
                    candidate={candidate}
                    best={discovery.best?.root === candidate.root}
                    pick={discovery.pick}
                    onUse={() => onUseCandidate(candidate.root)}
                  />
                ))}
                {hidden > 0 && (
                  <p className="text-[10px] text-muted">
                    {hidden} more folder{hidden === 1 ? '' : 's'} in this pick — choose a narrower
                    folder to see {hidden === 1 ? 'it' : 'them'}.
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onChooseFolder}
                className="inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-2 text-[12px] text-bone hover:border-brass"
              >
                <FolderOpen size={14} aria-hidden />
                {discovery ? 'Choose another folder' : 'Choose folder'}
              </button>
              <button
                type="button"
                onClick={onChooseFiles}
                className="rounded-sm px-2 py-2 text-[11px] text-muted hover:text-bone"
              >
                Select the four CSVs
              </button>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="rounded-sm px-2 py-2 text-[11px] text-muted hover:text-bone"
                >
                  Keep the loaded pack
                </button>
              )}
            </div>
          </>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 border-l-2 border-ember bg-ember/10 px-3 py-2 text-[12px] leading-relaxed text-bone"
          >
            {error}
          </p>
        )}

        <p className="mt-5 border-t border-line pt-3 text-[10px] leading-relaxed text-muted/80">
          Licensed game data is never committed to this repository. The digest shown after import is
          computed from the files you actually opened.
        </p>
      </div>
    </div>
  );
}

/** The pick had no role CSV at all: say what it *did* have, and what is needed. */
function ZeroCandidateCopy({ discovery }: { discovery: PickDiscovery }) {
  const { scan } = discovery;
  return (
    <div className="mt-3 space-y-3">
      <p className="text-[12px] leading-relaxed text-muted">
        Read {scan.readable.toLocaleString('en-US')} file header
        {scan.readable === 1 ? '' : 's'} across {scan.files.toLocaleString('en-US')} file
        {scan.files === 1 ? '' : 's'} in{' '}
        <span className="font-mono text-[11px] text-bone">
          {discovery.pick || 'the picked folder'}
        </span>
        . None carries the creature, item, spell and animation columns.
      </p>
      <RoleList roles={{}} conflicts={[]} />
      <p className="font-mono text-[9px] leading-relaxed text-muted">
        Found: {plural(scan.pngs, 'PNG')} · {plural(scan.frames, 'frame')} ·{' '}
        {scan.icons ? `icon manifest at ${scan.icons}` : 'no icon manifest'} ·{' '}
        {scan.map ? `spell→animation map at ${scan.map}` : 'no spell→animation map'}
      </p>
      {scan.map && (
        <p className="text-[10px] leading-relaxed text-muted">
          The map is a Bench file, not a record file: pick the folder that holds the CSVs beside
          it, or the folder above both.
        </p>
      )}
      {scan.readable >= READ_LIMIT && (
        <p className="text-[10px] leading-relaxed text-muted">
          Only the first {READ_LIMIT.toLocaleString('en-US')} text files in this pick were read.
          Pick a narrower folder to have every CSV's header checked.
        </p>
      )}
    </div>
  );
}

function CandidateRow({
  candidate,
  best,
  pick,
  onUse,
}: {
  candidate: PackCandidate;
  best: boolean;
  pick: string;
  onUse: () => void;
}) {
  const found = Object.keys(candidate.roles).length;
  const framesIn = candidate.frameFolders[0]?.path;
  return (
    <div className={cn('border p-3', best ? 'border-brass bg-brass/5' : 'border-line')}>
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 truncate font-mono text-[11px] text-bone">
          {candidate.root || pick || 'this folder'}
        </span>
        {best && (
          <span className="shrink-0 rounded-sm bg-brass/15 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-brass">
            {candidate.complete ? 'best match' : 'closest'}
          </span>
        )}
        <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted">
          {found}/4
        </span>
      </div>

      <div className="mt-2">
        <RoleList roles={candidate.roles} conflicts={candidate.conflicts} />
      </div>

      {candidate.missing.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {candidate.missing.map((role) => (
            <p key={role} className="text-[10px] leading-relaxed text-muted">
              {ROLE_LABEL[role]} needs{' '}
              <span className="font-mono text-[9px]">{REQUIRED_COLUMNS[role].join(', ')}</span>.
            </p>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate font-mono text-[9px] text-muted">
          {candidate.frames.toLocaleString('en-US')} frames
          {framesIn ? ` in ${framesIn}` : ''} ·{' '}
          {candidate.icons ? 'icon manifest' : 'no icon manifest'} ·{' '}
          {candidate.spellMap ? 'spell map' : 'no spell map'}
        </p>
        {candidate.complete && (
          <button
            type="button"
            onClick={onUse}
            className={cn(
              'shrink-0 rounded-sm border px-2 py-1 text-[10px] text-bone hover:border-brass',
              best ? 'border-brass bg-brass/15 hover:bg-brass/25' : 'border-line-strong',
            )}
          >
            Use this folder
          </button>
        )}
      </div>
    </div>
  );
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function RoleList({
  roles,
  conflicts,
}: {
  roles: Partial<Record<RoleKey, string>>;
  conflicts: RoleConflict[];
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
      {ROLE_ORDER.map((role) => {
        const file = roles[role];
        const conflict = conflicts.find((item) => item.role === role);
        return (
          <li key={role} className="flex min-w-0 items-baseline gap-1.5 text-[10px]">
            {file ? (
              <Check size={10} className="shrink-0 text-brass" aria-hidden />
            ) : (
              <Minus
                size={10}
                className={cn('shrink-0', conflict ? 'text-muted' : 'text-ember')}
                aria-hidden
              />
            )}
            <span className={file ? 'text-bone' : 'text-muted'}>{ROLE_LABEL[role]}</span>
            <span className="min-w-0 truncate font-mono text-[9px] text-muted">
              {file
                ? basename(file)
                : conflict
                  ? 'two files claim it'
                  : 'missing'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
