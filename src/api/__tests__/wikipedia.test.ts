import { obviousArticle, rankArticles, searchWikipedia, wikiLanguage } from '../wikipedia';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.6.0' } } }));

const page = (title: string, extra: Record<string, unknown> = {}) => ({ title, ...extra });
const at = (m: number) => ({ coordinates: [{ dist: m }] });

describe('rankArticles', () => {
  it('puts articles found nearby and by name first, then close ones, then by name, then the rest nearby', () => {
    const nearby = [page('Far Tower', at(1500)), page('Cathedral', at(40)), page('Station', at(250))];
    const byName = [page('Other Town', { index: 2 }), page('Cathedral', { index: 1, ...at(40) })];
    expect(rankArticles(nearby, byName).map((a) => a.title)).toEqual([
      'Cathedral',
      'Station',
      'Other Town',
      'Far Tower',
    ]);
  });

  it('marks how each was found and keeps the distance in km', () => {
    const [both, near] = rankArticles([page('A', at(40)), page('B', at(100))], [page('A', { index: 1 })]);
    expect(both).toMatchObject({ title: 'A', byName: true, nearby: true, distanceKm: 0.04 });
    expect(near).toMatchObject({ title: 'B', byName: false, nearby: true, distanceKm: 0.1 });
  });

  it('leaves out disambiguation pages and SVG images, prefers the thumbnail', () => {
    const ranked = rankArticles(
      [],
      [
        page('Mercury', { index: 1, pageprops: { disambiguation: '' } }),
        page('Flag', {
          index: 2,
          original: { source: 'https://upload.example.org/flag.svg' },
          thumbnail: { source: 'https://upload.example.org/flag.svg.png' },
        }),
        page('Bridge', {
          index: 3,
          original: { source: 'https://upload.example.org/b.jpg' },
          thumbnail: { source: 'https://upload.example.org/1600px-b.jpg' },
        }),
      ],
    );
    expect(ranked.map((a) => [a.title, a.imageUrl])).toEqual([
      ['Flag', null],
      ['Bridge', 'https://upload.example.org/1600px-b.jpg'],
    ]);
  });

  it('keeps at most eight', () => {
    const byName = Array.from({ length: 12 }, (_, i) => page(`P${i}`, { index: i }));
    expect(rankArticles([], byName)).toHaveLength(8);
  });
});

describe('obviousArticle', () => {
  const ranked = rankArticles([page('Kölner Dom', at(30))], [page('Kölner Dom', { index: 1 })]);

  it('takes the first one when it is nearby, found by name and titled like the place', () => {
    expect(obviousArticle(ranked, ' kölner dom ')?.title).toBe('Kölner Dom');
  });

  it('asks otherwise', () => {
    expect(obviousArticle(ranked, 'Dom')).toBeNull();
    expect(obviousArticle(rankArticles([], [page('Kölner Dom', { index: 1 })]), 'Kölner Dom')).toBeNull();
    expect(obviousArticle([], 'Kölner Dom')).toBeNull();
  });
});

describe('searchWikipedia', () => {
  const ok = (pages: unknown[]) => ({ ok: true, json: async () => ({ query: { pages } }) }) as unknown as Response;

  it('asks nearby and by name on the language wiki, without the API key', async () => {
    const fetchImpl = jest.fn(async (url: string) =>
      ok(url.includes('geosearch') ? [page('Cathedral', at(40))] : [page('Cathedral', { index: 1 })]),
    );
    const found = await searchWikipedia(
      { name: 'Dom', lang: 'de-CH', latitude: 50.94, longitude: 6.96 },
      fetchImpl as unknown as typeof fetch,
    );
    expect(found.map((a) => a.title)).toEqual(['Cathedral']);
    const urls = fetchImpl.mock.calls.map(([u]) => decodeURIComponent(u));
    expect(urls.every((u) => u.startsWith('https://de.wikipedia.org/w/api.php?'))).toBe(true);
    expect(urls.some((u) => u.includes('ggscoord=50.94|6.96'))).toBe(true);
    expect(urls.some((u) => u.includes('gsrsearch=Dom'))).toBe(true);
    const headers = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain('x-api-key');
  });

  it('searches by name only without coordinates', async () => {
    const fetchImpl = jest.fn(async () => ok([page('Dom', { index: 1 })]));
    await searchWikipedia({ name: 'Dom', lang: 'en' }, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses what one search found when the other fails, and throws when both fail', async () => {
    const half = jest.fn(async (url: string) => {
      if (url.includes('geosearch')) throw new Error('offline');
      return ok([page('Dom', { index: 1 })]);
    });
    const place = { name: 'Dom', lang: 'en', latitude: 1, longitude: 2 };
    expect(await searchWikipedia(place, half as unknown as typeof fetch)).toHaveLength(1);
    const none = jest.fn(async () => ({ ok: false, status: 503 }) as Response);
    await expect(searchWikipedia(place, none as unknown as typeof fetch)).rejects.toThrow('HTTP 503');
  });
});

describe('wikiLanguage', () => {
  it('takes the primary subtag', () => {
    expect(wikiLanguage('pt_BR')).toBe('pt');
    expect(wikiLanguage('JA')).toBe('ja');
    expect(wikiLanguage('??')).toBe('en');
  });
});
