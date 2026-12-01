import type { Collection, Recommendation } from '@/api/schemas';

import { sortPlaces, tripCenter } from '../recommendations';

/** v0.14 recommendations near the trip (#37). */

const place = (id: string, distance_km: number | null, rating: number | null) =>
  ({ id, name: id, distance_km, rating }) as Recommendation;

it('sorts by the server’s match, distance or rating', () => {
  const places = [place('a', 2, 4.1), place('b', 0.5, null), place('c', null, 4.8)];
  expect(sortPlaces(places, 'match').map((p) => p.id)).toEqual(['a', 'b', 'c']);
  expect(sortPlaces(places, 'distance').map((p) => p.id)).toEqual(['b', 'a', 'c']);
  expect(sortPlaces(places, 'rating').map((p) => p.id)).toEqual(['c', 'a', 'b']);
});

it('centres on the trip’s places, else its stays', () => {
  const trip = (locations: object[], lodging: object[]) => ({ locations, lodging }) as unknown as Collection;
  expect(tripCenter(trip([{ latitude: 35, longitude: 135 }, { latitude: 37, longitude: 137 }, {}], []))).toEqual({
    latitude: 36,
    longitude: 136,
  });
  expect(tripCenter(trip([{}], [{ latitude: 48.1, longitude: 11.6 }]))).toEqual({ latitude: 48.1, longitude: 11.6 });
  expect(tripCenter(trip([], []))).toBeNull();
});
