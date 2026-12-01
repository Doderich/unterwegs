import type { ActivityAnalysis } from '@/api/schemas';
import { tr } from '@/i18n';

import { parseServerDuration } from './formValues';

const TYPES: Record<string, string> = {
  gpx: 'application/gpx+xml',
  fit: 'application/vnd.ant.fit',
  tcx: 'application/vnd.garmin.tcx+xml',
  kml: 'application/vnd.google-earth.kml+xml',
  kmz: 'application/vnd.google-earth.kmz',
};

/**
 * The upload type of a recording file by its name; null when the server can't read it. v0.14 reads GPX, FIT, TCX,
 * KML and KMZ; older servers only GPX.
 */
export function recordingType(fileName: string, anyFormat: boolean): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? '';
  if (!anyFormat && ext !== 'gpx') return null;
  return TYPES[ext] ?? null;
}

/** `Morning Hike.fit` → `Morning Hike` */
export const fileTitle = (fileName: string) => fileName.replace(/\.[a-z0-9]+$/i, '');

/** `5400` → `1:30` for the duration field. */
export const typedDuration = (seconds: number | null) =>
  seconds == null ? '' : `${Math.floor(seconds / 3600)}:${String(Math.round((seconds % 3600) / 60)).padStart(2, '0')}`;

/** The form's text fields as a recording file fills them (only what it has). */
export function filledFromFile(a: ActivityAnalysis): {
  name?: string;
  sport?: string;
  distance?: string;
  duration?: string;
  elevation?: string;
} {
  const v = a.values;
  const seconds = parseServerDuration(v.moving_time) ?? parseServerDuration(v.elapsed_time);
  return {
    ...(v.name ? { name: v.name } : {}),
    ...(v.sport_type ? { sport: v.sport_type } : {}),
    ...(v.distance != null ? { distance: String(Math.round(v.distance / 100) / 10) } : {}),
    ...(seconds != null ? { duration: typedDuration(seconds) } : {}),
    ...(v.elevation_gain != null ? { elevation: String(Math.round(v.elevation_gain)) } : {}),
  };
}

/** `FIT · 4 210 points · ♥ 128 (max 171) · 612 kcal`: what else the file holds, for the review. */
export function recordingSummary(a: ActivityAnalysis): string {
  const v = a.values;
  return [
    a.format ? a.format.toUpperCase() : null,
    a.point_count != null ? tr('activityEdit.points', { count: a.point_count }) : null,
    v.average_heart_rate != null
      ? v.max_heart_rate != null
        ? tr('activityEdit.heartRateWithMax', {
            avg: Math.round(v.average_heart_rate),
            max: Math.round(v.max_heart_rate),
          })
        : tr('activityEdit.heartRate', { avg: Math.round(v.average_heart_rate) })
      : null,
    v.calories != null ? `${Math.round(v.calories)} kcal` : null,
    a.has_timestamps === false ? tr('activityEdit.noTimesInFile') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
