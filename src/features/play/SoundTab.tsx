/**
 * The sound viewer: every WAV and WAVC the card ships, decoded in the page.
 *
 * `sounds/` is 298 creature and NPC clips; the browser's own decoder cannot read Interplay
 * ACM, so the repo's decoder (`src/formats/acm.ts`) does it. The waveform is drawn from the
 * decoded samples, not a pre-rendered image.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Play, Search, Square } from 'lucide-react';
import type { DecodedAudio } from '@/formats/wav';
import { toAudioBuffer } from '@/formats/wav';
import { audioContext, playBuffer, type Playback } from '@/features/forge/audioEngine';
import { formatBytes, type CardWav } from '@/features/forge/card';
import { loadCardSound, soundPeaks } from './media';
import { cn } from '@/lib/utils';

const BUCKETS = 240;

type Props = { wavs: CardWav[] };

type Loaded = { audio: DecodedAudio; bytes: Uint8Array };

export function SoundTab({ wavs }: Props) {
  const [selected, setSelected] = useState<string | null>(wavs[0]?.name ?? null);
  const [filter, setFilter] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const playback = useRef<Playback | null>(null);
  const startedAt = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);

  const entry = useMemo(() => wavs.find((item) => item.name === selected) ?? wavs[0] ?? null, [wavs, selected]);

  useEffect(() => {
    if (!selected && wavs[0]) setSelected(wavs[0].name);
  }, [wavs, selected]);

  useEffect(() => {
    if (!entry) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    playback.current?.stop();
    playback.current = null;
    setPlaying(false);
    setPosition(0);
    setLoaded(null);
    setProblem(null);
    setLoading(true);
    void (async () => {
      try {
        const next = await loadCardSound(entry);
        if (!cancelled) setLoaded(next);
      } catch (error) {
        if (!cancelled) setProblem(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [entry]);

  useEffect(() => () => playback.current?.stop(), []);

  const durationMs = loaded?.audio.info.durationMs ?? null;

  useEffect(() => {
    if (!playing || !durationMs) return;
    const timer = window.setInterval(() => {
      setPosition(Math.min(durationMs, performance.now() - startedAt.current));
    }, 60);
    return () => window.clearInterval(timer);
  }, [playing, durationMs]);

  const peaks = useMemo(() => (loaded ? soundPeaks(loaded.audio, BUCKETS) : null), [loaded]);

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
    if (!loaded) return;
    if (playing) {
      playback.current?.stop();
      playback.current = null;
      setPlaying(false);
      setPosition(0);
      return;
    }
    try {
      const context = audioContext();
      void context.resume();
      const buffer = toAudioBuffer(context, loaded.audio);
      startedAt.current = performance.now();
      playback.current = playBuffer(buffer, { volume: 0.9 }, () => {
        setPlaying(false);
        setPosition(0);
        playback.current = null;
      });
      setPlaying(true);
      setPosition(0);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }

  const matches = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return wavs;
    return wavs.filter((item) => item.name.toLowerCase().includes(needle));
  }, [wavs, filter]);

  const info = loaded?.audio.info ?? null;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-r border-line bg-cabinet">
        <div className="border-b border-line px-2 py-2">
          <div className="relative">
            <Search
              size={11}
              aria-hidden
              className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter sounds"
              aria-label="Filter sound files"
              spellCheck={false}
              className="h-7 w-full rounded-sm border border-line bg-ink pl-6 pr-2 font-mono text-[10px] text-bone placeholder:text-muted focus:border-brass focus:outline-none"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {matches.length === 0 ? (
            <p className="px-3 py-4 text-[11px] leading-relaxed text-muted">
              {wavs.length === 0 ? 'The card lists no sound files.' : 'No clip matches this filter.'}
            </p>
          ) : (
            matches.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => setSelected(item.name)}
                aria-pressed={item.name === entry?.name}
                className={cn(
                  'flex w-full items-baseline gap-2 border-b border-line/50 px-3 py-2 text-left',
                  item.name === entry?.name ? 'bg-raised' : 'hover:bg-raised/60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[11px] text-bone">{item.name}</span>
                  <span className="block font-mono text-[9px] uppercase text-muted">
                    {item.format} · {formatBytes(item.bytes)}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
        <p className="shrink-0 border-t border-line px-3 py-2 font-mono text-[9px] text-muted">
          {matches.length} of {wavs.length} clips
        </p>
      </aside>

      <section className="flex min-h-0 flex-col overflow-auto p-3">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-[10px] uppercase tracking-[0.14em] text-muted">Sound</span>
          <span className="font-display text-[16px] leading-none text-bone">{entry?.name ?? 'No clip'}</span>
          {info && (
            <span className="font-mono text-[10px] text-muted">
              {info.container.toUpperCase()} · {info.format} · {info.channels} ch ·{' '}
              {info.sampleRate.toLocaleString('en-US')} Hz · {(info.durationMs / 1000).toFixed(2)} s
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex min-h-[320px] flex-1 items-center justify-center gap-2 border border-line bg-ink font-mono text-[11px] text-muted">
            <Loader2 size={14} className="animate-spin text-brass" aria-hidden />
            Decoding {entry?.name}…
          </div>
        ) : problem ? (
          <div className="flex min-h-[320px] flex-1 items-center justify-center border border-line bg-ink p-6">
            <p className="max-w-[420px] text-center font-mono text-[11px] leading-relaxed text-ember">
              {problem}
            </p>
          </div>
        ) : (
          <>
            <div className="border border-line bg-ink p-2">
              <canvas ref={canvas} className="block h-[140px] w-full" aria-label="Waveform" />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={toggle}
                disabled={!loaded}
                className="inline-flex items-center gap-1.5 rounded-sm border border-brass bg-raised px-3 py-1.5 text-[11px] text-bone hover:bg-brass/15 disabled:opacity-40"
              >
                {playing ? <Square size={12} aria-hidden /> : <Play size={12} aria-hidden />}
                {playing ? 'Stop' : 'Play'}
              </button>
              <span className="font-mono text-[10px] tabular-nums text-muted">
                {(position / 1000).toFixed(2)} / {((durationMs ?? 0) / 1000).toFixed(2)} s
              </span>
              {loaded && (
                <span className="font-mono text-[9px] text-muted">
                  {loaded.bytes.length.toLocaleString('en-US')} bytes ·{' '}
                  {info?.samples.toLocaleString('en-US')} samples
                </span>
              )}
            </div>
            <p className="mt-3 border-t border-line pt-2 font-mono text-[9px] leading-relaxed text-muted">
              Decoded from the file's own bytes in this page. Interplay ACM/WAVC is read by the
              repo's clean-room decoder; nothing is uploaded and no service is called.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
