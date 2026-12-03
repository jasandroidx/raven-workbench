/**
 * One AudioContext for the whole Forge.
 *
 * A context may only be created or resumed from a user gesture, so it is created lazily on
 * the first play and resumed if the browser suspended it. Playback handles own their source
 * and gain node, which makes stopping one clip independent of any other.
 */

let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  if (context) {
    if (context.state === 'suspended') void context.resume();
    return context;
  }
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error('this browser has no Web Audio API, so nothing can play');
  context = new Ctor();
  return context;
}

export type Playback = {
  stop: () => void;
  startedAt: number;
  durationMs: number;
};

export type PlayOptions = {
  loop?: boolean;
  volume?: number;
  /** Play a sub-range of the buffer. */
  offsetSeconds?: number;
  durationSeconds?: number;
};

export function playBuffer(buffer: AudioBuffer, options: PlayOptions = {}, onEnded?: () => void): Playback {
  const ctx = audioContext();
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  source.loop = options.loop ?? false;
  gain.gain.value = Math.max(0, Math.min(2, options.volume ?? 0.85));
  source.connect(gain);
  gain.connect(ctx.destination);

  let stopped = false;
  source.onended = () => {
    if (stopped) return;
    stopped = true;
    onEnded?.();
    try {
      gain.disconnect();
    } catch {
      // A disconnect of an already-detached node is not an error worth surfacing.
    }
  };

  const offset = Math.max(0, Math.min(buffer.duration, options.offsetSeconds ?? 0));
  const duration = options.durationSeconds;
  if (duration !== undefined && !source.loop) source.start(0, offset, Math.max(0, duration));
  else source.start(0, offset);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        source.stop();
      } catch {
        // Stopping a source that already ended throws in some browsers; the outcome is
        // the same either way.
      }
      try {
        gain.disconnect();
      } catch {
        // as above
      }
      onEnded?.();
    },
    startedAt: ctx.currentTime,
    durationMs:
      duration !== undefined ? duration * 1000 : Math.max(0, buffer.duration - offset) * 1000,
  };
}

/** Peak pairs for a waveform, downsampled to `buckets` columns. */
export function waveformPeaks(buffer: AudioBuffer, buckets: number): { min: Float32Array; max: Float32Array } {
  const count = Math.max(1, Math.floor(buckets));
  const mins = new Float32Array(count);
  const maxs = new Float32Array(count);
  const length = buffer.length;
  const stride = Math.max(1, Math.floor(length / count));
  for (let bucket = 0; bucket < count; bucket += 1) {
    let min = 1;
    let max = -1;
    const start = bucket * stride;
    const end = Math.min(length, start + stride);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let at = start; at < end; at += 1) {
        const value = data[at] ?? 0;
        if (value < min) min = value;
        if (value > max) max = value;
      }
    }
    mins[bucket] = min === 1 ? 0 : min;
    maxs[bucket] = max === -1 ? 0 : max;
  }
  return { min: mins, max: maxs };
}
