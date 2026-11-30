import type { ActivityEvent, Comment, CommentThread } from '@/api/schemas';
import { tr } from '@/i18n';

/**
 * v0.14 comments and the activity feed, in the app's words. Pure, so the wording can be tested without screens.
 */

/** The comments of a thread about one day (by its id), or all of them; replies stay with their comment. */
export function commentsAbout(thread: CommentThread | undefined, dayId?: string | null): Comment[] {
  const all = thread?.comments ?? [];
  return dayId ? all.filter((c) => c.day === dayId) : all;
}

/** Comments and replies in a thread (or about one day). */
export function commentCount(thread: CommentThread | undefined, dayId?: string | null): number {
  return commentsAbout(thread, dayId).reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : null);

/** `Anna moved day 2 to day 4`: one activity entry as a sentence. */
export function describeEvent(event: ActivityEvent): string {
  const who = event.actor_name || tr('discussion.someone');
  const d = event.data ?? {};
  switch (event.verb) {
    case 'day_moved':
      return tr('discussion.dayMoved', { who, from: num(d.from_index) ?? '?', to: num(d.to_index) ?? '?' });
    case 'item_moved': {
      const count = num(d.count);
      if (count != null) return tr('discussion.itemsMoved', { who, count });
      const name = str(d.name) ?? tr('discussion.anEntry');
      if (d.is_global) return tr('discussion.itemToWholeTrip', { who, name });
      const day = num(d.day_index);
      return day != null
        ? tr('discussion.itemMovedToDay', { who, name, day })
        : tr('discussion.itemToIdeas', { who, name });
    }
    case 'anchor_changed':
      return str(d.to_date)
        ? tr('discussion.datesChanged', { who, date: str(d.to_date) ?? '' })
        : tr('discussion.datesRemoved', { who });
    case 'comment_added':
      return tr('discussion.commented', { who, text: str(d.excerpt) ?? '' });
    case 'member_added':
      return tr('discussion.memberJoined', { who: str(d.username) ?? who });
    case 'member_removed':
      return d.left
        ? tr('discussion.memberLeft', { who: str(d.username) ?? who })
        : tr('discussion.memberRemoved', { who, name: str(d.username) ?? '' });
    default:
      return tr('discussion.changedSomething', { who });
  }
}
