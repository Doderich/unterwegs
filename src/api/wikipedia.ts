import Constants from 'expo-constants';
import { z } from 'zod';

/**
 * Wikipedia's own search, asked from the phone (never with the API key). The server's `generate/desc` searches by
 * name alone and takes its top hit; a place's name is often not the article's title, so the app looks for articles
 * near the place and by name, and the user picks one. Its exact title then goes to the server.
 */

export type WikiArticle = {
  title: string;
  /** Wikidata's short description ("Cathedral in Cologne, Germany"), when there is one. */
  description: string | null;
  /** Kilometres from the place, when both have coordinates. */
  distanceKm: number | null;
  /** The article's lead image, at most 1600 px wide (originals can be many MB), never an SVG. */
  imageUrl: string | null;
  /** Found by searching for the name. */
  byName: boolean;
  /** Found near the place's coordinates. */
  nearby: boolean;
};

const pageSchema = z.object({
  title: z.string(),
  index: z.number().optional(),
  description: z.string().optional(),
  pageprops: z.record(z.string(), z.unknown()).optional(),
  thumbnail: z.object({ source: z.string() }).optional(),
  original: z.object({ source: z.string() }).optional(),
  coordinates: z.array(z.object({ dist: z.number().optional() })).optional(),
});
type Page = z.infer<typeof pageSchema>;
const responseSchema = z.object({ query: z.object({ pages: z.array(pageSchema).default([]) }).optional() });

/** Within this, a nearby article ranks above articles only found by name. */
const CLOSE_KM = 0.3;
const RADIUS_M = 2000;
const MAX_ARTICLES = 8;

export type WikiSearch = {
  name: string;
  lang: string;
  latitude?: number | null;
  longitude?: number | null;
};

/** Articles nearby and by name, best first. Throws when Wikipedia can't be reached at all. */
export async function searchWikipedia(search: WikiSearch, fetchImpl: typeof fetch = fetch): Promise<WikiArticle[]> {
  const name = search.name.trim();
  const point = search.latitude != null && search.longitude != null ? `${search.latitude}|${search.longitude}` : null;
  const [nearby, byName] = await Promise.allSettled([
    point
      ? query(
          search.lang,
          { generator: 'geosearch', ggscoord: point, ggsradius: String(RADIUS_M), ggslimit: '10' },
          point,
          fetchImpl,
        )
      : Promise.resolve([]),
    name
      ? query(search.lang, { generator: 'search', gsrsearch: name, gsrlimit: '6' }, point, fetchImpl)
      : Promise.resolve([]),
  ]);
  if (nearby.status === 'rejected' && byName.status === 'rejected') throw byName.reason;
  return rankArticles(
    nearby.status === 'fulfilled' ? nearby.value : [],
    byName.status === 'fulfilled' ? byName.value : [],
  );
}

async function query(
  lang: string,
  generator: Record<string, string>,
  point: string | null,
  fetchImpl: typeof fetch,
): Promise<Page[]> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    redirects: '1',
    prop: 'description|pageimages|pageprops|coordinates',
    piprop: 'thumbnail|original',
    pithumbsize: '1600',
    ppprop: 'disambiguation',
    ...(point ? { codistancefrompoint: point } : {}),
    ...generator,
  });
  const version = Constants.expoConfig?.version ?? '0';
  const res = await fetchImpl(`https://${wikiLanguage(lang)}.wikipedia.org/w/api.php?${params}`, {
    headers: { Accept: 'application/json', 'Api-User-Agent': `Unterwegs/${version}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return responseSchema.parse(await res.json()).query?.pages ?? [];
}

/** Wikipedia hosts take the primary subtag only (`de`, not `de-CH`). */
export function wikiLanguage(lang: string): string {
  const primary = lang.trim().toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2,12}$/.test(primary) ? primary : 'en';
}

function article(page: Page, how: { byName: boolean; nearby: boolean }): WikiArticle {
  // An SVG's original can't be a photo; its thumbnail is a PNG rendering (a logo, a map), not wanted either.
  const svg = /\.svg$/i.test(page.original?.source ?? '');
  const source = svg ? null : (page.thumbnail?.source ?? page.original?.source ?? null);
  const dist = page.coordinates?.[0]?.dist;
  return {
    title: page.title,
    description: page.description?.trim() || null,
    distanceKm: dist == null ? null : dist / 1000,
    imageUrl: source,
    ...how,
  };
}

/**
 * Found nearby and by name first, then articles close by (the place itself, under another name), then by name in
 * Wikipedia's order, then the rest nearby. Disambiguation pages are left out.
 */
export function rankArticles(nearby: Page[], byName: Page[]): WikiArticle[] {
  const real = (p: Page) => !p.pageprops || !('disambiguation' in p.pageprops);
  const near = nearby.filter(real).map((p) => article(p, { byName: false, nearby: true }));
  const named = [...byName]
    .filter(real)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => article(p, { byName: true, nearby: false }));
  const nearTitles = new Map(near.map((a) => [a.title, a]));
  const both = named
    .filter((a) => nearTitles.has(a.title))
    .map((a) => ({ ...a, nearby: true, distanceKm: nearTitles.get(a.title)!.distanceKm }));
  const bothTitles = new Set(both.map((a) => a.title));
  const rest = near.filter((a) => !bothTitles.has(a.title)).sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
  const close = rest.filter((a) => (a.distanceKm ?? Infinity) <= CLOSE_KM);
  const far = rest.filter((a) => (a.distanceKm ?? Infinity) > CLOSE_KM);
  const onlyNamed = named.filter((a) => !bothTitles.has(a.title));
  return [...both, ...close, ...onlyNamed, ...far].slice(0, MAX_ARTICLES);
}

/** The one article to take without asking: found by name and nearby, with the name as its title. */
export function obviousArticle(articles: WikiArticle[], name: string): WikiArticle | null {
  const first = articles[0];
  const norm = (s: string) => s.trim().toLocaleLowerCase();
  return first && first.byName && first.nearby && norm(first.title) === norm(name) ? first : null;
}
