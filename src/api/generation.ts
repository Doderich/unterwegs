/**
 * AdventureLog reorganised its API in v0.14.0: everything moved under `/api/` (allauth headless to `/api/auth/…`,
 * account and keys to `/api/account…`), and several resources were renamed or nested under their collection.
 * Older servers (v0.13.x) keep the old layout. `GET /api/server-info` exists only on v0.14.0 and later, so it tells
 * the two apart; it needs no key. See docs/research/adventurelog-0.14-compat.md.
 */

/** `legacy`: v0.13.x and older. `current`: v0.14.0 and later. */
export type ApiGeneration = 'legacy' | 'current';

export type ServerInfo = {
  generation: ApiGeneration;
  /** `v0.14.0`; null on legacy servers, which don't report it. */
  version: string | null;
  capabilities: string[];
};

const LEGACY: ServerInfo = { generation: 'legacy', version: null, capabilities: [] };

const cache = new Map<string, { info: Promise<ServerInfo>; at: number }>();
/** A 404 makes the app ask again, but not more often than this. */
const RECHECK_AFTER_MS = 60_000;

async function detect(base: string, fetchImpl: typeof fetch): Promise<ServerInfo> {
  const res = await fetchImpl(`${base}/api/server-info`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return LEGACY;
  const body: unknown = await res.json().catch(() => null);
  if (!body || typeof body !== 'object') return LEGACY;
  const { version, capabilities } = body as { version?: unknown; capabilities?: unknown };
  if (typeof version !== 'string') return LEGACY;
  return {
    generation: 'current',
    version,
    capabilities: Array.isArray(capabilities) ? capabilities.filter((c): c is string => typeof c === 'string') : [],
  };
}

/**
 * The server's API generation, asked once per server address and remembered for the app's lifetime. A network
 * failure is not remembered: the next call asks again.
 */
export function serverInfo(base: string, fetchImpl: typeof fetch): Promise<ServerInfo> {
  const cached = cache.get(base);
  if (cached) return cached.info;
  const info = detect(base, fetchImpl);
  const entry = { info, at: Date.now() };
  cache.set(base, entry);
  info.catch(() => {
    if (cache.get(base) === entry) cache.delete(base);
  });
  return info;
}

export async function apiGeneration(base: string, fetchImpl: typeof fetch): Promise<ApiGeneration> {
  return (await serverInfo(base, fetchImpl)).generation;
}

/** After sign-out or a server change: ask again next time. */
export function forgetServerInfo(base?: string): void {
  if (base === undefined) cache.clear();
  else cache.delete(base);
}

/**
 * An endpoint answered 404: the server may have been upgraded while the app was running. Ask again on the next
 * request, unless the answer is less than a minute old (404 is also an ordinary "not found").
 */
export function recheckServerInfo(base: string, now = Date.now()): void {
  const cached = cache.get(base);
  if (cached && now - cached.at >= RECHECK_AFTER_MS) cache.delete(base);
}

/** Where allauth headless and the account endpoints live. */
export function authRoot(generation: ApiGeneration): string {
  return generation === 'current' ? '/api/auth' : '/auth';
}
