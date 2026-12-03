/**
 * The animation studio: play a BAM or PNG set, paint on its frames, and export the result.
 *
 * Editing is deliberately local to one frame at a time and committed on pointer-up, so a
 * stroke is one undo step and the document in React state never changes mid-drag. The
 * draft buffer lives in a ref and a revision counter asks the canvas to repaint, which
 * keeps a 64x64 paint stroke from cloning the frame on every pointer move.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  Layers,
  PaintBucket,
  Palette as PaletteIcon,
  Pause,
  Pencil,
  Pipette,
  Play,
  Plus,
  Redo2,
  Repeat,
  Replace,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import {
  canvasToPngBlob,
  frameCanvas,
  sheetCanvas,
} from './render';
import {
  bamBytesFromDoc,
  cloneRgba,
  framesOf,
  gifBytesFromDoc,
  sequenceOf,
  sheetLayoutFor,
  sheetManifest,
} from './spriteDoc';
import type { DocFrame, SpriteDoc } from './types';
import { AnimCanvas, type StageGeometry } from './AnimCanvas';
import { downloadBlob, downloadBytes, fileStem } from '@/lib/download';
import { zipStore } from '@/lib/zip';
import { cn } from '@/lib/utils';

type Props = {
  docs: SpriteDoc[];
  busy: boolean;
  onAddFiles: () => void;
  onLoadDemo: () => void;
  onUpdateDoc: (doc: SpriteDoc) => void;
  onRemoveDoc: (id: string) => void;
};

type Tool = 'pencil' | 'eraser' | 'fill' | 'pick' | 'swap';

const TOOLS: { key: Tool; label: string; icon: typeof Pencil; hint: string }[] = [
  { key: 'pencil', label: 'Pencil', icon: Pencil, hint: 'Paint the selected colour' },
  { key: 'eraser', label: 'Eraser', icon: Eraser, hint: 'Clear pixels to transparent' },
  { key: 'fill', label: 'Fill', icon: PaintBucket, hint: 'Flood the connected area' },
  { key: 'pick', label: 'Pick', icon: Pipette, hint: 'Take a pixel’s colour' },
  { key: 'swap', label: 'Swap', icon: Replace, hint: 'Replace that colour everywhere in the frame' },
];

const RATES = [6, 12, 15, 30];
const ZOOMS: (number | 'fit')[] = ['fit', 1, 2, 4, 8];

export function SpriteTab({ docs, busy, onAddFiles, onLoadDemo, onUpdateDoc, onRemoveDoc }: Props) {
  const [docId, setDocId] = useState<string | null>(null);
  const doc = useMemo(() => docs.find((entry) => entry.id === docId) ?? docs[0] ?? null, [docs, docId]);
  const seenDocIds = useRef(new Set(docs.map((entry) => entry.id)));
  // Opening a card BAM or frame set appends a document; show the one that just arrived
  // instead of leaving the stage on the first document in the list.
  useEffect(() => {
    const added = docs.find((entry) => !seenDocIds.current.has(entry.id));
    seenDocIds.current = new Set(docs.map((entry) => entry.id));
    if (added) setDocId(added.id);
  }, [docs]);
  const [sequenceIndex, setSequenceIndex] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [fps, setFps] = useState(12);
  const [loop, setLoop] = useState(true);
  const [onion, setOnion] = useState(false);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [edit, setEdit] = useState(false);
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState('#ffd166');
  const [brush, setBrush] = useState(1);
  const [revision, setRevision] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const geometry = useRef<StageGeometry | null>(null);
  const draft = useRef<Uint8ClampedArray | null>(null);
  const draftFrame = useRef(-1);
  const stroke = useRef<{ snapshot: Uint8ClampedArray; last: { x: number; y: number } | null } | null>(null);
  const undoStack = useRef<{ frameIndex: number; rgba: Uint8ClampedArray }[]>([]);
  const redoStack = useRef<{ frameIndex: number; rgba: Uint8ClampedArray }[]>([]);
  const indexRef = useRef(index);
  indexRef.current = index;

  const sequence = doc ? sequenceOf(doc, sequenceIndex) : null;
  const frames = useMemo(() => (doc ? framesOf(doc, sequenceIndex) : []), [doc, sequenceIndex]);
  const frameIndex = sequence?.frames[index] ?? -1;
  const frame = frames[index] ?? null;

  useEffect(() => {
    setIndex(0);
    setSequenceIndex(0);
    setEdit(false);
    undoStack.current = [];
    redoStack.current = [];
    setUndoCount(0);
    setRedoCount(0);
    setNote(null);
    draft.current = null;
    stroke.current = null;
  }, [doc?.id]);

  useEffect(() => {
    setIndex(0);
    draft.current = null;
    stroke.current = null;
    setRevision((value) => value + 1);
  }, [sequenceIndex]);

  // A shorter sequence after a switch must not leave the counter past the end.
  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, frames.length - 1)));
  }, [frames.length]);

  useEffect(() => {
    if (!playing || frames.length < 2 || edit) return;
    const timer = window.setInterval(() => {
      const next = indexRef.current + 1;
      if (next >= frames.length) {
        if (loop) setIndex(0);
        else setPlaying(false);
      } else {
        setIndex(next);
      }
    }, Math.max(16, Math.round(1000 / fps)));
    return () => window.clearInterval(timer);
  }, [playing, frames.length, fps, loop, edit]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target && target.isContentEditable) return;
      if (frames.length === 0) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((value) => !value);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex((value) => Math.max(0, value - (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex((value) => Math.min(frames.length - 1, value + (event.shiftKey ? 10 : 1)));
      } else if (event.key === 'Home') {
        event.preventDefault();
        setIndex(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        setIndex(frames.length - 1);
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // `undo`/`redo` are stable enough for this listener: they read refs, not render state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames.length]);

  const colour = useMemo(() => hexToRgba(color), [color]);
  const ghost = onion && index > 0 ? frames[index - 1] ?? null : null;
  const shownFrame: DocFrame | null =
    frame && draft.current && draftFrame.current === frameIndex && doc
      ? { ...frame, rgba: draft.current }
      : frame;

  const reportGeometry = useCallback((next: StageGeometry | null) => {
    geometry.current = next;
  }, []);

  function beginStroke(event: React.PointerEvent<HTMLDivElement>) {
    if (!edit || !doc || !frame || frameIndex < 0) return;
    const point = pixelAt(event, geometry.current);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    if (tool === 'pick') {
      setColor(pixelHex(frame.rgba, frame.width, point.x, point.y));
      return;
    }

    const snapshot = cloneRgba(frame.rgba);
    if (!draft.current || draftFrame.current !== frameIndex) {
      draft.current = cloneRgba(frame.rgba);
      draftFrame.current = frameIndex;
    }
    const buffer = draft.current;

    if (tool === 'fill') {
      floodFill(buffer, frame.width, frame.height, point.x, point.y, colour);
    } else if (tool === 'swap') {
      const target = pixelAtBuffer(buffer, frame.width, frame.height, point.x, point.y);
      if (target && (target[0] !== colour[0] || target[1] !== colour[1] || target[2] !== colour[2] || target[3] !== 255)) {
        replaceColour(buffer, target, colour);
      }
    } else {
      paintDot(buffer, frame.width, frame.height, point.x, point.y, brush, tool === 'eraser' ? null : colour);
    }
    stroke.current = { snapshot, last: point };
    setRevision((value) => value + 1);
  }

  function moveStroke(event: React.PointerEvent<HTMLDivElement>) {
    if (!stroke.current || !draft.current || !frame) return;
    const point = pixelAt(event, geometry.current);
    if (!point) return;
    const last = stroke.current.last ?? point;
    if (tool === 'pencil' || tool === 'eraser') {
      line(last.x, last.y, point.x, point.y, (x, y) => {
        paintDot(
          draft.current!,
          frame.width,
          frame.height,
          x,
          y,
          brush,
          tool === 'eraser' ? null : colour,
        );
      });
      stroke.current.last = point;
      setRevision((value) => value + 1);
    }
  }

  function endStroke() {
    const active = stroke.current;
    stroke.current = null;
    if (!active || !doc || !draft.current || draftFrame.current < 0) return;
    const rgba = draft.current;
    const indexInDoc = draftFrame.current;
    onUpdateDoc({
      ...doc,
      frames: doc.frames.map((entry, position) =>
        position === indexInDoc ? { ...entry, rgba } : entry,
      ),
    });
    undoStack.current = [...undoStack.current.slice(-49), { frameIndex: indexInDoc, rgba: active.snapshot }];
    redoStack.current = [];
    setUndoCount(undoStack.current.length);
    setRedoCount(0);
    draft.current = null;
    draftFrame.current = -1;
    setRevision((value) => value + 1);
  }

  function undo() {
    if (!doc) return;
    const entry = undoStack.current.pop();
    if (!entry) return;
    const current = doc.frames[entry.frameIndex];
    if (!current) return;
    redoStack.current.push({ frameIndex: entry.frameIndex, rgba: cloneRgba(current.rgba) });
    onUpdateDoc({
      ...doc,
      frames: doc.frames.map((frameEntry, position) =>
        position === entry.frameIndex ? { ...frameEntry, rgba: entry.rgba } : frameEntry,
      ),
    });
    setUndoCount(undoStack.current.length);
    setRedoCount(redoStack.current.length);
    setRevision((value) => value + 1);
  }

  function redo() {
    if (!doc) return;
    const entry = redoStack.current.pop();
    if (!entry) return;
    const current = doc.frames[entry.frameIndex];
    if (!current) return;
    undoStack.current.push({ frameIndex: entry.frameIndex, rgba: cloneRgba(current.rgba) });
    onUpdateDoc({
      ...doc,
      frames: doc.frames.map((frameEntry, position) =>
        position === entry.frameIndex ? { ...frameEntry, rgba: entry.rgba } : frameEntry,
      ),
    });
    setUndoCount(undoStack.current.length);
    setRedoCount(redoStack.current.length);
    setRevision((value) => value + 1);
  }

  async function exportFramePng() {
    if (!doc || !frame) return;
    try {
      const blob = await canvasToPngBlob(frameCanvas(frame));
      const label = sequenceOf(doc, sequenceIndex).label;
      downloadBlob(blob, `${fileStem(doc.fileName)}-${fileStem(label)}-f${index}.png`);
      setNote(`Exported frame ${index + 1} of ${label} as PNG.`);
    } catch (error) {
      setNote(errorText(error));
    }
  }

  async function exportSheet() {
    if (!doc) return;
    try {
      const { canvas, width, height } = sheetCanvas(doc, sequenceIndex);
      const png = new Uint8Array(await (await canvasToPngBlob(canvas)).arrayBuffer());
      const stem = fileStem(doc.fileName);
      const { layout } = sheetLayoutFor(doc, sequenceIndex);
      const manifest = sheetManifest(doc, sequenceIndex, layout, fps);
      // One gesture may start one download: Chrome holds a second automatic download
      // behind a permission prompt, so the sheet and its sidecar travel as one zip.
      downloadBytes(
        zipStore([
          { name: `${stem}-sheet.png`, bytes: png },
          { name: `${stem}-sheet.json`, bytes: new TextEncoder().encode(manifest) },
        ]),
        `${stem}-sheet.zip`,
        'application/zip',
      );
      setNote(`Exported a ${width}×${height} sheet and its JSON in one zip (${layout.cells.length} frames).`);
    } catch (error) {
      setNote(errorText(error));
    }
  }

  function exportGif() {
    if (!doc) return;
    try {
      const bytes = gifBytesFromDoc(doc, sequenceIndex, fps);
      downloadBytes(
        bytes,
        `${fileStem(doc.fileName)}-${fileStem(sequenceOf(doc, sequenceIndex).label)}.gif`,
        'image/gif',
      );
      setNote(`Exported ${frames.length} frames as a looping GIF at ${fps} fps.`);
    } catch (error) {
      setNote(errorText(error));
    }
  }

  function exportBam() {
    if (!doc) return;
    try {
      const bytes = bamBytesFromDoc(doc);
      downloadBytes(bytes, `${fileStem(doc.fileName)}-edited.bam`);
      setNote(`Exported a BAM V1 with ${doc.frames.length} frames and ${doc.sequences.length} sequences.`);
    } catch (error) {
      setNote(errorText(error));
    }
  }

  if (docs.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <div className="max-w-[460px] border border-line bg-cabinet p-6">
          <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Sprite studio</p>
          <h2 className="mt-2 font-display text-[24px] leading-tight text-bone">Open an animation</h2>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            Drop <code className="font-mono text-bone">.bam</code> files (BAM V1, BAMC, or BAM V2
            together with its <code className="font-mono text-bone">MOSxxxx.PVRZ</code> pages), a folder
            of <code className="font-mono text-bone">&lt;name&gt;_f0.png</code> frames, or a single PNG,
            anywhere on this screen. Nothing is uploaded: the file is decoded in this tab.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onAddFiles}
              className="inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-1.5 text-[11px] text-bone hover:border-brass"
            >
              <Plus size={13} aria-hidden /> Choose files
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-sm border border-line px-3 py-1.5 text-[11px] text-bone hover:border-brass disabled:opacity-50"
            >
              <Wand2 size={13} aria-hidden /> Load the demo sprites
            </button>
          </div>
          <p className="mt-3 text-[10px] text-muted">
            The demo is procedural art generated by this repo — not game data.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_272px] md:grid-cols-[220px_minmax(0,1fr)_272px]">
      <aside className="hidden min-h-0 flex-col border-r border-line bg-cabinet md:flex">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">Sources</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onAddFiles}
              aria-label="Add files"
              title="Add BAM, PNG or audio files"
              className="rounded-sm p-1 text-muted hover:text-bone"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              aria-label="Load demo sprites"
              title="Load the demo sprites"
              className="rounded-sm p-1 text-muted hover:text-bone"
            >
              <Wand2 size={12} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {docs.map((entry) => {
            const selected = entry.id === doc?.id;
            return (
              <div
                key={entry.id}
                className={cn(
                  'group flex items-start gap-1 border-b border-line/50 px-2 py-2',
                  selected ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <button
                  type="button"
                  onClick={() => setDocId(entry.id)}
                  aria-pressed={selected}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className={cn('block truncate text-[12px]', selected ? 'text-bone' : 'text-bone/90')}>
                    {entry.label}
                  </span>
                  <span className="block truncate font-mono text-[9px] text-muted">
                    {entry.fileName.split('/').pop()} · {entry.frames.length} f ·{' '}
                    {entry.sequences.length} seq
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveDoc(entry.id)}
                  aria-label={`Remove ${entry.label}`}
                  className="shrink-0 rounded-sm p-0.5 text-muted opacity-0 hover:text-ember group-hover:opacity-100"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
        <div className="shrink-0 border-t border-line px-2 py-2 font-mono text-[9px] text-muted">
          {docs.length} open · {docs.reduce((sum, entry) => sum + entry.frames.length, 0)} frames
        </div>
      </aside>

      <section className="flex min-h-0 flex-col">
        <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5">
          <div className="min-w-0">
            <p className="truncate font-display text-[16px] leading-tight text-bone">{doc?.label}</p>
            <p className="truncate font-mono text-[9px] text-muted">
              {doc?.fileName.split('/').pop()} · {doc?.frames.length} frames · {doc?.sequences.length}{' '}
              sequences
              {doc?.origin === 'demo' ? ' · demo' : ''}
            </p>
          </div>
          <div className="ml-auto flex min-w-0 flex-wrap gap-1">
            {doc?.sequences.map((entry, position) => (
              <button
                key={`${entry.label}-${position}`}
                type="button"
                onClick={() => setSequenceIndex(position)}
                aria-pressed={position === sequenceIndex}
                title={`${entry.label} · ${entry.frames.length} frames`}
                className={cn(
                  'max-w-[132px] truncate rounded-sm border px-1.5 py-0.5 font-mono text-[10px]',
                  position === sequenceIndex
                    ? 'border-brass text-bone'
                    : 'border-line text-muted hover:text-bone',
                )}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col p-3">
          <div
            className={cn(
              'relative min-h-0 flex-1 border border-line bg-ink',
              edit ? 'cursor-crosshair' : '',
            )}
            onPointerDown={beginStroke}
            onPointerMove={moveStroke}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
          >
            <AnimCanvas
              frame={shownFrame}
              ghost={ghost}
              zoom={zoom}
              onGeometry={reportGeometry}
              revision={revision}
              className="absolute inset-0"
            />
            {!frame && (
              <div className="absolute inset-0 flex items-center justify-center p-6">
                <p className="max-w-[320px] text-center text-[11px] leading-relaxed text-muted">
                  This sequence has no frames. Pick another, or open a different file.
                </p>
              </div>
            )}
            {edit && (
              <span className="pointer-events-none absolute left-2 top-2 rounded-sm border border-brass/60 bg-ink/80 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-brass">
                Editing frame {index + 1}
              </span>
            )}
          </div>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous frame"
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
              className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
            >
              <ChevronLeft size={12} />
            </button>
            <button
              type="button"
              aria-label={playing ? 'Pause animation' : 'Play animation'}
              onClick={() => setPlaying((value) => !value)}
              className="rounded-sm border border-line-strong p-1.5 text-bone hover:border-brass"
            >
              {playing ? <Pause size={12} /> : <Play size={12} />}
            </button>
            <button
              type="button"
              aria-label="Next frame"
              onClick={() => setIndex((value) => Math.min(frames.length - 1, value + 1))}
              className="rounded-sm border border-line p-1 text-muted hover:border-brass hover:text-bone"
            >
              <ChevronRight size={12} />
            </button>
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
              {frames.length === 0 ? '—' : `${index + 1}/${frames.length}`}
            </span>
            <FrameStrip count={frames.length} index={index} onIndex={setIndex} />
          </div>

          {note && (
            <div
              role="status"
              className="mt-2 flex items-start gap-2 border-l-2 border-verdigris bg-cabinet px-2 py-1.5 text-[10px] leading-relaxed text-bone"
            >
              <span className="min-w-0 flex-1">{note}</span>
              <button type="button" onClick={() => setNote(null)} className="text-muted hover:text-bone" aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
        </div>
      </section>

      <aside className="flex min-h-0 flex-col overflow-auto border-l border-line bg-cabinet">
        <Group label="Playback">
          <div className="flex items-center gap-2 text-[10px] text-muted">
            fps
            <span className="flex overflow-hidden rounded-sm border border-line">
              {RATES.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setFps(rate)}
                  aria-pressed={fps === rate}
                  className={cn(
                    'px-1.5 py-0.5 font-mono text-[10px]',
                    fps === rate ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
                  )}
                >
                  {rate}
                </button>
              ))}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <Chip active={loop} onClick={() => setLoop((value) => !value)} icon={Repeat} label="Loop" />
            <Chip active={onion} onClick={() => setOnion((value) => !value)} icon={Layers} label="Onion" />
            <Chip active={edit} onClick={() => {
              setEdit((value) => !value);
              if (!edit) setPlaying(false);
            }} icon={Pencil} label="Edit" />
          </div>
          <div className="mt-2 flex items-center gap-2 text-[10px] text-muted">
            zoom
            <span className="flex overflow-hidden rounded-sm border border-line">
              {ZOOMS.map((level) => (
                <button
                  key={String(level)}
                  type="button"
                  onClick={() => setZoom(level)}
                  aria-pressed={zoom === level}
                  className={cn(
                    'px-1.5 py-0.5 font-mono text-[10px]',
                    zoom === level ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
                  )}
                >
                  {level === 'fit' ? 'fit' : `${level}×`}
                </button>
              ))}
            </span>
          </div>
        </Group>

        <Group label="Paint" hint={edit ? null : 'Turn Edit on to paint'}>
          <div className={cn('grid grid-cols-5 gap-1', !edit && 'pointer-events-none opacity-40')}>
            {TOOLS.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.key}
                  type="button"
                  title={entry.hint}
                  aria-label={entry.label}
                  aria-pressed={tool === entry.key}
                  onClick={() => setTool(entry.key)}
                  className={cn(
                    'flex h-7 items-center justify-center rounded-sm border',
                    tool === entry.key
                      ? 'border-brass bg-raised text-bone'
                      : 'border-line text-muted hover:text-bone',
                  )}
                >
                  <Icon size={13} />
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-2 text-[10px] text-muted">
            brush
            <span className="flex overflow-hidden rounded-sm border border-line">
              {[1, 3, 5].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setBrush(size)}
                  aria-pressed={brush === size}
                  className={cn(
                    'px-1.5 py-0.5 font-mono text-[10px]',
                    brush === size ? 'bg-raised text-bone' : 'text-muted hover:text-bone',
                  )}
                >
                  {size}
                </button>
              ))}
            </span>
            <label className="ml-auto flex items-center gap-1">
              <PaletteIcon size={11} aria-hidden />
              <input
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                aria-label="Paint colour"
                className="h-5 w-6 cursor-pointer border border-line bg-transparent p-0"
              />
            </label>
            <span className="font-mono text-[9px] text-muted">{color}</span>
          </div>
          <div className={cn('mt-2 flex flex-wrap gap-1', !edit && 'pointer-events-none opacity-40')}>
            {(doc?.palette ?? []).slice(0, 28).map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setColor(swatch)}
                title={swatch}
                aria-label={`Paint ${swatch}`}
                aria-pressed={color === swatch}
                style={{ backgroundColor: swatch }}
                className={cn(
                  'h-4 w-4 rounded-[1px] border',
                  color === swatch ? 'border-bone' : 'border-black/40 hover:border-brass',
                )}
              />
            ))}
          </div>
          <div className="mt-2 flex gap-1">
            <button
              type="button"
              onClick={undo}
              disabled={undoCount === 0}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-sm border border-line px-2 py-1 text-[10px] text-bone enabled:hover:border-brass disabled:opacity-40"
            >
              <Undo2 size={11} /> Undo
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoCount === 0}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-sm border border-line px-2 py-1 text-[10px] text-bone enabled:hover:border-brass disabled:opacity-40"
            >
              <Redo2 size={11} /> Redo
            </button>
          </div>
        </Group>

        <Group label="Export">
          <div className="flex flex-col gap-1">
            <ExportRow onClick={exportFramePng} disabled={!frame} label="Frame PNG" detail={`frame ${index + 1}`} />
            <ExportRow onClick={exportSheet} disabled={frames.length === 0} label="Sheet + JSON" detail={`${frames.length} frames · zip`} />
            <ExportRow onClick={exportGif} disabled={frames.length === 0} label="Animated GIF" detail={`${fps} fps`} />
            <ExportRow onClick={exportBam} disabled={!doc} label="BAM V1" detail={`${doc?.sequences.length ?? 0} seq`} />
          </div>
          <p className="mt-2 text-[9px] leading-relaxed text-muted/80">
            The sheet zip holds the PNG and its sidecar together; GIF keeps transparency; BAM
            writes palette indices and the source anchors — the file a game can load. Exports go
            through your browser’s downloads.
          </p>
        </Group>

        {doc && (
          <Group label="Source">
            <dl className="space-y-1 font-mono text-[9px] text-muted">
              <Row term="origin" value={doc.origin} />
              <Row term="frames" value={String(doc.frames.length)} />
              <Row term="sequences" value={String(doc.sequences.length)} />
              <Row term="size" value={doc.frames[0] ? `${doc.frames[0].width}×${doc.frames[0].height}` : '—'} />
              <Row
                term="anchor"
                value={
                  doc.frames[0]?.centerX === null || doc.frames[0]?.centerX === undefined
                    ? 'none in source'
                    : `${doc.frames[0].centerX}, ${doc.frames[0].centerY}`
                }
              />
              <Row term="palette" value={doc.bamPalette ? 'BAM · 256' : `${doc.palette.length} colours`} />
              <Row term="bytes" value={doc.bytes.toLocaleString('en-US')} />
            </dl>
            {doc.warnings.length > 0 && (
              <ul className="mt-2 space-y-1">
                {doc.warnings.map((warning) => (
                  <li key={warning} className="flex gap-1 text-[9px] leading-relaxed text-ember">
                    <Eye size={10} className="mt-0.5 shrink-0" aria-hidden />
                    {warning}
                  </li>
                ))}
              </ul>
            )}
          </Group>
        )}
      </aside>
    </div>
  );
}

function Group({ label, hint, children }: { label: string; hint?: string | null; children: React.ReactNode }) {
  return (
    <div className="border-b border-line px-3 py-2.5">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">{label}</span>
        {hint && <span className="text-[9px] text-muted">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Chip({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Repeat;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px]',
        active ? 'border-brass text-bone' : 'border-line text-muted hover:text-bone',
      )}
    >
      <Icon size={10} aria-hidden />
      {label}
    </button>
  );
}

function ExportRow({
  onClick,
  disabled,
  label,
  detail,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-baseline justify-between gap-2 rounded-sm border border-line px-2 py-1 text-left text-[10px] text-bone enabled:hover:border-brass disabled:opacity-40"
    >
      <span>{label}</span>
      <span className="font-mono text-[9px] text-muted">{detail}</span>
    </button>
  );
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt>{term}</dt>
      <dd className="truncate text-bone">{value}</dd>
    </div>
  );
}

function FrameStrip({ count, index, onIndex }: { count: number; index: number; onIndex: (index: number) => void }) {
  if (count === 0) return <div className="min-w-0 flex-1" />;
  const sampled = count > 120 ? 120 : count;
  const positions =
    sampled === count
      ? Array.from({ length: count }, (_, position) => position)
      : Array.from({ length: sampled }, (_, position) => Math.min(count - 1, Math.round((position / (sampled - 1)) * (count - 1))));
  return (
    <div className="flex min-w-0 flex-1 items-end gap-px overflow-hidden" role="slider" aria-label={`Frame ${index + 1} of ${count}`} aria-valuemin={1} aria-valuemax={count} aria-valuenow={index + 1}>
      {positions.map((position) => (
        <button
          key={position}
          type="button"
          onClick={() => onIndex(position)}
          title={`Frame ${position + 1}`}
          aria-label={`Frame ${position + 1}`}
          className={cn(
            'w-1 shrink-0 rounded-[1px]',
            position === index ? 'h-3.5 bg-brass' : position % 10 === 0 ? 'h-3 bg-line-strong hover:bg-muted' : 'h-2.5 bg-line hover:bg-muted',
          )}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Pixel operations
// ---------------------------------------------------------------------------------------

type Rgba = [number, number, number, number];

function hexToRgba(hex: string): Rgba {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [255, 209, 102, 255];
  const value = Number.parseInt(match[1]!, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 255];
}

function pixelAt(event: React.PointerEvent<HTMLElement>, geometry: StageGeometry | null) {
  if (!geometry) return null;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left - geometry.left) / geometry.scale);
  const y = Math.floor((event.clientY - rect.top - geometry.top) / geometry.scale);
  if (x < 0 || y < 0 || x >= geometry.width || y >= geometry.height) return null;
  return { x, y };
}

function pixelAtBuffer(buffer: Uint8ClampedArray, width: number, height: number, x: number, y: number): Rgba | null {
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  const at = (y * width + x) * 4;
  return [buffer[at] ?? 0, buffer[at + 1] ?? 0, buffer[at + 2] ?? 0, buffer[at + 3] ?? 0];
}

function pixelHex(buffer: Uint8ClampedArray, width: number, x: number, y: number): string {
  const at = (y * width + x) * 4;
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(buffer[at] ?? 0)}${hex(buffer[at + 1] ?? 0)}${hex(buffer[at + 2] ?? 0)}`;
}

function setPixel(buffer: Uint8ClampedArray, width: number, height: number, x: number, y: number, colour: Rgba | null): void {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const at = (y * width + x) * 4;
  if (!colour) {
    buffer[at] = 0;
    buffer[at + 1] = 0;
    buffer[at + 2] = 0;
    buffer[at + 3] = 0;
    return;
  }
  buffer[at] = colour[0];
  buffer[at + 1] = colour[1];
  buffer[at + 2] = colour[2];
  buffer[at + 3] = 255;
}

function paintDot(
  buffer: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  size: number,
  colour: Rgba | null,
): void {
  const half = Math.floor(size / 2);
  for (let dy = -half; dy <= half; dy += 1) {
    for (let dx = -half; dx <= half; dx += 1) setPixel(buffer, width, height, x + dx, y + dy, colour);
  }
}

function line(x0: number, y0: number, x1: number, y1: number, plot: (x: number, y: number) => void): void {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  for (let guard = 0; guard < 10_000; guard += 1) {
    plot(x, y);
    if (x === x1 && y === y1) break;
    const doubled = error * 2;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
  }
}

function floodFill(
  buffer: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  colour: Rgba,
): void {
  const target = pixelAtBuffer(buffer, width, height, x, y);
  if (!target) return;
  if (target[0] === colour[0] && target[1] === colour[1] && target[2] === colour[2] && target[3] === 255) return;
  const matches = (px: number, py: number) => {
    const value = pixelAtBuffer(buffer, width, height, px, py);
    return Boolean(
      value &&
        value[0] === target[0] &&
        value[1] === target[1] &&
        value[2] === target[2] &&
        value[3] === target[3],
    );
  };
  const stack: [number, number][] = [[x, y]];
  const seen = new Set<number>();
  while (stack.length > 0) {
    const [px, py] = stack.pop()!;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const key = py * width + px;
    if (seen.has(key) || !matches(px, py)) continue;
    seen.add(key);
    setPixel(buffer, width, height, px, py, colour);
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
}

function replaceColour(buffer: Uint8ClampedArray, target: Rgba, colour: Rgba): void {
  for (let at = 0; at < buffer.length; at += 4) {
    if (
      buffer[at] === target[0] &&
      buffer[at + 1] === target[1] &&
      buffer[at + 2] === target[2] &&
      buffer[at + 3] === target[3]
    ) {
      buffer[at] = colour[0];
      buffer[at + 1] = colour[1];
      buffer[at + 2] = colour[2];
      buffer[at + 3] = 255;
    }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
