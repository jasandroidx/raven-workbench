/**
 * The voice and sound booth: play what the folder holds, see the waveform, know the format.
 *
 * Two decoders can answer here. RIFF/WAVE (including ADPCM inside) and Interplay ACM — the
 * payload of a real game `WAVC` — are decoded by this repo; anything the browser has a
 * native codec for (Ogg Vorbis, MP3, FLAC) is handed to Web Audio after our decoder declines
 * it. A decoded clip always shows its real duration and waveform, and exports its PCM as a
 * standard 16-bit RIFF WAV.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Plus, Repeat, Square, Trash2, Volume2, Waves, Wand2 } from 'lucide-react';
import { encodeWav16 } from '@/formats/wav';
import { downloadBytes, fileStem } from '@/lib/download';
import { cn } from '@/lib/utils';
import { playBuffer, waveformPeaks, type Playback } from './audioEngine';
import type { SoundDoc } from './types';

type Props = {
  sounds: SoundDoc[];
  busy: boolean;
  onAddFiles: () => void;
  onLoadDemo: () => void;
  onRemoveSound: (id: string) => void;
};

export function SoundTab({ sounds, busy, onAddFiles, onLoadDemo, onRemoveSound }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sound = useMemo(
    () => sounds.find((entry) => entry.id === selectedId) ?? sounds[0] ?? null,
    [sounds, selectedId],
  );
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [position, setPosition] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const playback = useRef<Playback | null>(null);
  const startedAt = useRef(0);

  const stop = useCallback(() => {
    playback.current?.stop();
    playback.current = null;
    setPlaying(false);
    setPosition(0);
  }, []);

  useEffect(() => {
    stop();
    setNote(null);
  }, [sound?.id, stop]);

  useEffect(() => () => playback.current?.stop(), []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      const duration = sound?.durationMs ?? 0;
      if (!duration) return;
      const elapsed = performance.now() - startedAt.current;
      setPosition(loop ? elapsed % duration : Math.min(duration, elapsed));
    }, 60);
    return () => window.clearInterval(timer);
  }, [playing, loop, sound?.durationMs]);

  function toggle() {
    if (!sound) return;
    if (playing) {
      stop();
      return;
    }
    if (!sound.buffer) {
      setNote(sound.error ?? 'This clip has no decoded audio to play.');
      return;
    }
    startedAt.current = performance.now();
    playback.current = playBuffer(
      sound.buffer,
      { loop, volume },
      () => {
        setPlaying(false);
        setPosition(0);
        playback.current = null;
      },
    );
    setPlaying(true);
    setPosition(0);
  }

  function exportWav() {
    if (!sound?.buffer) {
      setNote('Only a decoded clip can be exported as WAV.');
      return;
    }
    try {
      const channels = sound.buffer.numberOfChannels;
      const pcm = new Float32Array(sound.buffer.length * channels);
      for (let channel = 0; channel < channels; channel += 1) {
        const data = sound.buffer.getChannelData(channel);
        for (let frame = 0; frame < data.length; frame += 1) {
          pcm[frame * channels + channel] = data[frame] ?? 0;
        }
      }
      downloadBytes(
        encodeWav16(pcm, sound.buffer.sampleRate, channels),
        `${fileStem(sound.fileName)}-decoded.wav`,
        'audio/wav',
      );
      setNote(`Exported ${formatDuration(sound.durationMs)} as 16-bit ${sound.buffer.sampleRate} Hz WAV.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }
  }

  if (sounds.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <div className="max-w-[460px] border border-line bg-cabinet p-6">
          <p className="text-[10px] uppercase tracking-[0.16em] text-muted">Sound booth</p>
          <h2 className="mt-2 font-display text-[24px] leading-tight text-bone">Open a clip</h2>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            Drop <code className="font-mono text-bone">.wav</code> or{' '}
            <code className="font-mono text-bone">.wavc</code> files, or Ogg/MP3/FLAC, anywhere on this
            screen. RIFF WAV — including IMA and Microsoft ADPCM — is decoded here; Ogg, MP3 and FLAC
            use the browser’s own codec.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onAddFiles}
              className="inline-flex items-center gap-2 rounded-sm border border-line-strong bg-raised px-3 py-1.5 text-[11px] text-bone hover:border-brass"
            >
              <Plus size={13} aria-hidden /> Choose audio
            </button>
            <button
              type="button"
              onClick={onLoadDemo}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-sm border border-line px-3 py-1.5 text-[11px] text-bone hover:border-brass disabled:opacity-50"
            >
              <Wand2 size={13} aria-hidden /> Load the demo cue
            </button>
          </div>
          <p className="mt-3 text-[10px] leading-relaxed text-muted">
            Interplay ACM (<code className="font-mono">WAVC</code>), the format of the original
            game's voices, is decoded by this app along with RIFF WAV/ADPCM. Browse's{' '}
            <span className="text-bone">Card voices</span> shelf plays the card's clips without
            opening a folder.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] md:grid-cols-[240px_minmax(0,1fr)_300px]">
      <aside className="hidden min-h-0 flex-col border-r border-line bg-cabinet md:flex">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">Clips</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onAddFiles} aria-label="Add audio" className="rounded-sm p-1 text-muted hover:text-bone">
              <Plus size={12} />
            </button>
            <button type="button" onClick={onLoadDemo} aria-label="Load demo cue" className="rounded-sm p-1 text-muted hover:text-bone">
              <Wand2 size={12} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {sounds.map((entry) => {
            const selected = entry.id === sound?.id;
            return (
              <div
                key={entry.id}
                className={cn(
                  'group flex items-start gap-1 border-b border-line/50 px-2 py-2',
                  selected ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <button type="button" onClick={() => setSelectedId(entry.id)} aria-pressed={selected} className="min-w-0 flex-1 text-left">
                  <span className={cn('block truncate text-[12px]', selected ? 'text-bone' : 'text-bone/90')}>
                    {entry.label}
                  </span>
                  <span className="block truncate font-mono text-[9px] text-muted">
                    {formatDuration(entry.durationMs)} · {entry.info.codec} ·{' '}
                    {entry.info.sampleRate ? `${entry.info.sampleRate} Hz` : 'rate unknown'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSound(entry.id)}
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
          {sounds.length} clip{sounds.length === 1 ? '' : 's'} ·{' '}
          {sounds.filter((entry) => entry.buffer).length} playable
        </div>
      </aside>

      <section className="flex min-h-0 flex-col overflow-auto p-4">
        {sound && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="font-display text-[22px] leading-none text-bone">{sound.label}</h2>
              <span className="font-mono text-[10px] text-muted">{sound.fileName}</span>
              {sound.origin === 'demo' && (
                <span className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
                  demo
                </span>
              )}
            </div>

            <div className="mt-3 border border-line bg-ink p-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={playing ? 'Stop clip' : 'Play clip'}
                  className="rounded-sm border border-line-strong bg-raised p-2 text-bone hover:border-brass disabled:opacity-40"
                  disabled={!sound.buffer}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  onClick={stop}
                  aria-label="Stop and rewind"
                  className="rounded-sm border border-line p-2 text-muted hover:border-brass hover:text-bone"
                >
                  <Square size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setLoop((value) => !value)}
                  aria-pressed={loop}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[10px]',
                    loop ? 'border-brass text-bone' : 'border-line text-muted hover:text-bone',
                  )}
                >
                  <Repeat size={11} aria-hidden /> Loop
                </button>
                <label className="ml-auto flex items-center gap-2 text-[10px] text-muted">
                  <Volume2 size={12} aria-hidden />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(event) => setVolume(Number(event.target.value))}
                    aria-label="Volume"
                    className="h-1 w-24 accent-[#c6a24c]"
                  />
                </label>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                  {formatClock(position)} / {formatDuration(sound.durationMs)}
                </span>
              </div>

              <Waveform
                buffer={sound.buffer}
                positionMs={position}
                durationMs={sound.durationMs}
                className="mt-3 h-[132px] w-full"
              />

              {!sound.buffer && (
                <p className="mt-2 border-l-2 border-ember pl-2 text-[10px] leading-relaxed text-bone">
                  {sound.error ?? 'This clip could not be decoded.'}
                </p>
              )}
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[10px] sm:grid-cols-3">
              <Fact term="container" value={sound.info.container.toUpperCase()} />
              <Fact term="codec" value={sound.info.codec} />
              <Fact term="channels" value={sound.info.channels ? String(sound.info.channels) : 'unknown'} />
              <Fact term="sample rate" value={sound.info.sampleRate ? `${sound.info.sampleRate} Hz` : 'unknown'} />
              <Fact term="bits" value={sound.info.bitsPerSample ? String(sound.info.bitsPerSample) : 'unknown'} />
              <Fact term="duration" value={formatDuration(sound.durationMs)} />
              <Fact term="samples" value={sound.info.samples ? sound.info.samples.toLocaleString('en-US') : 'unknown'} />
              <Fact term="data" value={sound.info.dataBytes ? `${sound.info.dataBytes.toLocaleString('en-US')} B` : 'unknown'} />
              <Fact term="bytes" value={`${sound.bytes.length.toLocaleString('en-US')} B`} />
            </dl>

            {note && (
              <div role="status" className="mt-3 flex items-start gap-2 border-l-2 border-verdigris bg-cabinet px-2 py-1.5 text-[10px] leading-relaxed text-bone">
                <span className="min-w-0 flex-1">{note}</span>
                <button type="button" onClick={() => setNote(null)} aria-label="Dismiss" className="text-muted hover:text-bone">
                  ×
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <aside className="flex min-h-0 flex-col overflow-auto border-l border-line bg-cabinet">
        <div className="border-b border-line px-3 py-2.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">Export</span>
          <button
            type="button"
            onClick={exportWav}
            disabled={!sound?.buffer}
            className="mt-2 flex w-full items-center justify-between gap-2 rounded-sm border border-line px-2 py-1 text-left text-[10px] text-bone enabled:hover:border-brass disabled:opacity-40"
          >
            <span>Decoded WAV</span>
            <span className="font-mono text-[9px] text-muted">16-bit PCM</span>
          </button>
          <p className="mt-2 text-[9px] leading-relaxed text-muted/80">
            Decoded from the clip you opened, at its own rate and channel count. Nothing is
            re-encoded lossily.
          </p>
        </div>
        <div className="border-b border-line px-3 py-2.5">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-brass">What plays</span>
          <p className="mt-2 flex gap-1.5 text-[9px] leading-relaxed text-muted">
            <Waves size={11} className="mt-0.5 shrink-0 text-verdigris" aria-hidden />
            RIFF WAV: PCM 8/16/24/32, float32, IMA ADPCM and MS ADPCM are decoded by this app,
            as is Interplay ACM (WAVC). Ogg, MP3 and FLAC are decoded by the browser.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/50 py-0.5">
      <dt className="text-muted">{term}</dt>
      <dd className="truncate text-bone">{value}</dd>
    </div>
  );
}

function Waveform({
  buffer,
  positionMs,
  durationMs,
  className,
}: {
  buffer: AudioBuffer | null;
  positionMs: number;
  durationMs: number | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const peaks = useMemo(() => (buffer ? waveformPeaks(buffer, 320) : null), [buffer]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#14110d';
    context.fillRect(0, 0, width, height);
    context.strokeStyle = 'rgba(233, 224, 203, 0.08)';
    context.beginPath();
    context.moveTo(0, height / 2 + 0.5);
    context.lineTo(width, height / 2 + 0.5);
    context.stroke();

    if (!peaks) {
      context.fillStyle = '#9e927c';
      context.font = '10px "IBM Plex Mono", monospace';
      context.fillText('No waveform: this clip could not be decoded.', 10, height / 2 - 8);
      return;
    }

    const ratio = durationMs && durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
    const playedX = Math.floor(width * ratio);
    const mid = height / 2;
    for (let bucket = 0; bucket < peaks.min.length; bucket += 1) {
      const x = Math.floor((bucket / peaks.min.length) * width);
      const top = mid - (peaks.max[bucket] ?? 0) * (height / 2 - 6);
      const bottom = mid - (peaks.min[bucket] ?? 0) * (height / 2 - 6);
      context.fillStyle = x <= playedX ? '#c6a24c' : '#5f5747';
      context.fillRect(x, top, 1, Math.max(1, bottom - top));
    }
    context.fillStyle = '#e9e0cb';
    context.fillRect(Math.min(width - 1, playedX), 0, 1, height);
  }, [peaks, positionMs, durationMs]);

  return <canvas ref={ref} className={cn('block', className)} aria-label="Waveform" />;
}

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatClock(ms: number): string {
  const seconds = ms / 1000;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}
