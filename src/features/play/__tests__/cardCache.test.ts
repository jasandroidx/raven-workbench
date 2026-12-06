import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchForge = vi.fn();
const fetchLib = vi.fn();

vi.mock('@/features/forge/card', () => ({
  fetchCardLibrary: () => fetchForge(),
}));
vi.mock('@/lib/cardLibrary', () => ({
  fetchCardLibrary: () => fetchLib(),
}));

const forge = { bams: [], wavs: [], spls: [], pack: null };
const lib = { pack: null };

describe('getCardData', () => {
  beforeEach(async () => {
    fetchForge.mockReset();
    fetchLib.mockReset();
    const { clearCardCache } = await import('@/lib/cardCache');
    clearCardCache();
  });

  it('does not memoise a failed fetch; the next call retries and can succeed', async () => {
    const { getCardData } = await import('@/lib/cardCache');
    fetchForge.mockRejectedValueOnce(new Error('503 Service Unavailable'));
    fetchLib.mockResolvedValueOnce(lib);

    await expect(getCardData()).rejects.toThrow('503');

    fetchForge.mockResolvedValueOnce(forge);
    fetchLib.mockResolvedValueOnce(lib);
    const data = await getCardData();
    expect(data.forge).toEqual(forge);
    expect(fetchForge).toHaveBeenCalledTimes(2);
  });

  it('does not keep a null library, so Try again can read a finished index', async () => {
    const { getCardData } = await import('@/lib/cardCache');
    fetchForge.mockResolvedValueOnce(null);
    fetchLib.mockResolvedValueOnce(null);
    const empty = await getCardData();
    expect(empty.forge).toBeNull();

    fetchForge.mockResolvedValueOnce(forge);
    fetchLib.mockResolvedValueOnce(lib);
    const data = await getCardData();
    expect(data.forge).toEqual(forge);
    expect(fetchForge).toHaveBeenCalledTimes(2);
  });

  it('serves the cached copy after a successful fetch', async () => {
    const { getCardData } = await import('@/lib/cardCache');
    fetchForge.mockResolvedValue(forge);
    fetchLib.mockResolvedValue(lib);

    await getCardData();
    await getCardData();
    expect(fetchForge).toHaveBeenCalledTimes(1);
  });
});
