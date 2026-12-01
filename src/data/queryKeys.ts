/** Cache keys of every server read; the outbox updates collections under these too. */
export const queryKeys = {
  locations: ['locations'] as const,
  location: (id: string) => ['location', id] as const,
  collections: ['collections'] as const,
  collection: (id: string) => ['collection', id] as const,
  /** v0.14 sharing settings of a collection (owner only; holds guest tokens, never persisted). */
  sharing: (id: string) => ['sharing', id] as const,
  /** v0.14: a collection's plan comments (kept offline like the collection) and its activity feed. */
  comments: (id: string) => ['comments', id] as const,
  activity: (id: string) => ['activity', id] as const,
  /** v0.14: new comments in all the user's collections. */
  inbox: ['inbox'] as const,
  user: ['user'] as const,
  invites: ['invites'] as const,
  categories: ['categories'] as const,
  users: ['users'] as const,
  profile: (username: string) => ['profile', username] as const,
  profileStats: (username: string) => ['profile', username, 'stats'] as const,
  categoriesWithCount: ['categories', 'with-count'] as const,
  archived: ['collections-archived'] as const,
  calendar: ['calendar'] as const,
  integrations: ['integrations'] as const,
  apiKeys: ['account-keys'] as const,
  serverInfo: (base: string) => ['server-info', base] as const,
  world: {
    stats: ['world', 'stats'] as const,
    pins: ['world', 'pins'] as const,
    countries: ['world', 'countries'] as const,
    regions: (code: string) => ['world', 'regions', code] as const,
    regionVisits: (code: string) => ['world', 'region-visits', code] as const,
    cities: (regionId: string) => ['world', 'cities', regionId] as const,
    cityVisits: (regionId: string) => ['world', 'city-visits', regionId] as const,
  },
};
