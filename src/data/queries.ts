import { QueryCache, QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { AuthError, type ApiClient } from '@/api/client';
import { isNotFound } from '@/api/errors';
import type { Collection } from '@/api/schemas';
import { useClient } from '@/auth/session';

import { applyPending, getOutbox, realIdFor, subscribeOutbox } from './outbox';
import { queryKeys } from './queryKeys';
import { buildCollectionView } from './selectors';

export function createQueryClient(onAuthError: () => void): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        if (error instanceof AuthError) onAuthError();
      },
    }),
    defaultOptions: {
      queries: {
        retry: (count, error) => !(error instanceof AuthError) && count < 2,
        staleTime: 5 * 60 * 1000,
        // Keep data for the persisted cache: offline is the normal case on trains.
        gcTime: Infinity,
        networkMode: 'offlineFirst',
      },
    },
  });
}

export { queryKeys };

/** Shared definitions keep tab reads and background warming on identical cache entries. */
export function mainQueryOptions(client: ApiClient) {
  return {
    collections: queryOptions({ queryKey: queryKeys.collections, queryFn: () => client.listCollections() }),
    locations: queryOptions({ queryKey: queryKeys.locations, queryFn: () => client.listLocations() }),
    invites: queryOptions({ queryKey: queryKeys.invites, queryFn: () => client.listInvites(), retry: false }),
    archived: queryOptions({ queryKey: queryKeys.archived, queryFn: () => client.archivedCollections() }),
    stats: queryOptions({ queryKey: queryKeys.world.stats, queryFn: () => client.world.stats() }),
    pins: queryOptions({ queryKey: queryKeys.world.pins, queryFn: () => client.world.pins() }),
    countries: queryOptions({ queryKey: queryKeys.world.countries, queryFn: () => client.world.countries() }),
  };
}

/**
 * The server's API generation and version (`src/api/generation.ts`), for features only newer servers have. Kept
 * with the offline copy; legacy until known.
 */
export function useServerInfo() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.serverInfo(client.baseUrl), queryFn: () => client.serverInfo() });
}

/**
 * v0.14, owner only: guest links, visibility and story settings of a collection. Online only and never persisted:
 * guest tokens open the collection without an account.
 */
export function useSharing(collectionId: string, enabled: boolean) {
  const client = useClient();
  return useQuery({
    queryKey: queryKeys.sharing(collectionId),
    queryFn: () => client.sharing(collectionId),
    enabled,
    meta: { persist: false },
  });
}

/**
 * v0.14: the plan's comments. Kept with the offline copy like other reads, so they can be read without a connection;
 * posting needs one.
 */
export function useComments(collectionId: string, enabled: boolean) {
  const client = useClient();
  return useQuery({
    queryKey: queryKeys.comments(collectionId),
    queryFn: () => client.comments(collectionId),
    enabled,
  });
}

/** v0.14: what changed in a collection, for its owner and editors. */
export function useActivityFeed(collectionId: string, enabled: boolean) {
  const client = useClient();
  return useQuery({
    queryKey: queryKeys.activity(collectionId),
    queryFn: () => client.activity(collectionId),
    enabled,
  });
}

/** v0.14: new comments in the user's collections; refreshed when the app comes back to the foreground. */
export function useInbox() {
  const client = useClient();
  const current = useCurrentApi();
  return useQuery({ queryKey: queryKeys.inbox, queryFn: () => client.inbox(), enabled: current });
}

/** The server has the v0.14 API (roles, the motorcycle type, …). False until known. */
export function useCurrentApi(): boolean {
  return useServerInfo().data?.generation === 'current';
}

export function useCollections() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).collections);
}

export function collectionQueryOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: queryKeys.collection(id),
    queryFn: () => client.getCollection(id),
    // A missing collection stays missing. Other reads still retry twice.
    retry: (count, error) => !(error instanceof AuthError) && !isNotFound(error) && count < 2,
  });
}

/**
 * The offline copy of one collection: as the server last sent it, without waiting edits. For what is synced
 * from the server (its photos and files); screens use `useCollection`.
 */
export function useOfflineCopy(id: string) {
  const client = useClient();
  return useQuery({ ...collectionQueryOptions(client, id), enabled: !!id });
}

/**
 * One collection, with the edits still waiting for the server laid over it (ADR 0016): the screens show the
 * collection as it will be, online or not.
 */
export function useCollection(id: string) {
  const client = useClient();
  const pending = useSyncExternalStore(subscribeOutbox, getOutbox);
  const mine = useMemo(() => pending.filter((op) => op.collectionId === id), [pending, id]);
  const select = useCallback((c: Collection) => (mine.length ? applyPending(c, mine) : c), [mine]);
  return useQuery({ ...collectionQueryOptions(client, id), enabled: !!id, select });
}

const ITEM_LISTS = {
  location: 'locations',
  lodging: 'lodging',
  transportation: 'transportations',
  note: 'notes',
  checklist: 'checklists',
} as const;
type ItemKind = keyof typeof ITEM_LISTS;
type ItemOf<K extends ItemKind> = Collection[(typeof ITEM_LISTS)[K]][number];

/**
 * One item of the collection by the id a screen was opened with. Something created offline is opened with a
 * temporary id; once it is sent it has the server's, and this still finds it (the screen keeps working).
 */
export function findItem<K extends ItemKind>(
  collection: Collection,
  kind: K,
  id: string | null | undefined,
): ItemOf<K> | undefined {
  if (!id) return undefined;
  const real = realIdFor(id);
  return (collection[ITEM_LISTS[kind]] as ItemOf<K>[]).find((x) => x.id === real);
}

/** The collection resolved into days, lodgings and map data. */
export function useCollectionView(id: string) {
  const query = useCollection(id);
  const view = useMemo(() => (query.data ? buildCollectionView(query.data) : null), [query.data]);
  return { ...query, view };
}

export function useUser() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.user, queryFn: () => client.getUser() });
}

/** Pending invites to other users' collections. Online only; never an error screen. */
export function useInvites() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).invites);
}

/** The user's location categories (for the location form). */
export function useCategories() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.categories, queryFn: () => client.listCategories() });
}

/** Users that can be invited (public profiles). Only loaded when `enabled`. */
export function usePublicUsers(enabled: boolean) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.users, queryFn: () => client.listUsers(), enabled, retry: false });
}

/** A public profile; kept like the other screens so it opens offline once seen. */
export function useProfile(username: string) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.profile(username), queryFn: () => client.profile(username) });
}

export function useProfileStats(username: string) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.profileStats(username), queryFn: () => client.profileStats(username) });
}

/*
 * World travel. Persisted like the collections, so the screens open offline with the last data.
 * Stats and country counts change when regions are marked, so `useRegionEdits` invalidates the whole `world` key.
 */

export function useWorldStats() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).stats);
}

export function usePins() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).pins);
}

export function useCountries() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).countries);
}

export function useRegions(code: string) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.world.regions(code), queryFn: () => client.world.regions(code) });
}

export function useRegionVisits(code: string) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.world.regionVisits(code), queryFn: () => client.world.regionVisits(code) });
}

export function useCities(regionId: string) {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.world.cities(regionId), queryFn: () => client.world.cities(regionId) });
}

export function useCityVisits(regionId: string) {
  const client = useClient();
  return useQuery({
    queryKey: queryKeys.world.cityVisits(regionId),
    queryFn: () => client.world.cityVisits(regionId),
  });
}

/** Categories with usage counts, for the categories screen. */
export function useCategoriesWithCount() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.categoriesWithCount, queryFn: () => client.categoriesWithCount() });
}

export function useArchivedCollections() {
  const client = useClient();
  return useQuery(mainQueryOptions(client).archived);
}

export function useCalendar() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.calendar, queryFn: () => client.calendar() });
}

export function useIntegrations() {
  const client = useClient();
  return useQuery({ queryKey: queryKeys.integrations, queryFn: () => client.integrations() });
}
