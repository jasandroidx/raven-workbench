import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cardIconUrl,
  fetchCardLibrary,
  loadPackFromCard,
  pathFromFileUrl,
  resetCardPackCache,
} from '@/lib/cardLibrary';

const BASE = '/api/file?path=';

const library = {
  available: true,
  pack: {
    label: 'baldur-pack',
    files: {
      creature: `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/creatures.csv')}`,
      item: `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/items.csv')}`,
      spell: `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/spells.csv')}`,
      animation: `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/manifest-cd2.csv')}`,
      icons: `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/icons/manifest.csv')}`,
    },
  },
};

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => handler(String(input))),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetCardPackCache();
});

describe('card library', () => {
  it('reads the advertised pack into folder-shaped Files', async () => {
    stubFetch((url) => {
      if (url === '/api/library') return new Response(JSON.stringify(library), { status: 200 });
      if (url.includes('manifest.csv')) return new Response('png,resref\nitems/X.png,X', { status: 200 });
      return new Response('file,name\nA.itm,A', { status: 200 });
    });

    const pack = await loadPackFromCard();
    expect(pack).not.toBeNull();
    expect(pack!.label).toBe('baldur-pack');
    expect(pack!.files.map((file) => file.webkitRelativePath)).toEqual([
      'baldur-pack/creatures.csv',
      'baldur-pack/items.csv',
      'baldur-pack/spells.csv',
      'baldur-pack/manifest-cd2.csv',
      'baldur-pack/icons/manifest.csv',
    ]);
    expect(pack!.files[0]!.name).toBe('creatures.csv');
    expect(await pack!.files[0]!.text()).toContain('A.itm');
    expect(pack!.iconRoot).toBe('/card/bg2/baldur-pack/icons');
  });

  it('resolves a manifest png path against the icons folder', () => {
    expect(cardIconUrl('/card/bg2/baldur-pack/icons', 'spells/ENCHAXEC.png')).toBe(
      `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/icons/spells/ENCHAXEC.png')}`,
    );
    // A manifest that already names the folder must not produce icons/icons/.
    expect(cardIconUrl('/card/bg2/baldur-pack/icons', 'icons/items/X.png')).toBe(
      `${BASE}${encodeURIComponent('/card/bg2/baldur-pack/icons/items/X.png')}`,
    );
  });

  it('returns null on a server that has no pack, or answers with HTML', async () => {
    stubFetch(() => new Response('Not found', { status: 404 }));
    expect(await fetchCardLibrary()).toBeNull();
    expect(await loadPackFromCard()).toBeNull();

    stubFetch(() => new Response('<!doctype html><div id="root">', { status: 200 }));
    expect(await fetchCardLibrary()).toBeNull();
  });

  it('retries a 503 that says the card is unreadable right now', async () => {
    let calls = 0;
    stubFetch(() => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: 'unstable', unstable: true }), {
          status: 503,
          headers: { 'content-type': 'application/json', 'retry-after': '0' },
        });
      }
      return new Response(JSON.stringify(library), { status: 200 });
    });

    const card = await fetchCardLibrary();
    expect(card?.pack?.label).toBe('baldur-pack');
    expect(calls).toBe(2);
  });

  it('refuses a pack whose record file does not come back', async () => {
    stubFetch((url) => {
      if (url === '/api/library') return new Response(JSON.stringify(library), { status: 200 });
      if (url.includes('items.csv')) return new Response('gone', { status: 500 });
      return new Response('file,name\nA.itm,A', { status: 200 });
    });
    expect(await loadPackFromCard()).toBeNull();
  });

  it('reads only the path out of a file URL', () => {
    expect(pathFromFileUrl(`${BASE}${encodeURIComponent('/card/a b/creatures.csv')}`)).toBe(
      '/card/a b/creatures.csv',
    );
    expect(pathFromFileUrl('/assets/index.js')).toBeNull();
  });
});
