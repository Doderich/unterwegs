import type { ActivityEvent, CommentThread } from '@/api/schemas';

import { commentCount, commentsAbout, describeEvent } from '../discussion';

/** v0.14 comments and activity feed (#34). German is the source wording. */

const event = (verb: string, data: Record<string, unknown>): ActivityEvent => ({
  id: 'e',
  verb,
  actor_name: 'Anna',
  data,
  created_at: '2027-05-01T10:00:00Z',
});

describe('the activity feed', () => {
  it('says what happened, in the app’s words', () => {
    expect(describeEvent(event('day_moved', { from_index: 2, to_index: 4 }))).toBe(
      'Anna hat Tag 2 auf Tag 4 verschoben',
    );
    expect(describeEvent(event('item_moved', { name: 'Tempel', day_index: 3 }))).toBe(
      'Anna hat „Tempel“ auf Tag 3 gelegt',
    );
    expect(describeEvent(event('item_moved', { name: 'Tempel', day_index: null }))).toBe(
      'Anna hat „Tempel“ zu den Ideen gelegt',
    );
    expect(describeEvent(event('item_moved', { count: 3 }))).toBe('Anna hat 3 Einträge verschoben');
    expect(describeEvent(event('member_removed', { username: 'ben', left: true }))).toBe(
      'ben hat die Sammlung verlassen',
    );
    expect(describeEvent(event('something_new', {}))).toBe('Anna hat etwas geändert');
  });
});

describe('comments', () => {
  const thread = {
    can_post: true,
    comments: [
      {
        id: 'c1',
        body: 'Früh los?',
        created_at: '2027-05-01T10:00:00Z',
        day: 'd2',
        replies: [{ id: 'r1', body: 'Ja', created_at: '2027-05-01T11:00:00Z' }],
      },
      { id: 'c2', body: 'Schön', created_at: '2027-05-01T12:00:00Z', day: null, replies: [] },
    ],
  } as unknown as CommentThread;

  it('are filtered by the day they are about, replies included', () => {
    expect(commentsAbout(thread, 'd2').map((c) => c.id)).toEqual(['c1']);
    expect(commentCount(thread, 'd2')).toBe(2);
    expect(commentCount(thread)).toBe(3);
    expect(commentCount(undefined)).toBe(0);
  });
});
