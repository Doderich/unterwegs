import sample from '../../../docs/samples/collection-detail.json';
import { collectionSchema, type Collection } from '@/api/schemas';

import { compareDayKeys, dayKey, itemDayKey, keyDate, keyIndex } from '../dayKey';
import { withCollectionFields, withOrder } from '../edits';
import { applyPending } from '../outbox/model';
import { buildCollectionView, unscheduled } from '../selectors';

/**
 * The Japan sample as a v0.14 trip planned by number of days without a start date: days have only their position,
 * items point at a day by `day_index`, nothing on the plan has a date.
 */
function undated(collection: Collection): Collection {
  const dated = [...collection.itinerary_days].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  const dates = [
    ...new Set([
      ...dated.map((d) => d.date!),
      ...collection.itinerary.flatMap((i) => (i.date ? [i.date.slice(0, 10)] : [])),
    ]),
  ].sort();
  const index = new Map(dates.map((d, i) => [d, i + 1]));
  return {
    ...collection,
    start_date: null,
    end_date: null,
    itinerary_days: dates.map((date, i) => {
      const meta = dated.find((d) => d.date === date);
      return { id: meta?.id ?? `day-${i + 1}`, date: null, index: i + 1, name: meta?.name ?? null, description: null };
    }),
    itinerary: collection.itinerary.map((i) =>
      i.is_global || !i.date ? i : { ...i, date: null, day_index: index.get(i.date.slice(0, 10)) ?? null },
    ),
  };
}

const collection = collectionSchema.parse(sample);
const dayBased = collectionSchema.parse(undated(collection));

describe('day keys', () => {
  it('is the date, else the position', () => {
    expect(dayKey({ date: '2027-03-01T00:00:00Z', index: 1 })).toBe('2027-03-01');
    expect(dayKey({ date: null, index: 3 })).toBe('day-3');
    expect(dayKey({ date: null, index: null })).toBeNull();
    expect(itemDayKey({ date: null, day_index: 2, is_global: false })).toBe('day-2');
    expect(itemDayKey({ date: '2027-03-01', is_global: true })).toBeNull();
    expect(keyIndex('day-12')).toBe(12);
    expect(keyIndex('2027-03-01')).toBeNull();
    expect(keyDate('day-12')).toBeNull();
    expect(keyDate('2027-03-01')).toBe('2027-03-01');
  });

  it('orders dated days by date and the others by position', () => {
    expect(['day-10', '2027-03-02', 'day-2', '2027-03-01'].sort(compareDayKeys)).toEqual([
      '2027-03-01',
      '2027-03-02',
      'day-2',
      'day-10',
    ]);
  });
});

describe('a trip planned by number of days, without dates (v0.14)', () => {
  const view = buildCollectionView(dayBased);
  const dated = buildCollectionView(collection);

  it('parses the days without a date', () => {
    expect(dayBased.itinerary_days.length).toBeGreaterThan(0);
    expect(dayBased.itinerary_days.every((d) => d.date == null && d.index != null)).toBe(true);
  });

  it('shows every day in order, keyed by its position', () => {
    expect(view.days.length).toBeGreaterThan(10);
    expect(view.days.map((d) => d.key)).toEqual(view.days.map((_, i) => `day-${i + 1}`));
    expect(view.days.every((d) => d.date === null && d.nightLodging === null)).toBe(true);
    expect(view.days[0]).toMatchObject({ number: 1, name: 'Abflug Frankfurt' });
  });

  it('puts every planned item on its day', () => {
    const planned = (v: typeof view) =>
      v.days.flatMap((d) => d.entries.filter((e) => e.itineraryId).map((e) => `${d.number}:${e.itineraryId}`));
    expect(planned(view).sort()).toEqual(planned(dated).sort());
    expect(
      unscheduled(view)
        .map((u) => u.id)
        .sort(),
    ).toEqual(
      unscheduled(dated)
        .map((u) => u.id)
        .sort(),
    );
  });

  it('keeps the days and their items when the trip gets dates', () => {
    const next = withCollectionFields(dayBased, { start_date: '2027-05-01', end_date: '2027-05-03' });
    expect(next.itinerary_days).toHaveLength(dayBased.itinerary_days.length);
    expect(next.itinerary).toHaveLength(dayBased.itinerary.length);
  });

  it('moves and adds items by position, also offline', () => {
    const item = dayBased.itinerary.find((i) => i.day_index === 1)!;
    const moved = withOrder(dayBased, [{ id: item.id, date: 'day-3', order: 0 }]);
    expect(moved.itinerary.find((i) => i.id === item.id)).toMatchObject({ date: null, day_index: 3, order: 0 });

    const location = dayBased.locations[0];
    const base = { collectionId: collection.id, createdAt: 0, attempts: 0 };
    const added = applyPending(dayBased, [
      { ...base, id: 'a', type: 'addToDay', date: 'day-2', contentType: 'location', objectId: location.id },
    ]);
    const day2 = buildCollectionView(added).days.find((d) => d.key === 'day-2')!;
    expect(day2.entries.some((e) => e.kind === 'location' && e.location.id === location.id)).toBe(true);
  });
});
