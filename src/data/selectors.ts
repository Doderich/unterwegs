import type {
  Activity,
  Checklist,
  CollectionSummary,
  Image,
  Location,
  Lodging,
  Note,
  Trail,
  Transportation,
  Collection,
} from '@/api/schemas';
import { transportTitle } from '@/data/transportName';
import { todayFor, collectionPhase, collectionTimeZone } from '@/time/today';
import { departureZone, sleepsThere, stayDates } from '@/time/ownZone';
import { zoneForPlace } from '@/time/placeZone';
import { daysBetween, localDate } from '@/time/tz';

import { compareDayKeys, dayKey, itemDayKey, keyDate, keyIndex, type DayKey } from './dayKey';

/**
 * How a v0.14 stop is placed: `optional` (may be skipped), local `start`/`end` times (`HH:MM`) on its day, and for a
 * stay or journey over several days the number of its last day (`spanEnd`). `loggedVisit`: the visit logged from it.
 */
export type Placement = {
  optional: boolean;
  start: string | null;
  end: string | null;
  spanEnd: number | null;
  loggedVisit: string | null;
};

/** `itineraryId`: the itinerary item behind the entry; null for entries placed by date only (movable only on the website). */
type EntryBase = { key: string; startUtc: string | null; itineraryId: string | null; placement?: Placement };

export type DayEntry =
  | (EntryBase & { kind: 'transportation'; transport: Transportation })
  | (EntryBase & { kind: 'lodging'; lodging: Lodging })
  | (EntryBase & { kind: 'location'; location: Location })
  | (EntryBase & { kind: 'note'; note: Note })
  | (EntryBase & { kind: 'checklist'; checklist: Checklist });

/** Id of the object behind an entry (location, lodging, …). */
export function entryObjectId(e: DayEntry): string {
  switch (e.kind) {
    case 'transportation':
      return e.transport.id;
    case 'lodging':
      return e.lodging.id;
    case 'location':
      return e.location.id;
    case 'note':
      return e.note.id;
    case 'checklist':
      return e.checklist.id;
  }
}

export function entryTitle(e: DayEntry): string {
  switch (e.kind) {
    case 'transportation':
      return transportTitle(e.transport);
    case 'lodging':
      return e.lodging.name;
    case 'location':
      return e.location.name;
    case 'note':
      return e.note.name;
    case 'checklist':
      return e.checklist.name;
  }
}

export type Day = {
  /** Identifies the day in routes and edits: its date, or `day-n` without one (`dayKey.ts`). */
  key: DayKey;
  /** Null for a day of a trip planned by number of days that has no start date yet. */
  date: string | null;
  /** 1-based day number within the collection. */
  number: number;
  name: string | null;
  description: string | null;
  entries: DayEntry[];
  /** Where we sleep the night after this day. */
  nightLodging: Lodging | null;
  /** v0.14: the server's id of the day (day actions need it); null for a date the server has no day for. */
  id: string | null;
  /** v0.14: activities, trails and photos on the day itself rather than on a place. */
  activities: Activity[];
  trails: Trail[];
  photos: Image[];
};

export type CollectionView = {
  collection: Collection;
  timeZone: string;
  days: Day[];
  /** v0.14: stops that belong to the whole trip rather than to one day. */
  tripWide: DayEntry[];
  lodgings: { lodging: Lodging; nights: number; checkInDate: string | null; checkOutDate: string | null }[];
};

/** Today's date and zone for this collection (see `todayFor`). */
export const viewToday = (view: CollectionView, now?: Date) => todayFor(view.collection.lodging, view.timeZone, now);

/** The night lodging after `date`, if the collection has that day and a lodging for its night. */
export const nightOf = (view: CollectionView, key: DayKey | null | undefined): Lodging | null =>
  (key && view.days.find((d) => d.key === key)?.nightLodging) || null;

/** The zone a new time on a day starts in: that night's lodging's zone, else the collection time zone. */
export const zoneOn = (view: CollectionView, key: DayKey | null | undefined): string =>
  nightOf(view, key)?.timezone ?? view.timeZone;

/** The day with this key. */
export const dayByKey = (view: CollectionView, key: DayKey | null | undefined): Day | undefined =>
  key ? view.days.find((d) => d.key === key) : undefined;

function sortKey(e: DayEntry): string {
  return e.startUtc ?? '';
}

/**
 * Resolves the itinerary into days. Itinerary items only reference objects (`content_type` + `object_id`);
 * the objects themselves are embedded in the same collection response.
 */
export function buildCollectionView(collection: Collection): CollectionView {
  const timeZone = collectionTimeZone(collection);
  const byId = {
    location: new Map(collection.locations.map((x) => [x.id, x])),
    lodging: new Map(collection.lodging.map((x) => [x.id, x])),
    transportation: new Map(collection.transportations.map((x) => [x.id, x])),
    note: new Map(collection.notes.map((x) => [x.id, x])),
    checklist: new Map(collection.checklists.map((x) => [x.id, x])),
  };

  const dayMeta = new Map<DayKey, (typeof collection.itinerary_days)[number]>();
  for (const d of collection.itinerary_days) {
    const key = dayKey(d);
    if (key) dayMeta.set(key, d);
  }
  const dates = new Set<DayKey>(dayMeta.keys());
  // Every date of the collection is a day, also before anything is planned on it (a new collection has no
  // itinerary days on the server yet).
  for (const date of dateRange(collection.start_date, collection.end_date)) dates.add(date);
  const entriesByDate = new Map<string, { order: number; entry: DayEntry }[]>();
  const scheduledTransports = new Set<string>();
  const scheduledNotes = new Set<string>();

  const push = (date: DayKey, order: number, entry: DayEntry) => {
    dates.add(date);
    const list = entriesByDate.get(date) ?? [];
    list.push({ order, entry });
    entriesByDate.set(date, list);
  };

  /** The entry an itinerary item shows as; null when its object is gone. */
  const entryOf = (item: (typeof collection.itinerary)[number]): DayEntry | null => {
    const key = item.id;
    const base = { key, itineraryId: key, placement: placementOf(item) };
    switch (item.content_type) {
      case 'transportation': {
        const transport = byId.transportation.get(item.object_id);
        return transport ? { ...base, kind: 'transportation', transport, startUtc: transport.date ?? null } : null;
      }
      case 'lodging': {
        const lodging = byId.lodging.get(item.object_id);
        return lodging ? { ...base, kind: 'lodging', lodging, startUtc: lodging.check_in ?? null } : null;
      }
      case 'location': {
        const location = byId.location.get(item.object_id);
        return location ? { ...base, kind: 'location', location, startUtc: item.start_datetime ?? null } : null;
      }
      case 'note': {
        const note = byId.note.get(item.object_id);
        return note ? { ...base, kind: 'note', note, startUtc: item.start_datetime ?? null } : null;
      }
      case 'checklist': {
        const checklist = byId.checklist.get(item.object_id);
        return checklist ? { ...base, kind: 'checklist', checklist, startUtc: item.start_datetime ?? null } : null;
      }
      default:
        return null;
    }
  };

  const tripWide: DayEntry[] = [];
  for (const item of [...collection.itinerary].sort((a, b) => a.order - b.order)) {
    const entry = entryOf(item);
    if (!entry) continue;
    if (entry.kind === 'transportation') scheduledTransports.add(entry.transport.id);
    if (entry.kind === 'note' || entry.kind === 'checklist') scheduledNotes.add(entryObjectId(entry));
    if (item.is_global) {
      tripWide.push(entry);
      continue;
    }
    const date = itemDayKey(item);
    if (date) push(date, item.order, entry);
  }

  // Dated notes / checklists not on the itinerary show up on their day (only days the collection already has).
  for (const note of collection.notes) {
    const date = note.date?.slice(0, 10);
    if (scheduledNotes.has(note.id) || !date || !dates.has(date)) continue;
    push(date, Number.MAX_SAFE_INTEGER, { kind: 'note', key: `n-${note.id}`, itineraryId: null, note, startUtc: null });
  }
  for (const checklist of collection.checklists) {
    const date = checklist.date?.slice(0, 10);
    if (scheduledNotes.has(checklist.id) || !date || !dates.has(date)) continue;
    push(date, Number.MAX_SAFE_INTEGER, {
      kind: 'checklist',
      key: `c-${checklist.id}`,
      itineraryId: null,
      checklist,
      startUtc: null,
    });
  }

  // Transports not on the itinerary still belong to their departure day; a plan without dates has no such day.
  const undated = [...dates].some((k) => keyIndex(k) != null);
  for (const t of collection.transportations) {
    if (undated || scheduledTransports.has(t.id) || !t.date) continue;
    const date = localDate(t.date, departureZone(t, timeZone));
    push(date, Number.MAX_SAFE_INTEGER, {
      kind: 'transportation',
      key: `t-${t.id}`,
      itineraryId: null,
      transport: t,
      startUtc: t.date,
    });
  }

  const sortedDates = [...dates].sort(compareDayKeys);
  const lodgingDates = collection.lodging.map((l) => ({ lodging: l, ...stayDates(l, timeZone) }));

  const days: Day[] = sortedDates.map((key, i) => {
    const entries = (entriesByDate.get(key) ?? [])
      .sort((a, b) => a.order - b.order || sortKey(a.entry).localeCompare(sortKey(b.entry)))
      .map((x) => x.entry);
    const date = keyDate(key);
    const night = date ? lodgingDates.find((l) => sleepsThere(l, date)) : undefined;
    const meta = dayMeta.get(key);
    const number = i + 1;
    const onDay = (x: { day?: string | null; day_index?: number | null }) =>
      (meta?.id != null && x.day === meta.id) || (x.day == null && x.day_index === (meta?.index ?? number));
    return {
      key,
      date,
      number,
      name: meta?.name ?? null,
      description: meta?.description ?? null,
      entries,
      nightLodging: night?.lodging ?? null,
      id: meta?.id && !meta.id.startsWith('pending-') ? meta.id : null,
      activities: (collection.day_activities ?? []).filter(onDay),
      trails: (collection.day_trails ?? []).filter(onDay),
      photos: meta?.id ? (collection.day_images ?? []).filter((p) => p.object_id === meta.id) : [],
    };
  });

  const lodgings = lodgingDates
    .map(({ lodging, checkIn, checkOut, nights }) => ({
      lodging,
      checkInDate: checkIn,
      checkOutDate: checkOut,
      nights,
    }))
    .sort((a, b) => (a.checkInDate ?? '').localeCompare(b.checkInDate ?? ''));

  return { collection, timeZone, days, tripWide, lodgings };
}

/** `14:30:00` → `14:30` */
const hhmm = (time: string | null | undefined) => (time ? time.slice(0, 5) : null);

function placementOf(item: Collection['itinerary'][number]): Placement | undefined {
  if (item.is_optional == null && item.start_time == null && item.span_end_index == null) return undefined;
  return {
    optional: !!item.is_optional,
    start: hhmm(item.start_time),
    end: hhmm(item.end_time),
    spanEnd: item.span_end_index ?? null,
    loggedVisit: item.logged_visit ?? null,
  };
}

/** v0.14: a collection that only groups places (no days, no dates). */
export const isFolder = (collection: Collection) => collection.type === 'folder';

/** v0.14: a trip planned day by day; day actions (insert, move, duplicate, delete, shift) work on it. */
export const isDayPlan = (collection: Collection) => collection.type === 'trip';

/** `YYYY-MM-DD` dates from start to end, inclusive; empty when a date is missing or the range is implausible. */
export function dateRange(start: string | null | undefined, end: string | null | undefined): string[] {
  if (!start || !end) return [];
  const a = start.slice(0, 10);
  const n = daysBetween(a, end.slice(0, 10));
  if (n < 0 || n > 366) return [];
  const [y, m, d] = a.split('-').map(Number);
  return Array.from({ length: n + 1 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

/**
 * Zone of the nearest point of the collection that has one (lodging, transportation ends), within `maxKm`.
 * The server can't tell the zone of a place; when planning a new country from home, a nearby lodging or station
 * of the same collection is the best guess. Null when nothing is close.
 */
export function nearestZone(collection: Collection, latitude: number, longitude: number, maxKm = 400): string | null {
  const points: { lat: number; lon: number; zone: string }[] = [];
  for (const l of collection.lodging) {
    if (l.latitude != null && l.longitude != null && l.timezone)
      points.push({ lat: l.latitude, lon: l.longitude, zone: l.timezone });
  }
  for (const t of collection.transportations) {
    if (t.origin_latitude != null && t.origin_longitude != null && t.start_timezone)
      points.push({ lat: t.origin_latitude, lon: t.origin_longitude, zone: t.start_timezone });
    if (t.destination_latitude != null && t.destination_longitude != null && t.end_timezone)
      points.push({ lat: t.destination_latitude, lon: t.destination_longitude, zone: t.end_timezone });
  }
  let best: { km: number; zone: string } | null = null;
  for (const p of points) {
    const km = distanceKm(latitude, longitude, p.lat, p.lon);
    if (km <= maxKm && (!best || km < best.km)) best = { km, zone: p.zone };
  }
  return best?.zone ?? null;
}

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

export { changedFields } from './outbox/fields';

/**
 * The signed-in user owns the collection or it is shared with them; false for someone else's public collection
 * (read-only). Without collaborator data, assume yes, as before.
 */
export function isMember(collection: Collection): boolean {
  if (collection.audience?.is_member != null) return collection.audience.is_member;
  return collection.collaborators.length === 0 || collection.collaborators.some((c) => c.is_current_user);
}

/**
 * The signed-in user may change the collection's content. On v0.14 a member can be a Viewer, who only reads; older
 * servers let every member edit.
 */
export function canEditCollection(collection: Collection): boolean {
  if (collection.audience?.can_edit != null) return collection.audience.can_edit;
  return isMember(collection);
}

/**
 * The time zone of a location: of its latest visit with one, else of nearby lodging or transportation, else of its
 * country (with the nearest zone in countries with several), else the collection's.
 */
export function locationZone(view: CollectionView, location: Location): string {
  const visited = [...location.visits].reverse().find((v) => v.timezone)?.timezone;
  if (visited) return visited;
  if (location.latitude == null || location.longitude == null) return view.timeZone;
  return (
    nearestZone(view.collection, location.latitude, location.longitude) ??
    zoneForPlace(location.country?.country_code, location.latitude, location.longitude) ??
    view.timeZone
  );
}

/** The signed-in user owns the collection (only the owner may change the collection itself). */
/**
 * The signed-in user's uuid within a collection: from their account, else the collaborator marked as them, else the
 * collection's owner when that is them. Null when it can't be told.
 */
export function currentUserUuid(collection: Collection, accountUuid?: string | null): string | null {
  if (accountUuid) return accountUuid;
  const me = collection.collaborators.find((c) => c.is_current_user)?.uuid;
  if (me) return me;
  return isOwner(collection) ? (collection.user ?? null) : null;
}

/**
 * The signed-in user may change the location's own details: name, description, category, address, coordinates and
 * whether it is public. On v0.14 (`ownerOnly`) only its owner can; the server silently drops these fields for anyone
 * else (`OWNER_ONLY_LOCATION_FIELDS` in its location view). Older servers let every member. When either side is
 * unknown, editing stays open.
 */
export function ownsLocation(location: { user?: string | null }, me: string | null | undefined, ownerOnly: boolean) {
  if (!ownerOnly || !location.user || !me) return true;
  return location.user === me;
}

export function isOwner(collection: Collection): boolean {
  if (collection.audience?.is_owner != null) return collection.audience.is_owner;
  return collection.collaborators.some((c) => c.is_owner && c.is_current_user);
}

export type UnscheduledItem =
  | { kind: 'location'; id: string; title: string; location: Location }
  | { kind: 'lodging'; id: string; title: string; lodging: Lodging }
  | { kind: 'note'; id: string; title: string; note: Note }
  | { kind: 'checklist'; id: string; title: string; checklist: Checklist };

/**
 * Objects that appear on no day: no itinerary item and no own date. Lodging with check-in / check-out counts as
 * placed (night lodging); transportations always sit on their departure date.
 */
export function unscheduled(view: CollectionView): UnscheduledItem[] {
  const c = view.collection;
  // Trip-wide stops have their own section; Ideas (v0.14 items on no day) are listed here.
  const onItinerary = new Set(c.itinerary.filter((i) => i.is_global || itemDayKey(i)).map((i) => i.object_id));
  const days = new Set(view.days.map((d) => d.key));
  const dated = (date: string | null | undefined) => !!date && days.has(date.slice(0, 10));
  return [
    ...c.locations
      .filter((l) => !onItinerary.has(l.id))
      .map((l) => ({ kind: 'location' as const, id: l.id, title: l.name, location: l })),
    ...c.lodging
      .filter((l) => !onItinerary.has(l.id) && !(l.check_in && l.check_out))
      .map((l) => ({ kind: 'lodging' as const, id: l.id, title: l.name, lodging: l })),
    ...c.notes
      .filter((n) => !onItinerary.has(n.id) && !dated(n.date))
      .map((n) => ({ kind: 'note' as const, id: n.id, title: n.name, note: n })),
    ...c.checklists
      .filter((x) => !onItinerary.has(x.id) && !dated(x.date))
      .map((x) => ({ kind: 'checklist' as const, id: x.id, title: x.name, checklist: x })),
  ];
}

export type MapPoint = {
  key: string;
  kind: 'location' | 'lodging' | 'transport-start' | 'transport-end';
  id: string;
  title: string;
  subtitle: string | null;
  latitude: number;
  longitude: number;
  /** Keys of the days on which this point appears in the itinerary (for the day filter). */
  dates: string[];
};

export type MapLine = { key: string; id: string; type: string; from: [number, number]; to: [number, number] };

function mappedId(e: DayEntry): string | null {
  if (e.kind === 'transportation') return e.transport.id;
  if (e.kind === 'lodging') return e.lodging.id;
  if (e.kind === 'location') return e.location.id;
  return null;
}

export function mapData(view: CollectionView): { points: MapPoint[]; lines: MapLine[] } {
  const datesFor = new Map<string, Set<string>>();
  for (const day of view.days) {
    for (const e of day.entries) {
      const id = mappedId(e);
      if (id) (datesFor.get(id) ?? datesFor.set(id, new Set()).get(id)!).add(day.key);
    }
    if (day.nightLodging) {
      const id = day.nightLodging.id;
      (datesFor.get(id) ?? datesFor.set(id, new Set()).get(id)!).add(day.key);
    }
  }
  const dates = (id: string) => [...(datesFor.get(id) ?? [])];
  const ok = (lat: number | null | undefined, lng: number | null | undefined): lat is number =>
    typeof lat === 'number' && typeof lng === 'number';

  const points: MapPoint[] = [];
  const lines: MapLine[] = [];
  for (const l of view.collection.locations) {
    if (ok(l.latitude, l.longitude))
      points.push({
        key: `loc-${l.id}`,
        kind: 'location',
        id: l.id,
        title: l.name,
        subtitle: l.category?.display_name ?? null,
        latitude: l.latitude,
        longitude: l.longitude!,
        dates: dates(l.id),
      });
  }
  for (const l of view.collection.lodging) {
    if (ok(l.latitude, l.longitude))
      points.push({
        key: `lod-${l.id}`,
        kind: 'lodging',
        id: l.id,
        title: l.name,
        subtitle: l.location ?? null,
        latitude: l.latitude,
        longitude: l.longitude!,
        dates: dates(l.id),
      });
  }
  for (const t of view.collection.transportations) {
    const d = dates(t.id);
    if (ok(t.origin_latitude, t.origin_longitude))
      points.push({
        key: `ts-${t.id}`,
        kind: 'transport-start',
        id: t.id,
        title: t.from_location ?? t.name,
        subtitle: t.name,
        latitude: t.origin_latitude,
        longitude: t.origin_longitude!,
        dates: d,
      });
    if (ok(t.destination_latitude, t.destination_longitude))
      points.push({
        key: `te-${t.id}`,
        kind: 'transport-end',
        id: t.id,
        title: t.to_location ?? t.name,
        subtitle: t.name,
        latitude: t.destination_latitude,
        longitude: t.destination_longitude!,
        dates: d,
      });
    if (ok(t.origin_latitude, t.origin_longitude) && ok(t.destination_latitude, t.destination_longitude))
      lines.push({
        key: `line-${t.id}`,
        id: t.id,
        type: t.type,
        from: [t.origin_longitude!, t.origin_latitude],
        to: [t.destination_longitude!, t.destination_latitude],
      });
  }
  return { points, lines };
}

/** Collections list order: current collection first, then upcoming (soonest first), then past (latest first). */
export function sortCollections(
  collections: CollectionSummary[],
  today: string,
): (CollectionSummary & { phase: string | null })[] {
  const rank = { current: 0, upcoming: 1, past: 2 } as const;
  return collections
    .filter((t) => !t.is_archived)
    .map((t) => ({ ...t, phase: collectionPhase(t.start_date, t.end_date, today) }))
    .sort((a, b) => {
      const ra = a.phase ? rank[a.phase as keyof typeof rank] : 3;
      const rb = b.phase ? rank[b.phase as keyof typeof rank] : 3;
      if (ra !== rb) return ra - rb;
      const sa = a.start_date ?? '';
      const sb = b.start_date ?? '';
      return a.phase === 'past' ? sb.localeCompare(sa) : sa.localeCompare(sb);
    });
}

/** All authenticated media URLs of a collection (images + attachments), for offline prefetch. */
export function collectionMediaUrls(collection: Collection): { images: string[]; attachments: string[] } {
  const images = new Set<string>();
  const attachments = new Set<string>();
  const collect = (x: { images: { image: string }[]; attachments: { file: string }[] }) => {
    x.images.forEach((i) => images.add(i.image));
    x.attachments.forEach((a) => attachments.add(a.file));
  };
  collection.locations.forEach(collect);
  for (const l of collection.locations)
    for (const v of l.visits) for (const a of v.activities) if (a.gpx_file) attachments.add(a.gpx_file);
  collection.lodging.forEach(collect);
  collection.transportations.forEach(collect);
  if (collection.primary_image) images.add(collection.primary_image.image);
  return { images: [...images], attachments: [...attachments] };
}
