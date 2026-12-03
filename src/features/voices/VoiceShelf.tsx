/**
 * The card's voice shelf: every WAVC/ACM clip the published server can see, decoded here
 * in the page, played through Web Audio, and exportable as an ordinary RIFF WAV.
 *
 * The decoder is ours (`src/formats/acm.ts`), because neither the browser nor most audio
 * tools read Interplay ACM. Nothing is pre-rendered: the waveform, duration and channel
 * count all come from the bytes fetched for the selected clip.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Play, Search, Square, Volume2, X } from 'lucide-react';
import { decodeAudio, encodeWav16, toAudioBuffer, type DecodedAudio } from '@/formats/wav';
import { fetchCardFile, fetchCardLibrary, type CardWav } from '@/features/forge/card';
import { audioContext, playBuffer, type Playback } from '@/features/forge/audioEngine';
import { downloadBytes, fileStem } from '@/lib/download';
import { SAMPLE_SOUNDS, samplePath } from '@/lib/samples';
import { cn } from '@/lib/utils';

type Props = { onClose: () => void };

type Decoded = {
  audio: DecodedAudio;
  bytes: Uint8Array;
};

const BUCKETS = 260;

export function VoiceShelf({ onClose }: Props) {
  const [entries, setEntries] = useState<CardWav[] | null>(null);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<CardWav | null>(null);
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const playback = useRef<Playback | null>(null);
  const buffer = useRef<AudioBuffer | null>(null);
  const startedAt = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  const stop = useCallback(() => {
    playback.current?.stop();
    playback.current = null;
    setPlaying(false);
    setPosition(0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // The generated samples come first and are always present, so this shelf has something
    // to decode even on a machine with no card and no picked folder.
    const samples: CardWav[] = SAMPLE_SOUNDS.map((sound) => ({
      name: sound.file,
      path: samplePath(sound.file),
      url: samplePath(sound.file),
      bytes: 0,
      format: sound.file.toLowerCase().endsWith('.wavc') ? 'wavc' : 'riff',
    }));
    setEntries(samples);
    setSelected((current) => current ?? samples[0] ?? null);
    void fetchCardLibrary().then((library) => {
      if (cancelled) return;
      const wavs = library?.wavs ?? [];
      setEntries([...samples, ...wavs]);
      setSelected((current) => current ?? samples[0] ?? wavs[0] ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    stop();
    setDecoded(null);
    setError(null);
    setLoading(true);
    buffer.current = null;
    void (async () => {
      try {
        const file = await fetchCardFile(selected);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (cancelled) return;
        const audio = decodeAudio(bytes);
        setDecoded({ audio, bytes });
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, stop]);

  useEffect(() => () => playback.current?.stop(), []);

  const durationMs = decoded?.audio.info.durationMs ?? null;

  useEffect(() => {
    if (!playing || !durationMs) return;
    const timer = window.setInterval(() => {
      setPosition(Math.min(durationMs, performance.now() - startedAt.current));
    }, 60);
    return () => window.clearInterval(timer);
  }, [playing, durationMs]);

  const peaks = useMemo(() => {
    if (!decoded) return null;
    const { pcm, channels } = decoded.audio;
    const frames = Math.floor(pcm.length / channels);
    const count = Math.max(1, BUCKETS);
    const stride = Math.max(1, Math.floor(frames / count));
    const mins = new Float32Array(count);
    const maxs = new Float32Array(count);
    for (let bucket = 0; bucket < count; bucket += 1) {
      let min = 1;
      let max = -1;
      const start = bucket * stride;
      const end = Math.min(frames, start + stride);
      for (let frame = start; frame < end; frame += 1) {
        for (let channel = 0; channel < channels; channel += 1) {
          const value = pcm[frame * channels + channel] ?? 0;
          if (value < min) min = value;
          if (value > max) max = value;
        }
      }
      mins[bucket] = min === 1 ? 0 : min;
      maxs[bucket] = max === -1 ? 0 : max;
    }
    return { mins, maxs };
  }, [decoded]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !peaks) return;
    const ratio = window.devicePixelRatio || 1;
    const width = element.clientWidth || 640;
    const height = element.clientHeight || 112;
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    const context = element.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const middle = height / 2;
    context.strokeStyle = 'rgba(198, 162, 76, 0.18)';
    context.beginPath();
    context.moveTo(0, middle);
    context.lineTo(width, middle);
    context.stroke();
    const step = width / peaks.mins.length;
    const progress = durationMs ? Math.min(1, position / durationMs) : 0;
    for (let index = 0; index < peaks.mins.length; index += 1) {
      const x = index * step;
      const played = durationMs ? index / peaks.mins.length <= progress : false;
      context.strokeStyle = played ? '#e0b455' : '#7f9c94';
      context.beginPath();
      const top = middle - (peaks.maxs[index] ?? 0) * middle * 0.94;
      const bottom = middle - (peaks.mins[index] ?? 0) * middle * 0.94;
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
    }
    if (progress > 0) {
      context.strokeStyle = '#f2e4c0';
      context.beginPath();
      context.moveTo(progress * width, 0);
      context.lineTo(progress * width, height);
      context.stroke();
    }
  }, [peaks, position, durationMs]);

  function toggle() {
    if (!decoded) return;
    if (playing) {
      stop();
      return;
    }
    try {
      const context = audioContext();
      void context.resume();
      buffer.current ??= toAudioBuffer(context, decoded.audio);
      startedAt.current = performance.now();
      playback.current = playBuffer(
        buffer.current,
        { volume: 0.9 },
        () => {
          setPlaying(false);
          setPosition(0);
          playback.current = null;
        },
      );
      setPlaying(true);
      setPosition(0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function exportWav() {
    if (!decoded) return;
    const { pcm, sampleRate, channels } = decoded.audio;
    downloadBytes(
      encodeWav16(pcm, sampleRate, channels),
      `${fileStem(selected?.name ?? 'voice')}-decoded.wav`,
      'audio/wav',
    );
  }

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!entries) return null;
    return needle ? entries.filter((entry) => entry.name.toLowerCase().includes(needle)) : entries;
  }, [entries, filter]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-sm sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="Card voices"
      data-testid="voice-shelf"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[86vh] w-full max-w-[980px] flex-col border border-line bg-cabinet shadow-2xl">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
          <Volume2 size={14} className="text-brass" aria-hidden />
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-brass">
            Voices
          </span>
          <span className="text-[11px] text-muted">
            {entries
              ? `${entries.length} clips · generated samples and card voices, decoded in this page`
              : 'reading the card index…'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voices"
            className="ml-auto rounded-sm border border-line p-1.5 text-muted hover:border-brass hover:text-bone"
          >
            <X size={12} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-b border-line md:border-b-0 md:border-r">
            <label className="flex items-center gap-2 border-b border-line px-3 py-2 text-muted">
              <Search size={12} aria-hidden />
              <input
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Filter by file name"
                aria-label="Filter voices"
                className="min-w-0 flex-1 bg-transparent text-[11px] text-bone outline-none placeholder:text-muted/70"
              />
            </label>
            <div className="min-h-0 flex-1 overflow-auto">
              {matches === null ? (
                <p className="flex items-center gap-2 px-3 py-4 text-[11px] text-muted">
                  <Loader2 size={12} className="animate-spin" aria-hidden /> Reading the card…
                </p>
              ) : matches.length === 0 ? (
                <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
                  No card voices behind this build. The published server serves them; a dev
                  server without the game does not.
                </p>
              ) : (
                matches.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    data-testid="voice-row"
                    onClick={() => setSelected(entry)}
                    aria-pressed={selected?.path === entry.path}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 border-b border-line/50 px-3 py-2 text-left text-[11px]',
                      selected?.path === entry.path
                        ? 'bg-raised text-bone'
                        : 'text-muted hover:bg-raised/60 hover:text-bone',
                    )}
                  >
                    <span className="min-w-0 truncate font-mono">{entry.name}</span>
                    <span className="shrink-0 font-mono text-[9px] uppercase tracking-wide text-brass">
                      {entry.format}
                    </span>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="flex min-h-0 flex-col overflow-auto">
            {!selected ? (
              <div className="flex flex-1 items-center justify-center p-8 text-[12px] text-muted">
                Select a voice to decode it.
              </div>
            ) : (
              <div className="p-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="font-display text-[22px] leading-tight text-bone">
                    {selected.name.replace(/\.[^.]+$/, '').toUpperCase()}
                  </h2>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-brass">
                    {decoded?.audio.info.container ?? selected.format}
                  </span>
                  {decoded && (
                    <span className="font-mono text-[10px] text-verdigris">
                      {decoded.audio.info.format}
                    </span>
                  )}
                </div>
                <p className="mt-1 font-mono text-[10px] text-muted">{selected.path}</p>

                {loading && (
                  <p
                    data-testid="voice-loading"
                    className="mt-4 flex items-center gap-2 text-[11px] text-muted"
                  >
                    <Loader2 size={12} className="animate-spin" aria-hidden /> Fetching and
                    decoding…
                  </p>
                )}

                {error && !loading && (
                  <p
                    role="alert"
                    data-testid="voice-error"
                    className="mt-4 border-l-2 border-ember pl-2 text-[11px] leading-relaxed text-bone"
                  >
                    {error}
                  </p>
                )}

                {decoded && !loading && (
                  <>
                    <div className="mt-4 flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="voice-play"
                        onClick={toggle}
                        className="inline-flex items-center gap-2 rounded-sm border border-brass bg-brass/15 px-3 py-1.5 text-[11px] text-bone hover:bg-brass/25"
                      >
                        {playing ? <Square size={12} /> : <Play size={12} />}
                        {playing ? 'Stop' : 'Play'}
                      </button>
                      <button
                        type="button"
                        data-testid="voice-download"
                        onClick={exportWav}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-line px-2 py-1.5 text-[10px] text-bone hover:border-brass"
                      >
                        <Download size={11} aria-hidden /> Decoded WAV
                      </button>
                      <span
                        data-testid="voice-position"
                        data-playing={playing ? 'true' : 'false'}
                        className="ml-auto font-mono text-[10px] tabular-nums text-muted"
                      >
                        {formatClock(position)} / {formatDuration(durationMs)}
                      </span>
                    </div>

                    <canvas
                      ref={canvas}
                      data-testid="voice-waveform"
                      className="mt-3 h-[112px] w-full border border-line bg-ink"
                      aria-label="Decoded waveform"
                    />

                    <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[10px] sm:grid-cols-3">
                      <Fact term="channels" value={String(decoded.audio.channels)} />
                      <Fact term="sample rate" value={`${decoded.audio.sampleRate} Hz`} />
                      <Fact term="duration" value={formatDuration(durationMs)} />
                      <Fact
                        term="samples"
                        value={decoded.audio.info.samples.toLocaleString('en-US')}
                      />
                      <Fact
                        term="frames"
                        value={Math.floor(
                          decoded.audio.pcm.length / decoded.audio.channels,
                        ).toLocaleString('en-US')}
                      />
                      <Fact term="encoded" value={`${decoded.bytes.length.toLocaleString('en-US')} B`} />
                      <Fact term="decoded" value="16-bit PCM" />
                      <Fact
                        term="duration check"
                        value={
                          durationMs && decoded.audio.info.samples
                            ? `${(decoded.audio.info.samples / decoded.audio.sampleRate).toFixed(2)} s`
                            : '—'
                        }
                      />
                    </dl>
                    <p className="mt-3 border-l-2 border-verdigris pl-2 text-[10px] leading-relaxed text-muted">
                      Interplay ACM decoded by this app: the waveform, duration and sample count
                      above are read from the stream, and the WAV export writes those exact 16-bit
                      samples with a standard RIFF header.
                    </p>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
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

function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 100) / 10);
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}

function formatDuration(ms: number | null): string {
  if (!ms || ms < 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
