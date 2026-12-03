import { describe, expect, it } from 'vitest';
import { fetchCardFile, fetchCardFrameSets, fetchCardLibrary, formatBytes } from '../card';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('card library', () => {
  it('reads the available index and keeps only well-formed entries', async () => {
    const fetcher = (async () =>
      json({
        available: true,
        game: 'BG2',
        pack: { label: 'baldur-pack', files: { creature: '/api/file?path=a' } },
        bams: [
          { name: 'States.BAM', path: 'game/override/States.BAM', url: '/api/file?path=b', bytes: 2048, version: 'V1', frames: 12, cycles: 3, group: 'override' },
          { name: 'broken' },
        ],
        wavs: [{ name: 'AM0201c7.wav', path: 'w/AM0201c7.wav', url: '/api/file?path=c', bytes: 76490, format: 'acm' }],
      })) as unknown as typeof fetch;

    const library = await fetchCardLibrary(fetcher);
    expect(library?.game).toBe('BG2');
    expect(library?.pack?.label).toBe('baldur-pack');
    expect(library?.bams).toHaveLength(1);
    expect(library?.bams[0]?.frames).toBe(12);
    expect(library?.wavs[0]?.format).toBe('acm');
  });

  it('treats a missing index, a failed request and available:false as "no card"', async () => {
    const notFound = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    const offline = (async () => {
      throw new Error('connection refused');
    }) as unknown as typeof fetch;
    const disabled = (async () => json({ available: false })) as unknown as typeof fetch;

    expect(await fetchCardLibrary(notFound)).toBeNull();
    expect(await fetchCardLibrary(offline)).toBeNull();
    expect(await fetchCardLibrary(disabled)).toBeNull();
  });

  it('retries once when the card is mid-rewrite instead of reporting no card', async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: 'unstable', unstable: true }), {
          status: 503,
          headers: { 'content-type': 'application/json', 'retry-after': '0' },
        });
      }
      return json({ available: true, bams: [], wavs: [] });
    }) as unknown as typeof fetch;

    const library = await fetchCardLibrary(fetcher);
    expect(library).not.toBeNull();
    expect(calls).toBe(2);
  });

  it('leaves a second 503 as "no card" rather than inventing one', async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: 'unstable', unstable: true }), {
        status: 503,
        headers: { 'content-type': 'application/json', 'retry-after': '0' },
      });
    }) as unknown as typeof fetch;

    expect(await fetchCardLibrary(fetcher)).toBeNull();
    expect(calls).toBe(2);
  });

  it('retries the frame index the same way', async () => {
    let calls = 0;
    const fetcher = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('{}', { status: 503, headers: { 'retry-after': '0' } });
      }
      return json({ sets: [{ stem: 'ABATG1', frames: 3, dir: 'creatures' }] });
    }) as unknown as typeof fetch;

    expect(await fetchCardFrameSets(fetcher)).toEqual([
      { stem: 'ABATG1', frames: 3, dir: 'creatures' },
    ]);
    expect(calls).toBe(2);
  });

  it('downloads one entry as a File the Forge can sniff', async () => {
    const bytes = new Uint8Array([0x42, 0x41, 0x4d, 0x20]);
    const fetcher = (async () =>
      new Response(bytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } })) as unknown as typeof fetch;

    const file = await fetchCardFile({ name: 'States.BAM', url: '/api/file?path=x' }, fetcher);
    expect(file.name).toBe('States.BAM');
    expect(file.size).toBe(4);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });

  it('names the status when a file cannot be read', async () => {
    const fetcher = (async () => new Response('absent', { status: 403 })) as unknown as typeof fetch;
    await expect(fetchCardFile({ name: 'gone.BAM', url: '/api/file?path=x' }, fetcher)).rejects.toThrow(
      /answered 403 for gone\.BAM/,
    );
  });

  it('formats byte counts for the list', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 kB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});
