import { FieldGroup, ListItem } from '@expo/ui';
import { useLocalSearchParams } from 'expo-router';

import { ApiError } from '@/api/client';
import { describeEvent } from '@/data/discussion';
import { useActivityFeed, useCollectionView } from '@/data/queries';
import { tr } from '@/i18n';
import { formatDateTime } from '@/time/tz';
import { RefreshableFieldGroup } from '@/ui/RefreshableFieldGroup';
import { useRowTheme } from '@/ui/rows';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';

/** v0.14: who changed what in the collection, newest first. Owner and editors; viewers don't see it. */
export default function ChangesScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const { view } = useCollectionView(collectionId);
  const feed = useActivityFeed(collectionId, true);
  const rt = useRowTheme();
  const colors = useColors();
  const zone = view?.timeZone ?? 'UTC';
  const forbidden = feed.error instanceof ApiError && feed.error.status === 403;

  return (
    <Host style={{ flex: 1 }}>
      <RefreshableFieldGroup onRefresh={async () => void (await feed.refetch())}>
        <FieldGroup.Section>
          {(feed.data ?? []).map((event) => (
            <ListItem
              key={event.id}
              colors={rt.listColors}
              supportingText={<Sub>{formatDateTime(event.created_at, zone)}</Sub>}>
              {describeEvent(event)}
            </ListItem>
          ))}
          {!feed.data?.length ? (
            <Text textStyle={{ color: colors.secondary }}>
              {feed.isPending
                ? tr('common.loading')
                : forbidden
                  ? tr('discussion.viewersSeeNoChanges')
                  : feed.isError
                    ? tr('common.couldNotLoadedPullRefresh')
                    : tr('discussion.noChangesYet')}
            </Text>
          ) : null}
        </FieldGroup.Section>
      </RefreshableFieldGroup>
    </Host>
  );
}
