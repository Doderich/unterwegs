/**
 * Which day of the plan something sits on. Usually the day's date (`YYYY-MM-DD`). Since v0.14 a trip can be planned
 * by a number of days and get its start date later: those days have no date, only their position (`index`, 1 = first
 * day), and the key is `day-n`. Day routes, edits and outbox operations carry this key where they carried the date
 * before, so date-keyed plans keep their old keys.
 */
export type DayKey = string;

const INDEX = /^day-(\d+)$/;

/** The key of a day: its date, else `day-<index>`; null when it has neither. */
export function dayKey(day: { date?: string | null; index?: number | null }): DayKey | null {
  if (day.date) return day.date.slice(0, 10);
  return day.index != null ? `day-${day.index}` : null;
}

/** The day an itinerary item is placed on; null for trip-wide items and unplaced ones (Ideas). */
export function itemDayKey(item: {
  date?: string | null;
  day_index?: number | null;
  is_global?: boolean | null;
}): DayKey | null {
  if (item.is_global) return null;
  return dayKey({ date: item.date, index: item.day_index });
}

/** The day's position when the key is `day-n`, else null. */
export function keyIndex(key: DayKey): number | null {
  const m = INDEX.exec(key);
  return m ? Number(m[1]) : null;
}

/** The date in the key; null for a day without a date. */
export function keyDate(key: DayKey): string | null {
  return INDEX.test(key) ? null : key;
}

/** Days in plan order: dated days by date, then days without a date by position. */
export function compareDayKeys(a: DayKey, b: DayKey): number {
  const ia = keyIndex(a);
  const ib = keyIndex(b);
  if (ia == null && ib == null) return a.localeCompare(b);
  if (ia == null) return -1;
  if (ib == null) return 1;
  return ia - ib;
}
