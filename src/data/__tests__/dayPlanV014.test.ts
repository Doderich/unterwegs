import type { Collection } from '@/api/schemas';
import { placementParts } from '@/ui/placement';

import { buildCollectionView, isDayPlan, isFolder, unscheduled } from '../selectors';

/** v0.14 day-by-day plans (#32): trip-wide stops, Ideas, optional stops with times, spans and day files. */

function trip(patch: Partial<Collection> = {}): Collection {
  return {
    id: 'c1',
    name: 'Trip',
    type: 'trip',
    start_date: '2027-03-01',
    end_date: '2027-03-03',
    timezone: 'Asia/Tokyo',
    locations: [
      { id: 'temple', name: 'Temple', visits: [], images: [], attachments: [], trails: [] },
      { id: 'garden', name: 'Garden', visits: [], images: [], attachments: [], trails: [] },
    ],
    lodging: [{ id: 'ryokan', name: 'Ryokan', images: [], attachments: [] }],
    transportations: [],
    notes: [{ id: 'packing', name: 'Packing', content: '', date: null }],
    checklists: [],
    itinerary_days: [
      { id: 'd1', date: '2027-03-01', index: 1, name: null, description: null },
      { id: 'd2', date: '2027-03-02', index: 2, name: null, description: null },
      { id: 'd3', date: '2027-03-03', index: 3, name: null, description: null },
    ],
    itinerary: [
      {
        id: 'i1',
        content_type: 'location',
        object_id: 'temple',
        date: '2027-03-01',
        day_index: 1,
        is_global: false,
        order: 0,
        is_optional: true,
        start_time: '09:30:00',
        end_time: '11:00:00',
        logged_visit: 'v1',
      },
      {
        id: 'i2',
        content_type: 'lodging',
        object_id: 'ryokan',
        date: '2027-03-01',
        day_index: 1,
        is_global: false,
        order: 1,
        span_end_index: 3,
      },
      { id: 'i3', content_type: 'note', object_id: 'packing', date: null, day_index: null, is_global: true, order: 0 },
      // In Ideas: on no day, not trip-wide.
      {
        id: 'i4',
        content_type: 'location',
        object_id: 'garden',
        date: null,
        day_index: null,
        is_global: false,
        order: 0,
      },
    ],
    collaborators: [],
    day_activities: [{ id: 'a1', name: 'Hike', sport_type: 'Hike', distance: 12400, day: 'd2', day_index: 2 }],
    day_trails: [{ id: 't1', name: 'Philosopher’s Path', link: 'https://example.org/trail', day: 'd3', day_index: 3 }],
    day_images: [{ id: 'p1', image: 'https://example.org/media/p1.webp', object_id: 'd2' }],
    ...patch,
  } as unknown as Collection;
}

describe('a v0.14 trip', () => {
  const view = buildCollectionView(trip());

  it('is a day plan, not a folder', () => {
    expect(isDayPlan(view.collection)).toBe(true);
    expect(isFolder(view.collection)).toBe(false);
    expect(isFolder(trip({ type: 'folder' }))).toBe(true);
  });

  it('lists trip-wide stops on their own, not on a day and not in Ideas', () => {
    expect(view.tripWide.map((e) => e.key)).toEqual(['i3']);
    expect(view.days.flatMap((d) => d.entries).some((e) => e.key === 'i3')).toBe(false);
    expect(unscheduled(view).map((u) => u.id)).toEqual(['garden']);
  });

  it('keeps how a stop is placed', () => {
    const [temple, ryokan] = view.days[0].entries;
    expect(temple.placement).toMatchObject({ optional: true, start: '09:30', end: '11:00' });
    expect(placementParts(temple, 1)).toEqual(['09:30–11:00', 'Optional', 'Besucht']);
    expect(placementParts(ryokan, 1)).toEqual(['Tag 1 → 3']);
  });

  it('puts activities, trails and photos on their days', () => {
    expect(view.days.map((d) => [d.id, d.activities.length, d.trails.length, d.photos.length])).toEqual([
      ['d1', 0, 0, 0],
      ['d2', 1, 0, 1],
      ['d3', 0, 1, 0],
    ]);
  });

  it('uses the trip’s own time zone, but not the UTC of a converted trip', () => {
    expect(view.timeZone).toBe('Asia/Tokyo');
    expect(
      buildCollectionView(
        trip({
          timezone: 'UTC',
          lodging: [{ id: 'r', name: 'R', timezone: 'Europe/Rome', images: [], attachments: [] }] as never,
        }),
      ).timeZone,
    ).toBe('Europe/Rome');
  });
});

describe('an older server', () => {
  it('shows no placement and no trip-wide list', () => {
    const old = trip({ type: undefined, day_activities: [], day_trails: [], day_images: [] });
    old.itinerary = old.itinerary
      .filter((i) => i.day_index)
      .map(({ is_optional, start_time, end_time, span_end_index, ...i }) => i as never);
    const view = buildCollectionView(old);
    expect(isDayPlan(old)).toBe(false);
    expect(view.tripWide).toEqual([]);
    expect(view.days[0].entries.map((e) => e.placement)).toEqual([undefined, undefined]);
  });
});
