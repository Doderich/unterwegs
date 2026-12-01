import { FieldGroup, ListItem } from '@expo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useClient } from '@/auth/session';
import { queryKeys, useInbox } from '@/data/queries';
import { useOnline } from '@/data/useOnlineAction';
import { tr } from '@/i18n';
import { deviceTimeZone, formatDateTime } from '@/time/tz';
import { RefreshableFieldGroup } from '@/ui/RefreshableFieldGroup';
import { RowIcon, useRowTheme } from '@/ui/rows';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';

/**
 * v0.14: new comments in the user's collections, newest first, without their own. Opening it marks everything
 * seen (the unread count on the collections list goes back to zero); unread ones stay marked on this visit.
 */
export default function InboxScreen() {
  const inbox = useInbox();
  const client = useClient();
  const online = useOnline();
  const queryClient = useQueryClient();
  const rt = useRowTheme();
  const colors = useColors();
  const zone = deviceTimeZone();
  const marked = useRef(false);
  const unread = inbox.data?.unread_count ?? 0;

  useEffect(() => {
    if (marked.current || !online || unread === 0) return;
    marked.current = true;
    // Seen on the server; this list keeps its unread marks until it is read again.
    void client.edit.markInboxSeen().catch(() => undefined);
  }, [online, client, unread]);
  // Leaving the screen: the count elsewhere follows.
  useEffect(() => () => void queryClient.invalidateQueries({ queryKey: queryKeys.inbox }), [queryClient]);

  const comments = inbox.data?.comments ?? [];
  return (
    <Host style={{ flex: 1 }}>
      <RefreshableFieldGroup onRefresh={async () => void (await inbox.refetch())}>
        <FieldGroup.Section>
          {comments.map((c) => (
            <ListItem
              key={c.id}
              colors={rt.listColors}
              leading={<RowIcon name="notes" color={c.unread ? colors.tint : colors.secondary} />}
              supportingText={
                <Sub>
                  {[
                    c.author_name,
                    c.collection.name,
                    c.day_index ? tr('common.dayN', { n: c.day_index }) : null,
                    formatDateTime(c.created_at, zone),
                    c.mentions_me ? tr('discussion.mentionsYou') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Sub>
              }
              onPress={() =>
                router.push({ pathname: '/comments/[collectionId]', params: { collectionId: c.collection.id } })
              }>
              {c.excerpt ?? ''}
            </ListItem>
          ))}
          {comments.length === 0 ? (
            <Text textStyle={{ color: colors.secondary }}>
              {inbox.isPending ? tr('common.loading') : tr('discussion.inboxEmpty')}
            </Text>
          ) : null}
        </FieldGroup.Section>
      </RefreshableFieldGroup>
    </Host>
  );
}
