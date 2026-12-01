import type { DayEntry } from '@/data/selectors';
import { tr } from '@/i18n';

/**
 * How a v0.14 stop is placed, for its row: `Optional`, `14:30–16:00`, `Day 2 → 4` for a stay or journey over several
 * days, `Visited` once it was logged as a visit. Empty for older servers.
 */
export function placementParts(entry: DayEntry, dayNumber?: number): string[] {
  const p = entry.placement;
  if (!p) return [];
  return [
    p.start ? (p.end ? `${p.start}–${p.end}` : p.start) : null,
    p.spanEnd && dayNumber != null && p.spanEnd > dayNumber
      ? tr('entries.daySpan', { from: dayNumber, to: p.spanEnd })
      : null,
    p.optional ? tr('entries.optional') : null,
    p.loggedVisit ? tr('entries.visited') : null,
  ].filter((x): x is string => !!x);
}
