import { FieldGroup, ListItem } from '@expo/ui';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';

import type { Comment } from '@/api/schemas';
import { commentsAbout } from '@/data/discussion';
import { readsAffectedBy } from '@/data/affected';
import { useCollectionView, useComments } from '@/data/queries';
import { useOnlineAction } from '@/data/useOnlineAction';
import { useClient } from '@/auth/session';
import { tr } from '@/i18n';
import { formatDateTime } from '@/time/tz';
import { useActionSheet } from '@/ui/ActionSheet';
import { dayLabel } from '@/ui/dayPlan';
import { androidToolbarIcon } from '@/ui/icons';
import { RefreshableFieldGroup } from '@/ui/RefreshableFieldGroup';
import { RowIcon, useRowTheme } from '@/ui/rows';
import { Sub } from '@/ui/Sub';
import { useTextPrompt } from '@/ui/TextPrompt';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';

/**
 * v0.14: the plan's comments, all of them or those about one day (`day`, the day's server id). Read from the cached
 * copy when offline; posting, replying, editing and deleting need a connection. `@username` mentions a member.
 */
export default function CommentsScreen() {
  const { collectionId, day } = useLocalSearchParams<{ collectionId: string; day?: string }>();
  const { view } = useCollectionView(collectionId);
  const thread = useComments(collectionId, true);
  const client = useClient();
  const action = useOnlineAction();
  const rt = useRowTheme();
  const colors = useColors();
  const sheet = useActionSheet(rt);
  const prompt = useTextPrompt(rt);
  const onDay = day ? view?.days.find((d) => d.id === day) : undefined;
  const comments = commentsAbout(thread.data, day);
  const canPost = action.online && !!thread.data?.can_post;
  const refetch = readsAffectedBy({ collection: collectionId }, 'inbox');
  const zone = view?.timeZone ?? 'UTC';

  const write = (parent: Comment | null) =>
    prompt.open({
      title: parent ? tr('discussion.reply') : tr('discussion.newComment'),
      value: '',
      placeholder: tr('discussion.commentPlaceholder'),
      onSave: (body) =>
        body.trim()
          ? action.run(
              () => client.edit.postComment(collectionId, { body: body.trim(), parent: parent?.id, day: day ?? null }),
              refetch,
            )
          : undefined,
    });

  const manage = (comment: Comment, parent: Comment | null) =>
    sheet.open(comment.author?.name ?? tr('discussion.comment'), [
      ...(canPost
        ? [{ label: tr('discussion.reply'), icon: 'note' as const, onPress: () => write(parent ?? comment) }]
        : []),
      ...(action.online && comment.can_edit
        ? [
            {
              label: tr('common.edit'),
              icon: 'edit' as const,
              onPress: () =>
                prompt.open({
                  title: tr('discussion.editComment'),
                  value: comment.body,
                  onSave: (body) =>
                    body.trim()
                      ? action.run(() => client.edit.updateComment(comment.id, body.trim()), refetch)
                      : undefined,
                }),
            },
          ]
        : []),
      ...(action.online && comment.can_delete
        ? [
            {
              label: tr('common.delete'),
              icon: 'delete' as const,
              destructive: true,
              onPress: () =>
                Alert.alert(tr('discussion.deleteCommentConfirm'), tr('discussion.repliesGoToo'), [
                  { text: tr('common.cancel'), style: 'cancel' },
                  {
                    text: tr('common.delete'),
                    style: 'destructive',
                    onPress: () => void action.run(() => client.edit.deleteComment(comment.id), refetch),
                  },
                ]),
            },
          ]
        : []),
    ]);

  const row = (comment: Comment, parent: Comment | null) => (
    <ListItem
      key={comment.id}
      colors={rt.listColors}
      leading={<RowIcon name={parent ? 'chevron' : 'notes'} color={parent ? colors.secondary : undefined} />}
      supportingText={
        <Sub>
          {[
            comment.author?.name,
            formatDateTime(comment.created_at, zone),
            comment.edited_at ? tr('discussion.edited') : null,
            !day && comment.day_index ? tr('common.dayN', { n: comment.day_index }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Sub>
      }
      onPress={() => manage(comment, parent)}>
      {comment.body}
    </ListItem>
  );

  return (
    <>
      <Stack.Screen options={{ title: onDay ? dayLabel(onDay) : tr('discussion.comments') }} />
      {canPost ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={androidToolbarIcon('add')}
            accessibilityLabel={tr('discussion.newComment')}
            onPress={() => write(null)}>
            {tr('discussion.write')}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      <Host style={{ flex: 1 }}>
        <RefreshableFieldGroup onRefresh={async () => void (await thread.refetch())}>
          {comments.length === 0 ? (
            <FieldGroup.Section>
              <Text textStyle={{ color: colors.secondary }}>
                {thread.isPending
                  ? tr('common.loading')
                  : thread.isError && !thread.data
                    ? tr('common.couldNotLoadedPullRefresh')
                    : tr('discussion.noCommentsYet')}
              </Text>
            </FieldGroup.Section>
          ) : (
            comments.map((c) => (
              <FieldGroup.Section key={c.id}>
                {row(c, null)}
                {(c.replies ?? []).map((r) => row(r, c))}
              </FieldGroup.Section>
            ))
          )}
          <FieldGroup.Section>
            <FieldGroup.SectionFooter>
              <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
                {action.online ? tr('discussion.mentionHint') : tr('discussion.offlineReadOnly')}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </RefreshableFieldGroup>
      </Host>
      {sheet.sheet}
      {prompt.sheet}
    </>
  );
}
