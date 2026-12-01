import type { Collection, Recommendation } from '@/api/schemas';

export type SortBy = 'match' | 'distance' | 'rating';
/** The server ranks by match; distance and rating are sorted here. */
export function sortPlaces(places: Recommendation[], by: SortBy): Recommendation[] {
  if (by === 'match') return places;
  const key = (p: Recommendation) => (by === 'distance' ? (p.distance_km ?? 1e9) : -(p.rating ?? -1));
  return [...places].sort((a, b) => key(a) - key(b));
}

/** The middle of a collection's places (else its stays), for recommendations near the trip; null without any. */
export function tripCenter(
  collection: Pick<Collection, 'locations' | 'lodging'>,
): { latitude: number; longitude: number } | null {
  const located = (list: { latitude?: number | null; longitude?: number | null }[]) =>
    list.filter((x): x is { latitude: number; longitude: number } => x.latitude != null && x.longitude != null);
  const points = located(collection.locations).length ? located(collection.locations) : located(collection.lodging);
  if (points.length === 0) return null;
  return {
    latitude: points.reduce((sum, p) => sum + p.latitude, 0) / points.length,
    longitude: points.reduce((sum, p) => sum + p.longitude, 0) / points.length,
  };
}
