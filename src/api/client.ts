import { z } from 'zod';

import { lenientArray, reportSchemaError } from './compat';
import { apiGeneration, recheckServerInfo, serverInfo } from './generation';
import { keyedFetch } from './http';
import { CLIENT_IDS, CONDITIONAL_WRITES, isUuid } from './sync';
import { nativeUpload, type MultipartUpload } from './upload';
import { tr } from '@/i18n';
import { dayKey, keyDate, keyIndex, type DayKey } from '@/data/dayKey';

import {
  attachmentSchema,
  apiKeySchema,
  backupRestoreSchema,
  calendarEventSchema,
  categorySchema,
  categoryWithCountSchema,
  checklistSchema,
  inviteSchema,
  lodgingSchema,
  placeResultSchema,
  publicUserSchema,
  publicProfileSchema,
  activitySchema,
  trailSchema,
  statsSchema,
  recommendationsSchema,
  duplicateMatchSchema,
  wikipediaPageSchema,
  webImageSchema,
  importedImagesSchema,
  reverseGeocodeSchema,
  transportationSchema,
  collectionSummarySchema,
  countrySchema,
  dashboardSchema,
  imageSchema,
  immichAlbumSchema,
  immichAssetSchema,
  integrationsSchema,
  integrationSettingsSchema,
  endurainConnectSchema,
  itineraryDaySchema,
  itineraryItemSchema,
  locationSchema,
  noteSchema,
  paginatedSchema,
  pinSchema,
  regionSchema,
  collectionSchema,
  sharingSchema,
  activityAnalysisSchema,
  jobSchema,
  commentSchema,
  commentThreadSchema,
  inboxSchema,
  activityEventSchema,
  userSchema,
  visitSchema,
  visitedRegionSchema,
  citySchema,
  visitedCitySchema,
  markedFromLocationsSchema,
  type CollectionSummary,
  type Collection,
  type User,
} from './schemas';

/** v0.14 collaborator roles: an editor changes the collection's items, a viewer only reads them. */
export type CollaboratorRole = 'editor' | 'viewer';
export type NoteInput = {
  name: string;
  content: string;
  date: string | null;
  links: string[];
  is_public?: boolean;
  /** v0.14: left out of the published story. */
  is_private?: boolean;
};
/**
 * v0.14 collection PDF: a trip becomes a Trip Book, a folder a Field Guide. `paper` defaults to the account's units,
 * `journal` (space to write) to on for folders and off for trips.
 */
export type PdfOptions = { paper?: 'a4' | 'letter'; photos?: boolean; journal?: boolean };
/** v0.14: who reads a collection's published story. */
export type StoryVisibility = 'private' | 'signed_in' | 'unlisted' | 'public';
/** v0.14: the parts of the plan a story reader may see. */
export const STORY_GROUPS = [
  'place_details',
  'costs',
  'reservations',
  'attachments',
  'lodging_address',
  'coordinates',
  'gpx',
  'note_text',
  'checklist_text',
] as const;
export type StoryGroup = (typeof STORY_GROUPS)[number];
/** A local file for a multipart upload (`upload.ts`). */
export type UploadFile = { uri: string; name: string; type: string };
/** Objects images and attachments can hang on. */
export type MediaOwnerKind = 'location' | 'lodging' | 'transportation';

export type VisitInput = { start_date: string; end_date: string; timezone: string; notes: string };
/** `POST /api/locations/quick-add`, `/api/lodging/quick-add`: a place in one call (photos imported by the server). */
export type QuickAddInput = {
  name: string;
  latitude: number;
  longitude: number;
  collection_id: string;
  location?: string | null;
  description?: string | null;
  link?: string | null;
  rating?: number | null;
  /** Place types; become tags (locations) or the lodging type. */
  types?: string[];
  /** Up to 5 public image URLs. */
  photos?: string[];
  /** Also puts it on this day's plan. */
  itinerary_date?: string;
};
export type TrailInput = { name: string; link?: string | null };
/** Durations as `HH:MM:SS`, distance and elevation in metres. */
export type ActivityInput = {
  name: string;
  sport_type: string;
  distance?: number | null;
  moving_time?: string | null;
  elevation_gain?: number | null;
  start_date?: string | null;
};
/** `tourism`, `food`, `lodging` everywhere; v0.14 also `attractions` (= tourism), `culture`, `nature`, `nightlife`, `activities`. */
export type RecommendationCategory =
  'tourism' | 'food' | 'lodging' | 'attractions' | 'culture' | 'nature' | 'nightlife' | 'activities';
export type CategoryInput = { name: string; display_name: string; icon?: string };
export type LocationInput = {
  name: string;
  description?: string | null;
  link?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Replaces the whole list. */
  tags?: string[];
  /** Readable on the website without an account. */
  is_public?: boolean;
  /** Replaces the whole set of collections the location is in. */
  collections?: string[];
  price?: string | null;
  price_currency?: string | null;
  /** Matched by name among the user's categories, created if missing. Only the location's owner can change it. */
  category?: CategoryInput;
};
export type LodgingInput = {
  name: string;
  type?: string | null;
  description?: string | null;
  link?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  timezone?: string | null;
  reservation_number?: string | null;
  price?: string | null;
  price_currency?: string | null;
  /** 1–5, `null` clears. */
  rating?: number | null;
  /** Readable on the website without an account. */
  is_public?: boolean;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};
export type TransportationInput = {
  name: string;
  type: string;
  description?: string | null;
  link?: string | null;
  date?: string | null;
  end_date?: string | null;
  start_timezone?: string | null;
  end_timezone?: string | null;
  from_location?: string | null;
  to_location?: string | null;
  start_code?: string | null;
  end_code?: string | null;
  flight_number?: string | null;
  price?: string | null;
  price_currency?: string | null;
  /** 1–5, `null` clears. */
  rating?: number | null;
  /** Readable on the website without an account. */
  is_public?: boolean;
  origin_latitude?: number | null;
  origin_longitude?: number | null;
  destination_latitude?: number | null;
  destination_longitude?: number | null;
};
export type CollectionInput = {
  name: string;
  description?: string | null;
  /** Null only for a v0.14 folder. */
  start_date: string | null;
  end_date: string | null;
  link?: string | null;
  /** v0.14: `folder` groups places without days or dates. */
  type?: 'trip' | 'folder';
};

export type ChecklistInput = {
  name?: string;
  items: { name: string; is_checked: boolean }[];
};

/** First human-readable message from a DRF / allauth error body. */
export function serverMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.error === 'string') return b.error;
  if (typeof b.detail === 'string') return b.detail;
  if (typeof b.message === 'string') return b.message;
  if (Array.isArray(b.errors) && b.errors[0] && typeof b.errors[0].message === 'string') return b.errors[0].message;
  for (const v of Object.values(b)) {
    if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  }
  return null;
}

const collectionPageSchema = paginatedSchema(collectionSummarySchema);
type CollectionPage = z.output<typeof collectionPageSchema>;

/** `next` links carry the server's own origin (which may differ from ours behind the proxy); keep the path. */
export function pathOf(url: string): string {
  return url.replace(/^https?:\/\/[^/]+/, '');
}

/** Shown name and emoji of an existing category (`PATCH /api/categories/{id}`). */
export type CategoryEdit = { display_name: string; icon: string };

const immichPageSchema = paginatedSchema(immichAssetSchema);

export type Credentials = { serverUrl: string; apiKey: string };

/** The key is missing, revoked or rejected. The app should go back to login. */
export class AuthError extends Error {
  constructor(message = 'Nicht angemeldet') {
    super(message);
    this.name = 'AuthError';
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * v0.14 refused a write sent with `If-Match`: the record changed since that version. `current` is the record as the
 * server has it now (`412 precondition_failed`).
 */
export class PreconditionFailedError extends ApiError {
  constructor(
    path: string,
    readonly current: Record<string, unknown> | null,
  ) {
    super(`HTTP 412 (${path})`, 412, path);
    this.name = 'PreconditionFailedError';
  }
}

/**
 * Options for writes on v0.14 (`src/api/sync.ts`): `ifMatch`, the tag of the version the change is based on (ignored
 * by servers without conditional writes); `id`, a client-chosen UUID for a new record (only sent where the server
 * takes it).
 */
export type WriteOptions = { ifMatch?: string | null; id?: string };

export class SchemaError extends Error {
  constructor(
    readonly path: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(tr('client.unexpectedResponseFromPath', { path }));
    this.name = 'SchemaError';
  }
}

/** `https://host/` → `https://host` */
export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** A 404 from the generate endpoints means "nothing found", not an error. */
function notFoundAsNull(e: unknown): null {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
}

/** The SvelteKit proxy 308-redirects `/api/x/` → `/api/x`; call the final form directly. */
export function normalizePath(path: string): string {
  const [p, query] = path.split('?');
  const clean = '/' + p.replace(/^\/+/, '').replace(/\/+$/, '');
  return query ? `${clean}?${query}` : clean;
}

export function authHeaders(apiKey: string): Record<string, string> {
  return { 'X-API-Key': apiKey };
}

function originOf(url: string): string | null {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(url.trim());
  return m ? m[1].toLowerCase() : null;
}

type MediaSource = { url: string; headers?: Record<string, string> };

/** Parent domains whose subdomains usually belong to different people (shared hosting, dynamic DNS, tunnels). */
const SHARED_PARENTS = new Set([
  'github.io',
  'gitlab.io',
  'pages.dev',
  'workers.dev',
  'netlify.app',
  'vercel.app',
  'herokuapp.com',
  'onrender.com',
  'fly.dev',
  'railway.app',
  'web.app',
  'firebaseapp.com',
  'azurewebsites.net',
  'cloudfront.net',
  'amazonaws.com',
  'trycloudflare.com',
  'ngrok.io',
  'ngrok.app',
  'ngrok-free.app',
  'loca.lt',
  'ts.net',
  'duckdns.org',
  'ddns.net',
  'no-ip.org',
  'no-ip.biz',
  'hopto.org',
  'zapto.org',
  'sytes.net',
  'dynu.net',
  'freedns.org',
  'mooo.com',
  'afraid.org',
  'dyndns.org',
  'myfritz.net',
  'synology.me',
  'myqnapcloud.com',
  'tplinkdns.com',
  'eu.org',
]);

/** `https://demoapi.example.org` → `example.org`; null when the parent could be a public suffix. */
function ownedParent(origin: string): string | null {
  const host = origin.replace(/^https:\/\//, '');
  if (host.includes(':') || /^[\d.]+$/.test(host)) return null;
  const labels = host.split('.');
  if (labels.length < 3) return null;
  const parent = labels.slice(1).join('.');
  const [second, tld] = labels.slice(-2);
  // Two-label public suffixes like co.uk, com.au, ne.jp.
  if (labels.length === 3 && tld.length === 2 && second.length <= 3) return null;
  return SHARED_PARENTS.has(parent) ? null : parent;
}

/** Both HTTPS, and subdomains of the same domain (`demo.example.org` and `demoapi.example.org`). */
function isSiblingHost(origin: string, server: string): boolean {
  if (!origin.startsWith('https://')) return false;
  const parent = ownedParent(server);
  return parent != null && parent === ownedParent(origin);
}

/**
 * Where to load a media URL from the server's data, and whether it gets the key. The key only goes over HTTPS: to
 * the signed-in server, and as `fallback` to a sibling host of it. Media URLs carry the server's `PUBLIC_URL`, which
 * may differ from the address the user signed in with; `/media` and `/api` paths on another host are loaded from the
 * signed-in server first. Some servers only serve media on that other host (the public demo: API and media on
 * `demoapi.…`, its web app on `demo.…` answers `/media` with 404), so an HTTPS original comes back as `fallback`:
 * with the key when it is a subdomain of the server's own domain (not a shared-hosting or dynamic-DNS domain),
 * else without it. Anything else is loaded without the key.
 */
export function mediaRequest(url: string, credentials: Credentials | null): MediaSource & { fallback?: MediaSource } {
  if (!credentials) return { url };
  const base = normalizeServerUrl(credentials.serverUrl);
  const server = originOf(base);
  if (!server?.startsWith('https://')) return { url };
  const origin = originOf(url);
  if (origin === server) return { url, headers: authHeaders(credentials.apiKey) };
  const path = origin ? url.trim().slice(origin.length) : null;
  if (origin && path && /^\/(media|api)\//.test(path)) {
    const request = { url: base + path, headers: authHeaders(credentials.apiKey) };
    if (!origin.startsWith('https://')) return request;
    const original = url.trim();
    const fallback = isSiblingHost(origin, server) ? { url: original, headers: request.headers } : { url: original };
    return { ...request, fallback };
  }
  return { url };
}

/**
 * AdventureLog signals "not logged in" two ways:
 * 401 {"detail": "Authentication credentials were not provided."} and
 * 400 {"error": "User is not authenticated"}; invalid keys give 401/403.
 * For writes a 403 means "not allowed" (a collaborator editing the collection itself) or the proxy rejecting a form
 * post, never a bad key (that is 401 `Invalid or expired API key.`): pass `forbiddenIsAuth: false`.
 */
export function isAuthFailure(status: number, body: unknown, { forbiddenIsAuth = true } = {}): boolean {
  if (status === 401 || (forbiddenIsAuth && status === 403)) return true;
  if (status === 400 && body && typeof body === 'object') {
    const msg = String((body as Record<string, unknown>).error ?? (body as Record<string, unknown>).detail ?? '');
    return /not authenticated/i.test(msg);
  }
  return false;
}

export function createClient(
  { serverUrl, apiKey }: Credentials,
  fetchImpl: typeof fetch = keyedFetch,
  uploadImpl: MultipartUpload = nativeUpload,
) {
  const base = normalizeServerUrl(serverUrl);

  async function get<T extends z.ZodType>(path: string, schema: T): Promise<z.output<T>> {
    const p = normalizePath(path);
    const res = await fetchImpl(base + p, {
      headers: { Accept: 'application/json', ...authHeaders(apiKey) },
    });
    const body: unknown = await res.json().catch(() => null);
    if (isAuthFailure(res.status, body)) throw new AuthError();
    // The server may have been upgraded (or downgraded) since the app asked: check again next time.
    if (res.status === 404) recheckServerInfo(base);
    if (!res.ok) throw new ApiError(`HTTP ${res.status} (${p})`, res.status, p);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      reportSchemaError(p, parsed.error.issues);
      throw new SchemaError(p, parsed.error.issues);
    }
    return parsed.data;
  }

  /** Writes. API-key requests skip CSRF on the server (`DisableCSRFForAPIKeyMiddleware`). */
  function send<T extends z.ZodType>(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body: unknown,
    schema: T,
    headers?: Record<string, string>,
  ): Promise<z.output<T>>;
  function send(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    schema?: undefined,
    headers?: Record<string, string>,
  ): Promise<null>;
  async function send<T extends z.ZodType>(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    schema?: T,
    headers?: Record<string, string>,
  ): Promise<z.output<T> | null> {
    const p = normalizePath(path);
    const res = await fetchImpl(base + p, {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers, ...authHeaders(apiKey) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
    if (isAuthFailure(res.status, data, { forbiddenIsAuth: false })) throw new AuthError();
    if (res.status === 404) recheckServerInfo(base);
    if (res.status === 412) {
      const current = data && typeof data === 'object' ? (data as { current?: unknown }).current : null;
      throw new PreconditionFailedError(
        p,
        current && typeof current === 'object' ? (current as Record<string, unknown>) : null,
      );
    }
    if (!res.ok) throw new ApiError(serverMessage(data) ?? `HTTP ${res.status} (${p})`, res.status, p);
    if (!schema) return null;
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      reportSchemaError(p, parsed.error.issues);
      throw new SchemaError(p, parsed.error.issues);
    }
    return parsed.data;
  }

  /**
   * Multipart writes, through the native upload (see `upload.ts`). The SvelteKit proxy in front of the API rejects
   * form posts without a same-origin `Origin` header (403 "Cross-site POST form submissions are forbidden"), so it
   * is set explicitly.
   */
  async function upload<T extends z.ZodType>(
    path: string,
    fields: Record<string, string>,
    fileField: string,
    file: UploadFile,
    schema: T,
    method: 'POST' | 'PATCH' = 'POST',
  ): Promise<z.output<T>> {
    const p = normalizePath(path);
    const res = await uploadImpl(base + p, {
      file,
      fieldName: fileField,
      fields,
      headers: { Accept: 'application/json', Origin: base, ...authHeaders(apiKey) },
      method,
    });
    let data: unknown = null;
    try {
      data = JSON.parse(res.body);
    } catch {
      // An HTML error page from a proxy: the status says enough.
    }
    if (isAuthFailure(res.status, data, { forbiddenIsAuth: false })) throw new AuthError();
    if (res.status < 200 || res.status >= 300)
      throw new ApiError(serverMessage(data) ?? `HTTP ${res.status} (${p})`, res.status, p);
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      reportSchemaError(p, parsed.error.issues);
      throw new SchemaError(p, parsed.error.issues);
    }
    return parsed.data;
  }

  const id = encodeURIComponent;
  /** Form fields of a multipart write: filled ones only, as text. */
  const formFields = (fields: object): Record<string, string> => {
    const form: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) if (v != null && v !== '') form[k] = String(v);
    return form;
  };

  /** v0.14.0 and later (`current`) or older (`legacy`); see `generation.ts`. */
  const isCurrent = async () => (await apiGeneration(base, fetchImpl)) === 'current';
  /** Whether the server reports `capability` in `/api/server-info` (v0.14+). */
  const can = async (capability: string) => (await serverInfo(base, fetchImpl)).capabilities.includes(capability);
  /** `If-Match` when asked for and the server compares it. */
  const conditional = async (o?: WriteOptions) =>
    o?.ifMatch && (await can(CONDITIONAL_WRITES)) ? { 'If-Match': o.ifMatch } : undefined;
  /** The body with the client-chosen `id` when asked for and the server takes it. */
  const withId = async <B extends object>(body: B, o?: WriteOptions): Promise<B> =>
    o?.id && isUuid(o.id) && (await can(CLIENT_IDS)) ? { ...body, id: o.id } : body;
  /** The same endpoint on a legacy and on a current server. */
  const route = async (legacy: string, current: string) => ((await isCurrent()) ? current : legacy);

  /** Every page of a paginated list. */
  async function allPages<T extends z.ZodType>(first: string, item: T): Promise<z.output<T>[]> {
    const out: z.output<T>[] = [];
    let next: string | null | undefined = first;
    while (next) {
      const page: { results: z.output<T>[]; next?: string | null } = await get(pathOf(next), paginatedSchema(item));
      out.push(...page.results);
      next = page.next;
    }
    return out;
  }

  /** v0.14: the days of a collection's plan (`index` 1 = first day). */
  const dayList = z.union([
    z.array(itineraryDaySchema),
    paginatedSchema(itineraryDaySchema).transform((p) => p.results),
  ]);
  const listDays = (collectionId: string) => get(`/api/collections/${id(collectionId)}/days`, dayList);

  /** Keys are a list on some servers and a page on others. */
  const apiKeyList = z.union([z.array(apiKeySchema), paginatedSchema(apiKeySchema).transform((p) => p.results)]);
  const listOwnKeys = async () => get(await route('/auth/api-keys', '/api/account/api-keys'), apiKeyList);

  return {
    baseUrl: base,
    /** Version and capabilities when the server reports them (v0.14.0+). */
    serverInfo: () => serverInfo(base, fetchImpl),
    /** Whether the server reports this capability (`sync.ts`); false on v0.13. */
    can,
    /**
     * Paths of server-made files (`serverFile` downloads them with the key): the day plan as PDF, the collection as
     * ZIP and the calendar as `.ics`.
     */
    filePath: async (kind: 'collectionPdf' | 'collectionZip' | 'calendarIcs', collectionId = '') => {
      const c = id(collectionId);
      if (kind === 'calendarIcs') return route('/api/ics-calendar/generate', '/api/calendar/ics');
      if (kind === 'collectionPdf') return route(`/api/collections/${c}/export-pdf`, `/api/collections/${c}/pdf`);
      return route(`/api/collections/${c}/export`, `/api/collections/${c}/archive`);
    },
    edit: {
      saveIntegration: async (
        kind: 'immich' | 'wanderer',
        integrationId: string | null,
        input: { server_url: string; api_key?: string; copy_locally?: boolean },
      ) => {
        // v0.14: one integration per user at `/api/integrations/{kind}`, updated with PATCH.
        if (await isCurrent())
          return send(integrationId ? 'PATCH' : 'POST', `/api/integrations/${kind}`, input, integrationSettingsSchema);
        return send(
          integrationId ? 'PUT' : 'POST',
          `/api/integrations/${kind}${integrationId ? `/${id(integrationId)}` : ''}`,
          input,
          integrationSettingsSchema,
        );
      },
      disconnectIntegration: async (kind: 'immich' | 'wanderer' | 'endurain' | 'strava', integrationId?: string) => {
        if (await isCurrent()) return send('DELETE', `/api/integrations/${kind}`);
        if (kind === 'immich') {
          if (!integrationId) throw new Error('Missing integration id');
          return send('DELETE', `/api/integrations/immich/${id(integrationId)}`);
        }
        return send('POST', `/api/integrations/${kind}/disable`);
      },
      connectEndurain: (server_url: string, username: string, password: string) =>
        send('POST', '/api/integrations/endurain/connect', { server_url, username, password }, endurainConnectSchema),
      confirmEndurainMfa: (mfa_token: string, mfa_code: string) =>
        send('POST', '/api/integrations/endurain/mfa', { mfa_token, mfa_code }, integrationSettingsSchema),
      completeStrava: async (code: string) => {
        const path = '/api/integrations/strava/callback';
        const res = await fetchImpl(`${base}${path}?code=${encodeURIComponent(code)}`, {
          headers: { Accept: 'application/json', ...authHeaders(apiKey) },
          redirect: 'manual',
        });
        if (res.status === 401 || res.status === 403) throw new AuthError();
        if (!res.ok && res.status !== 302) throw new ApiError(tr('common.couldNotConnectStrava'), res.status, path);
        // The pinned server redirects to its settings page after exchanging the code. Verify with the API.
        const status = await get('/api/integrations', integrationsSchema);
        if (!status.strava?.user) throw new ApiError(tr('common.couldNotConnectStrava'), 400, path);
        return true;
      },
      updateAccount: async (
        input: Partial<
          Pick<
            User,
            | 'username'
            | 'first_name'
            | 'last_name'
            | 'public_profile'
            | 'profile_visibility'
            | 'measurement_system'
            | 'default_currency'
            | 'date_format'
          >
        >,
      ) => send('PATCH', await route('/auth/update-user', '/api/account'), input, userSchema),
      createApiKey: async (name: string) =>
        send(
          'POST',
          await route('/auth/api-keys', '/api/account/api-keys'),
          { name },
          apiKeySchema.extend({ key: z.string() }),
        ),
      deleteApiKey: async (keyId: string) =>
        send('DELETE', await route(`/auth/api-keys/${id(keyId)}`, `/api/account/api-keys/${id(keyId)}`)),
      deleteAccount: async (confirmation: string, password: string) =>
        (await isCurrent())
          ? send('DELETE', '/api/account', { confirmation, password })
          : send('POST', '/auth/delete-account', { confirmation, password }),
      /**
       * Restores an account ZIP from "Alle Kontodaten exportieren". The server first **deletes all of the account's
       * data** (collections, locations, categories, visited regions, …) and then imports the backup in one
       * transaction; every object gets a new id. Answers 200 with counts per kind.
       */
      restoreBackup: (file: UploadFile) =>
        upload('/api/backup/import', { confirm: 'yes' }, 'file', file, backupRestoreSchema),
      createNote: async (n: NoteInput & { collection: string }, o?: WriteOptions) =>
        send('POST', '/api/notes', await withId(n, o), noteSchema),
      /** Keep the collection explicit: the server treats omission as removal for collaborators. */
      updateNote: async (noteId: string, n: Partial<NoteInput> & { collection: string }, o?: WriteOptions) =>
        send('PATCH', `/api/notes/${id(noteId)}`, n, noteSchema, await conditional(o)),
      deleteNote: (noteId: string) => send('DELETE', `/api/notes/${id(noteId)}`),
      createChecklist: async (c: ChecklistInput & { collection: string }, o?: WriteOptions) =>
        send('POST', '/api/checklists', await withId(c, o), checklistSchema),
      /** The server replaces the whole item list (and re-creates the items): always send all of them. */
      updateChecklist: async (checklistId: string, c: ChecklistInput & { collection: string }, o?: WriteOptions) =>
        send('PATCH', `/api/checklists/${id(checklistId)}`, c, checklistSchema, await conditional(o)),
      deleteChecklist: (checklistId: string) => send('DELETE', `/api/checklists/${id(checklistId)}`),
      /**
       * Name and description for a date of the day plan. Legacy servers keep them in an optional record per date;
       * v0.14 has a day for every date of a trip already, so it is looked up by date and updated.
       */
      createDay: async (d: { collection: string; date: DayKey; name: string; description: string }) => {
        if (!(await isCurrent())) return send('POST', '/api/itinerary-days', d, itineraryDaySchema);
        const path = `/api/collections/${id(d.collection)}/days`;
        const day = (await listDays(d.collection)).find((x) => dayKey(x) === d.date);
        if (!day) throw new ApiError(tr('client.dayNotInTrip'), 404, path);
        return send('PATCH', `${path}/${id(day.id)}`, { name: d.name, description: d.description }, itineraryDaySchema);
      },
      updateDay: async (collectionId: string, dayId: string, d: { name: string; description: string }) =>
        send(
          'PATCH',
          await route(`/api/itinerary-days/${id(dayId)}`, `/api/collections/${id(collectionId)}/days/${id(dayId)}`),
          d,
          itineraryDaySchema,
        ),
      /** `content_type` as the model name; the server resolves it. */
      addToItinerary: async (i: {
        collection: string;
        content_type: string;
        object_id: string;
        /** The day's key (`dayKey.ts`): a date, or `day-n` for a day without one (v0.14 only). */
        date: DayKey;
        order: number;
      }) => {
        if (!(await isCurrent())) return send('POST', '/api/itineraries', i, itineraryItemSchema);
        const { collection, ...item } = i;
        const path = `/api/collections/${id(collection)}/itinerary-items`;
        // Day-based plans place items by `day_index`.
        const days = await listDays(collection);
        const day = days.find((d) => dayKey(d) === item.date);
        if ((days.length > 0 || keyIndex(item.date) != null) && !day)
          throw new ApiError(tr('client.dayNotInTrip'), 404, path);
        return send(
          'POST',
          path,
          { ...item, date: keyDate(item.date), day_index: day?.index ?? undefined },
          itineraryItemSchema,
        );
      },
      /** Moves and reorders in one call; `date` may change. */
      reorderItinerary: async (collectionId: string, items: { id: string; date: DayKey; order: number }[]) => {
        if (!(await isCurrent()))
          return send('POST', '/api/itineraries/reorder', { items }, z.array(itineraryItemSchema));
        // Day-based plans place items by `day_index` and ignore `date`.
        const path = `/api/collections/${id(collectionId)}/itinerary/reorder`;
        const index = new Map((await listDays(collectionId)).map((d) => [dayKey(d), d.index]));
        const entries = items.map((i) => {
          const day_index = index.get(i.date);
          if ((index.size > 0 || keyIndex(i.date) != null) && day_index == null)
            throw new ApiError(tr('client.dayNotInTrip'), 404, path);
          return { ...i, date: keyDate(i.date), day_index };
        });
        const result = await send(
          'POST',
          path,
          { items: entries },
          z.object({ items: z.array(itineraryItemSchema).default([]) }),
        );
        return result.items;
      },
      /**
       * Fills an empty day plan from the objects' own dates (visits per day, lodging on check-in, transportation on
       * departure, dated notes and checklists). 400 when the plan isn't empty or nothing is dated.
       */
      autoGenerateItinerary: async (collectionId: string) => {
        const result = z.object({ items: z.array(itineraryItemSchema).default([]) });
        const request = (await isCurrent())
          ? send('POST', `/api/collections/${id(collectionId)}/itinerary/auto-generate`, {}, result)
          : send('POST', '/api/itineraries/auto-generate', { collection_id: collectionId }, result);
        return request.catch((e) => {
          if (e instanceof ApiError && /no dated records/i.test(e.message))
            throw new ApiError(tr('client.nothingInTripHasDate'), e.status, e.path);
          throw e;
        });
      },
      /** v0.14 day plans: adds a day at `position` (1 = first; later days move up), or at the end. */
      insertDay: (collectionId: string, position: number | null) =>
        send('POST', `/api/collections/${id(collectionId)}/days`, position ? { position } : {}),
      /** v0.14: a copy of the day and its stops right after it. */
      duplicateDay: (collectionId: string, dayId: string) =>
        send('POST', `/api/collections/${id(collectionId)}/days/${id(dayId)}/duplicate`, {}),
      /** v0.14: makes the day number `position`; the days between shift by one. */
      moveDay: (collectionId: string, dayId: string, position: number) =>
        send('POST', `/api/collections/${id(collectionId)}/days/${id(dayId)}/move`, { position }),
      /**
       * v0.14: deletes a day; later days move down. Its stops go to another day (`targetDayId`) or to Ideas
       * (`null`); a day with stops and no destination is refused (`destination_required`).
       */
      deleteDay: (collectionId: string, dayId: string, targetDayId: string | null) => {
        const query = targetDayId ? `destination=day&target_day=${id(targetDayId)}` : 'destination=ideas';
        return send('DELETE', `/api/collections/${id(collectionId)}/days/${id(dayId)}?${query}`);
      },
      /** v0.14: moves a dated trip by `days` (may be negative). Visits already logged stay where they are. */
      shiftTrip: (collectionId: string, days: number) =>
        send('POST', `/api/collections/${id(collectionId)}/itinerary/shift`, { days }),
      /**
       * v0.14: changes a stop in place (optional, local times on its day) or moves it to the trip-wide list
       * (`is_global`) or to Ideas (`day_index: null`). Times on a stay or journey also change its dates.
       */
      updatePlacement: (
        collectionId: string,
        itemId: string,
        p: {
          is_optional?: boolean;
          start_time?: string | null;
          end_time?: string | null;
          is_global?: boolean;
          day_index?: number | null;
          span_end_index?: number | null;
        },
      ) => send('PATCH', `/api/collections/${id(collectionId)}/itinerary-items/${id(itemId)}`, p, itineraryItemSchema),
      /** v0.14: puts a record into the trip-wide list or into Ideas (`is_global` false, no day). */
      placeOffDay: (collectionId: string, contentType: string, objectId: string, isGlobal: boolean) =>
        send(
          'POST',
          `/api/collections/${id(collectionId)}/itinerary-items`,
          { content_type: contentType, object_id: objectId, is_global: isGlobal },
          itineraryItemSchema,
        ),
      /** v0.14: one visit for this stop's day (or the one it already logged). */
      logStop: (collectionId: string, itemId: string) =>
        send('POST', `/api/collections/${id(collectionId)}/itinerary-items/${id(itemId)}/log-visit`, {}),
      /** v0.14: a visit for every non-optional place on the day that has none yet. */
      logDay: (collectionId: string, dayId: string) =>
        send('POST', `/api/collections/${id(collectionId)}/days/${id(dayId)}/log-visit`, {}),
      removeFromItinerary: async (collectionId: string, itemId: string) =>
        send(
          'DELETE',
          await route(
            `/api/itineraries/${id(itemId)}`,
            `/api/collections/${id(collectionId)}/itinerary-items/${id(itemId)}`,
          ),
        ),
      addVisit: async (
        v: { location: string; start_date: string; end_date: string; timezone: string; notes?: string },
        o?: WriteOptions,
      ) => send('POST', '/api/visits', await withId(v, o), visitSchema),
      /** Partial. All-day = start and end at midnight UTC (server rule). */
      updateVisit: async (visitId: string, v: Partial<VisitInput>, o?: WriteOptions) =>
        send('PATCH', `/api/visits/${id(visitId)}`, v, visitSchema, await conditional(o)),
      deleteVisit: (visitId: string) => send('DELETE', `/api/visits/${id(visitId)}`),
      createLocation: async (l: LocationInput & { collection?: string }, o?: WriteOptions) => {
        const { collection, ...rest } = l;
        const body = await withId({ ...rest, collections: collection ? [collection] : [] }, o);
        return send('POST', '/api/locations', body, locationSchema);
      },
      /** Partial. Never send `visits` here: the server would replace all of them. */
      updateLocation: async (locationId: string, l: Partial<LocationInput>, o?: WriteOptions) =>
        send('PATCH', `/api/locations/${id(locationId)}`, l, locationSchema, await conditional(o)),
      createTrail: (locationId: string, t: TrailInput) =>
        send('POST', '/api/trails', { ...t, location: locationId }, trailSchema),
      updateTrail: (trailId: string, t: Partial<TrailInput>) =>
        send('PATCH', `/api/trails/${id(trailId)}`, t, trailSchema),
      deleteTrail: (trailId: string) => send('DELETE', `/api/trails/${id(trailId)}`),
      /**
       * An activity on a visit; with a GPX file it goes up as multipart and the server reads elevation and the
       * start / end points from it.
       */
      createActivity: (visitId: string, a: ActivityInput, gpx?: UploadFile) => {
        const fields = { ...a, visit: visitId };
        if (!gpx) return send('POST', '/api/activities', fields, activitySchema);
        return upload('/api/activities', formFields(fields), 'gpx_file', gpx, activitySchema);
      },
      /**
       * v0.14: an activity on a day of a trip (not on a place), optionally from a recording file (GPX, FIT, TCX, KML,
       * KMZ). The server fills what the fields leave out from the file.
       */
      createDayActivity: (dayId: string, a: ActivityInput, file?: UploadFile) => {
        const fields = { ...a, day: dayId };
        if (!file) return send('POST', '/api/activities', fields, activitySchema);
        return upload('/api/activities', formFields(fields), 'gpx_file', file, activitySchema);
      },
      /** v0.14: a new recording file for an activity; its other fields as given, the rest from the file. */
      replaceActivityFile: (activityId: string, file: UploadFile, a: Partial<ActivityInput> = {}) =>
        upload(`/api/activities/${id(activityId)}`, formFields(a), 'gpx_file', file, activitySchema, 'PATCH'),
      /**
       * v0.14: what a recording file holds (distance, times, elevation, heart rate, sport …), without saving it.
       * 400 for a file that is no track.
       */
      analyzeActivityFile: (file: UploadFile) =>
        upload('/api/activities/analyze', {}, 'file', file, activityAnalysisSchema),
      updateActivity: (activityId: string, a: Partial<ActivityInput>) =>
        send('PATCH', `/api/activities/${id(activityId)}`, a, activitySchema),
      deleteActivity: (activityId: string) => send('DELETE', `/api/activities/${id(activityId)}`),
      /** Likely duplicates among the user's own locations (all collections); read-only despite the POST. */
      checkDuplicates: (l: {
        name: string;
        latitude?: number | null;
        longitude?: number | null;
        location?: string | null;
      }) =>
        send(
          'POST',
          '/api/locations/check-duplicates',
          l,
          z.object({ matches: z.array(duplicateMatchSchema).default([]) }),
        ).then((r) => r?.matches ?? []),
      /** Creates a location from a place; the server looks up the address and imports `photos`. */
      quickAddLocation: (q: QuickAddInput) => send('POST', '/api/locations/quick-add', q, locationSchema),
      /** Creates a lodging from a place, without check-in / check-out. */
      quickAddLodging: async (q: QuickAddInput) =>
        send('POST', await route('/api/lodging/quick-add', '/api/lodgings/quick-add'), q, lodgingSchema),
      /**
       * A copy named "Copy of …" in `collectionId` only, with copies of the photos; no visits or attachments.
       * Anyone with access to the location and the collection may do it.
       */
      duplicateLocation: async (locationId: string, collectionId: string) =>
        send(
          'POST',
          `/api/locations/${id(locationId)}/duplicate`,
          // v0.14 names the field `collection`; older servers `collection_id`.
          (await isCurrent()) ? { collection: collectionId } : { collection_id: collectionId },
          locationSchema,
        ),
      /** v0.14: a copy of a place someone else owns in the user's own account (photos, files, trails; no visits). */
      copyLocationToAccount: (locationId: string) =>
        send('POST', `/api/locations/${id(locationId)}/duplicate`, {}, locationSchema),
      /** Also removes its itinerary items, visits, images and attachments. */
      deleteLocation: (locationId: string) => send('DELETE', `/api/locations/${id(locationId)}`),
      createLodging: async (l: LodgingInput & { collection: string }, o?: WriteOptions) =>
        send('POST', await route('/api/lodging', '/api/lodgings'), await withId(l, o), lodgingSchema),
      updateLodging: async (lodgingId: string, l: Partial<LodgingInput> & { collection: string }, o?: WriteOptions) =>
        send(
          'PATCH',
          await route(`/api/lodging/${id(lodgingId)}`, `/api/lodgings/${id(lodgingId)}`),
          l,
          lodgingSchema,
          await conditional(o),
        ),
      deleteLodging: async (lodgingId: string) =>
        send('DELETE', await route(`/api/lodging/${id(lodgingId)}`, `/api/lodgings/${id(lodgingId)}`)),
      createTransportation: async (t: TransportationInput & { collection: string }, o?: WriteOptions) =>
        send('POST', '/api/transportations', await withId(t, o), transportationSchema),
      updateTransportation: async (
        transportationId: string,
        t: Partial<TransportationInput> & { collection: string },
        o?: WriteOptions,
      ) => send('PATCH', `/api/transportations/${id(transportationId)}`, t, transportationSchema, await conditional(o)),
      deleteTransportation: (transportationId: string) =>
        send('DELETE', `/api/transportations/${id(transportationId)}`),
      createCollection: (c: CollectionInput) => send('POST', '/api/collections', c, collectionSummarySchema),
      /**
       * Owner only. Shrinking the dates deletes itinerary items and itinerary days outside the new range.
       * `is_public` cascades to the collection's items; `is_archived` moves it to `/api/collections/archived`.
       */
      updateCollection: async (
        collectionId: string,
        c: Partial<CollectionInput> & {
          is_archived?: boolean;
          is_public?: boolean;
          primary_image_id?: string | null;
          /** v0.14: replaces `is_public`. */
          visibility?: StoryVisibility;
          story_groups?: Partial<Record<StoryGroup, boolean>>;
        },
        o?: WriteOptions,
      ) => send('PATCH', `/api/collections/${id(collectionId)}`, c, collectionSummarySchema, await conditional(o)),
      deleteCollection: (collectionId: string) => send('DELETE', `/api/collections/${id(collectionId)}`),
      /**
       * A collection from a ZIP made by "Exportieren (ZIP)" (here or on the website), with its locations, lodging,
       * notes and files; a name that exists already gets " (2)".
       */
      importCollection: (file: UploadFile) =>
        upload('/api/collections/import', {}, 'file', file, collectionSummarySchema),
      /**
       * Owner only (others: 403). A private "Copy of …" with copies of the lodging, transportation, notes,
       * checklists and day plan; the locations are linked, not copied, so both collections share them.
       */
      duplicateCollection: (collectionId: string) =>
        send('POST', `/api/collections/${id(collectionId)}/duplicate`, {}, collectionSummarySchema),
      /**
       * Sends an invite; the user has to accept it. Only users with a public profile. v0.14 adds roles; older servers
       * have none, and everyone they share with can edit.
       */
      shareCollection: async (collectionId: string, userUuid: string, role: CollaboratorRole = 'editor') =>
        (await isCurrent())
          ? send('POST', `/api/collections/${id(collectionId)}/invites`, { user: userUuid, role })
          : send('POST', `/api/collections/${id(collectionId)}/share/${id(userUuid)}`),
      /** v0.14 only: changes a collaborator's (or a pending invite's) role. */
      setCollaboratorRole: async (collectionId: string, userUuid: string, role: CollaboratorRole) =>
        send('PATCH', `/api/collections/${id(collectionId)}/members/${id(userUuid)}`, { role }),
      unshareCollection: async (collectionId: string, userUuid: string) =>
        (await isCurrent())
          ? send('DELETE', `/api/collections/${id(collectionId)}/members/${id(userUuid)}`)
          : send('POST', `/api/collections/${id(collectionId)}/unshare/${id(userUuid)}`),
      revokeInvite: async (collectionId: string, userUuid: string) =>
        (await isCurrent())
          ? send('DELETE', `/api/collections/${id(collectionId)}/invites/${id(userUuid)}`)
          : send('POST', `/api/collections/${id(collectionId)}/revoke-invite/${id(userUuid)}`),
      acceptInvite: async (collectionId: string) =>
        send(
          'POST',
          await route(
            `/api/collections/${id(collectionId)}/accept-invite`,
            `/api/collections/${id(collectionId)}/invitation/accept`,
          ),
        ),
      declineInvite: async (collectionId: string) =>
        send(
          'POST',
          await route(
            `/api/collections/${id(collectionId)}/decline-invite`,
            `/api/collections/${id(collectionId)}/invitation/decline`,
          ),
        ),
      /**
       * v0.14, owner only: a link that opens the collection without an account, until `expires_at` or revoked.
       * Refused while the server has public access off. Answers with the sharing settings, the new link among them.
       */
      createGuestLink: (
        collectionId: string,
        link: { role: CollaboratorRole; label?: string; expires_at?: string | null },
      ) => send('POST', `/api/collections/${id(collectionId)}/guest-links`, link, sharingSchema),
      /** v0.14: the link stops working at once and stays listed as revoked. */
      revokeGuestLink: (collectionId: string, linkId: string) =>
        send('DELETE', `/api/collections/${id(collectionId)}/guest-links/${id(linkId)}`),
      /**
       * v0.14: a comment on the plan (members), optionally about a day or an itinerary item, or a reply (one level
       * deep). `@username` mentions a member, who gets an email.
       */
      postComment: (
        collectionId: string,
        c: { body: string; parent?: string | null; day?: string | null; placement?: string | null },
      ) => send('POST', `/api/collections/${id(collectionId)}/comments`, { thread: 'plan', ...c }, commentSchema),
      /** v0.14: only its author edits a comment. */
      updateComment: (commentId: string, body: string) =>
        send('PATCH', `/api/comments/${id(commentId)}`, { body }, commentSchema),
      /** v0.14: its author, the owner and editors delete a comment (with its replies). */
      deleteComment: (commentId: string) => send('DELETE', `/api/comments/${id(commentId)}`),
      /** v0.14: everything in the inbox counts as seen. */
      markInboxSeen: () => send('POST', '/api/comments/inbox/mark-seen', {}),
      /** v0.14: starts making the collection PDF in the background (202 with the job). */
      startPdf: (collectionId: string, options: PdfOptions) =>
        send('POST', `/api/collections/${id(collectionId)}/pdf`, options, jobSchema),
      leaveCollection: (collectionId: string) => send('POST', `/api/collections/${id(collectionId)}/leave`),
      rateLocation: (locationId: string, rating: number | null) =>
        send('PATCH', `/api/locations/${id(locationId)}`, { rating }, locationSchema),
      /**
       * The server downloads up to 10 public image URLs and adds them like uploads. `source` is shown on the website
       * (`wikipedia`, `url`). 400 when none of them could be downloaded.
       */
      importImages: async (kind: MediaOwnerKind, objectId: string, urls: string[], source: 'wikipedia' | 'url') =>
        send(
          'POST',
          await route('/api/images/import_from_urls', '/api/images/import-from-urls'),
          { content_type: kind, object_id: objectId, urls, source },
          importedImagesSchema,
        ),
      /** Comes back as a `.webp` URL and never primary on its own. */
      uploadImage: (kind: MediaOwnerKind, objectId: string, file: UploadFile) =>
        upload('/api/images', { content_type: kind, object_id: objectId }, 'image', file, imageSchema),
      /** Makes it the only primary (cover) image of its object; 400 if it already is. */
      setPrimaryImage: async (imageId: string) =>
        send(
          'POST',
          await route(`/api/images/${id(imageId)}/toggle_primary`, `/api/images/${id(imageId)}/toggle-primary`),
        ),
      deleteImage: (imageId: string) => send('DELETE', `/api/images/${id(imageId)}`),
      uploadAttachment: (kind: MediaOwnerKind, objectId: string, file: UploadFile, name?: string) =>
        upload(
          '/api/attachments',
          { content_type: kind, object_id: objectId, ...(name ? { name } : {}) },
          'file',
          file,
          attachmentSchema,
        ),
      renameAttachment: (attachmentId: string, name: string) =>
        send('PATCH', `/api/attachments/${id(attachmentId)}`, { name }, attachmentSchema),
      deleteAttachment: (attachmentId: string) => send('DELETE', `/api/attachments/${id(attachmentId)}`),
      /** 400 "Region already visited by user." when it already is. */
      markRegionVisited: async (region: string) =>
        send('POST', await route('/api/visitedregion', '/api/visited-regions'), { region }, visitedRegionSchema),
      /** Looked up by the region code (`JP-13`), not by the visit's id. */
      unmarkRegionVisited: async (region: string) =>
        send('DELETE', await route(`/api/visitedregion/${id(region)}`, `/api/visited-regions/${id(region)}`)),
      /** Also marks the city's region visited when it isn't yet. */
      markCityVisited: async (city: string) =>
        send('POST', await route('/api/visitedcity', '/api/visited-cities'), { city }, visitedCitySchema),
      /** Looked up by the city code, not by the visit's id. */
      unmarkCityVisited: async (city: string) =>
        send('DELETE', await route(`/api/visitedcity/${id(city)}`, `/api/visited-cities/${id(city)}`)),
      /**
       * Marks the regions and cities of all the user's visited locations (from the region / city the server stored
       * on each location). Never unmarks anything.
       */
      markRegionsFromLocations: async () =>
        send(
          'POST',
          await route('/api/reverse-geocode/mark_visited_region', '/api/visited-regions/sync'),
          {},
          markedFromLocationsSchema,
        ),
      /** `name` must be unique per user (a duplicate gives a 500); the server lowercases it. */
      createCategory: (c: CategoryEdit & { name: string }) =>
        send('POST', '/api/categories', c, categoryWithCountSchema),
      updateCategory: (categoryId: string, c: CategoryEdit) =>
        send('PATCH', `/api/categories/${id(categoryId)}`, c, categoryWithCountSchema),
      /** Its locations move to "general" (created if missing); "general" itself can't be deleted. */
      deleteCategory: (categoryId: string) => send('DELETE', `/api/categories/${id(categoryId)}`),
      /** Links an Immich photo to a location; the image stays on Immich and is served through the server. */
      addImmichImage: (locationId: string, immichId: string) =>
        send(
          'POST',
          '/api/images',
          { content_type: 'location', object_id: locationId, immich_id: immichId },
          imageSchema,
        ),
    },
    /** v0.14: a background job, polled until it succeeded or failed. */
    job: (jobId: string) => get(`/api/jobs/${id(jobId)}`, jobSchema),
    /** v0.14: the plan's comments (members; 404 for others). */
    comments: (collectionId: string) =>
      get(`/api/collections/${id(collectionId)}/comments?thread=plan`, commentThreadSchema),
    /** v0.14: new comments in the user's collections, with the unread count. */
    inbox: () => get('/api/comments/inbox?limit=50', inboxSchema),
    /** v0.14: what changed in a collection (owner and editors; 403 for viewers). */
    activity: (collectionId: string) =>
      get(`/api/collections/${id(collectionId)}/activity?limit=100`, z.array(activityEventSchema)),
    /** v0.14, owner only: guest links, visibility and story settings. */
    sharing: (collectionId: string) => get(`/api/collections/${id(collectionId)}/sharing`, sharingSchema),
    /** Categories with their usage count (the categories screen). */
    categoriesWithCount: () => get('/api/categories', z.array(categoryWithCountSchema)),
    archivedCollections: async () =>
      (await isCurrent())
        ? allPages('/api/collections?archived=true', collectionSummarySchema)
        : get('/api/collections/archived', lenientArray(collectionSummarySchema, 'collections')),
    calendar: async () =>
      (await get('/api/calendar/events', z.object({ events: z.array(calendarEventSchema) }))).events,
    integrationSettings: (kind: 'immich' | 'wanderer' | 'endurain') =>
      get(`/api/integrations/${kind}`, integrationSettingsSchema).catch(notFoundAsNull),
    stravaAuthorization: () => get('/api/integrations/strava/authorize', z.object({ auth_url: z.string().url() })),
    integrations: () => get('/api/integrations', integrationsSchema),
    /** The Wikipedia summary for a name in `lang` (`de`, `en`); null when Wikipedia has nothing. */
    wikipediaDescription: async (name: string, lang: string) =>
      get(
        `${await route('/api/generate/desc', '/api/places/description')}?name=${encodeURIComponent(name)}&lang=${encodeURIComponent(lang)}`,
        wikipediaPageSchema,
      ).catch(notFoundAsNull),
    /** Up to 8 images of the Wikipedia pages found for a name; empty when there are none. */
    wikipediaImages: async (name: string, lang: string) =>
      get(
        `${await route('/api/generate/img', '/api/places/images')}?name=${encodeURIComponent(name)}&lang=${encodeURIComponent(lang)}`,
        z.object({ images: z.array(webImageSchema).default([]) }),
      )
        .then((r) => r.images)
        .catch((e) => notFoundAsNull(e) ?? []),
    /**
     * Places around a point, best first, within `radius` metres (server caps it at 50 km). Online only, throttled
     * by the server; `category` ∈ `tourism`, `food`, `lodging`. `google` asks Overpass only when Google finds
     * nothing; `both` always waits for Overpass too, which is often slow (see SERVER.md).
     */
    recommendations: async (
      latitude: number,
      longitude: number,
      category: RecommendationCategory,
      sources: 'google' | 'osm' | 'both' = 'osm',
      radius = 5000,
    ) => {
      const path = await route('/api/recommendations/query', '/api/recommendations');
      const r = await get(
        `${path}?lat=${latitude}&lon=${longitude}&category=${category}&radius=${radius}&sources=${sources}`,
        recommendationsSchema,
      );
      // Nothing found because the providers failed is an outage, not an empty area.
      if (r.results.length === 0 && r.warnings?.length) throw new ApiError(r.warnings.join(', '), 503, path);
      return r.results;
    },
    immich: {
      /** Smart search; slow on big libraries. Paginated: pass the `next` URL back as `page`. */
      search: (query: string, page?: string | null) =>
        get(
          page ? pathOf(page) : `/api/integrations/immich/search?query=${encodeURIComponent(query)}`,
          immichPageSchema,
        ),
      albums: () => get('/api/integrations/immich/albums', z.array(immichAlbumSchema)),
      album: (albumId: string, page?: string | null) =>
        get(page ? pathOf(page) : `/api/integrations/immich/albums/${id(albumId)}`, immichPageSchema),
    },
    /** World travel: own endpoints outside the one-request-per-collection rule (docs/adr/0002). */
    world: {
      stats: async () => (await get(await route('/api/stats/dashboard', '/api/dashboard'), dashboardSchema)).stats,
      pins: () => get('/api/locations/pins', z.array(pinSchema)),
      countries: () => get('/api/countries', z.array(countrySchema)),
      regions: async (countryCode: string) =>
        get(
          await route(`/api/${id(countryCode)}/regions`, `/api/countries/${id(countryCode)}/regions`),
          z.array(regionSchema),
        ),
      regionVisits: async (countryCode: string) =>
        get(
          await route(`/api/${id(countryCode)}/visits`, `/api/visited-regions?country=${id(countryCode)}`),
          z.array(visitedRegionSchema),
        ),
      cities: (regionId: string) => get(`/api/regions/${id(regionId)}/cities`, z.array(citySchema)),
      cityVisits: async (regionId: string) =>
        get(
          await route(`/api/regions/${id(regionId)}/cities/visits`, `/api/visited-cities?region=${id(regionId)}`),
          z.array(visitedCitySchema),
        ),
    },
    /** Own collections (incl. those you shared) + collections shared with you, de-duplicated. */
    async listCollections(): Promise<CollectionSummary[]> {
      if (await isCurrent()) {
        const [mine, sharedWithMe] = await Promise.all([
          allPages('/api/collections', collectionSummarySchema),
          allPages('/api/collections?membership=shared', collectionSummarySchema),
        ]);
        const ids = new Set(mine.map((c) => c.id));
        return [...mine, ...sharedWithMe.filter((c) => !ids.has(c.id))];
      }
      const own: CollectionSummary[] = [];
      let next: string | null | undefined = '/api/collections';
      while (next) {
        const page: CollectionPage = await get(
          next.startsWith('http') ? next.slice(base.length) : next,
          collectionPageSchema,
        );
        own.push(...page.results);
        next = page.next;
      }
      const shared = await get('/api/collections/shared', lenientArray(collectionSummarySchema, 'collections'));
      const seen = new Set(own.map((c) => c.id));
      return [...own, ...shared.filter((c) => !seen.has(c.id))];
    },
    /** A public profile (or your own); 404 when it isn't public. */
    profile: async (username: string) =>
      get(await route(`/auth/user/${id(username)}`, `/api/users/${id(username)}`), publicProfileSchema),
    /** The same counts as the dashboard, for a public profile (or your own). */
    profileStats: async (username: string) =>
      get(await route(`/api/stats/counts/${id(username)}`, `/api/users/${id(username)}/stats`), statsSchema),
    /** One location with the ids of all its collections. */
    getLocation(locationId: string) {
      return get(`/api/locations/${id(locationId)}`, locationSchema);
    },
    /** Personal location library, including locations outside collections. Collection screens keep their own read. */
    async listLocations() {
      const locations: z.infer<typeof locationSchema>[] = [];
      let next: string | null | undefined = '/api/locations';
      while (next) {
        const page: { results: z.infer<typeof locationSchema>[]; next?: string | null } = await get(
          pathOf(next),
          paginatedSchema(locationSchema),
        );
        locations.push(...page.results);
        next = page.next;
      }
      return locations;
    },
    /** The whole collection in one request. */
    getCollection(id: string): Promise<Collection> {
      return get(`/api/collections/${encodeURIComponent(id)}`, collectionSchema);
    },
    listCategories() {
      return get('/api/categories', z.array(categorySchema));
    },
    async searchPlaces(query: string) {
      const q = encodeURIComponent(query);
      if (await isCurrent())
        return (await get(`/api/places/search?q=${q}`, z.object({ results: z.array(placeResultSchema) }))).results;
      return get(`/api/reverse-geocode/search?query=${q}`, z.array(placeResultSchema));
    },
    async reverseGeocode(latitude: number, longitude: number) {
      const path = await route('/api/reverse-geocode/reverse_geocode', '/api/places/reverse');
      return get(`${path}?lat=${latitude}&lon=${longitude}`, reverseGeocodeSchema);
    },
    async listInvites() {
      return get(await route('/api/collections/invites', '/api/collections/invitations'), z.array(inviteSchema));
    },
    /** Users with a public profile; the shape is checked leniently until verified with a second account. */
    async listUsers() {
      return get(
        await route('/auth/users', '/api/users'),
        z.union([z.array(publicUserSchema), paginatedSchema(publicUserSchema).transform((p) => p.results)]),
      );
    },
    listApiKeys: listOwnKeys,
    async getUser(): Promise<User> {
      if (await isCurrent()) return (await get('/api/account', z.object({ user: userSchema }))).user;
      return get('/auth/user-metadata', userSchema);
    },
    /** Top-level field names of a collection, for the sign-in compatibility check (`checkServer`). */
    async collectionFields(id: string): Promise<string[]> {
      return Object.keys(await get(`/api/collections/${encodeURIComponent(id)}`, z.record(z.string(), z.unknown())));
    },
    /**
     * Revokes this device's key on the server (best effort). The key itself is never returned by the API,
     * so it is matched by its stored `key_prefix`.
     */
    async revokeOwnKey(): Promise<boolean> {
      const keys = await listOwnKeys();
      const own = keys.find((k) => k.key_prefix && apiKey.startsWith(k.key_prefix));
      if (!own) return false;
      const keyPath = await route('/auth/api-keys', '/api/account/api-keys');
      const res = await fetchImpl(`${base}${keyPath}/${encodeURIComponent(own.id)}`, {
        method: 'DELETE',
        // Without a JSON content type the website's proxy rejects the DELETE as a cross-site form (403).
        headers: { 'Content-Type': 'application/json', ...authHeaders(apiKey) },
      });
      return res.ok;
    },
  };
}

export type ApiClient = ReturnType<typeof createClient>;
