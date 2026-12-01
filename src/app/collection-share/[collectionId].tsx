import { FieldGroup, Icon, ListItem } from '@expo/ui';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Share } from 'react-native';

import { STORY_GROUPS, type CollaboratorRole, type StoryGroup, type StoryVisibility } from '@/api/client';
import type { GuestLink } from '@/api/schemas';
import { useClient } from '@/auth/session';
import { useCollectionView, usePublicUsers, useSharing } from '@/data/queries';
import { isOwner } from '@/data/selectors';
import { useCollectionsActions } from '@/data/useCollectionsActions';
import { tr } from '@/i18n';
import { useActionSheet } from '@/ui/ActionSheet';
import { icons } from '@/ui/icons';
import { RowIcon, switchRow, useRowTheme } from '@/ui/rows';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';
import { formatDateTime } from '@/time/tz';

const VISIBILITIES: StoryVisibility[] = ['private', 'signed_in', 'unlisted', 'public'];

/** Days a new guest link works; null: until revoked. */
const EXPIRIES: (number | null)[] = [null, 7, 30];

const fullName = (u: { username: string; first_name?: string | null; last_name?: string | null }) =>
  [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username;

/**
 * Owner only: who the collection is shared with, and invites. An invite is not a share yet: the other user has to
 * accept it (in the app under "Einladungen", or on the website). Only users with a public profile can be invited.
 */
export default function CollectionShareScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const { view } = useCollectionView(collectionId);
  const actions = useCollectionsActions();
  const users = usePublicUsers(actions.online);
  const rt = useRowTheme();
  const colors = useColors();
  const sheet = useActionSheet(rt);
  const client = useClient();
  const collection = view?.collection;
  const owner = !!collection && isOwner(collection);
  // v0.14 replaces the public switch with a story visibility, story options and guest links.
  const v014 = collection?.visibility != null;
  const sharing = useSharing(collectionId, owner && v014 && actions.online);
  if (!view || !collection || !owner) return null;

  const publicLink = `${client.baseUrl}/collections/${encodeURIComponent(collectionId)}`;
  const members = collection.collaborators.filter((c) => !c.is_owner);
  // v0.14 gives every collaborator a role (the owner's is `owner`); older servers have none.
  const hasRoles = collection.collaborators.some((c) => c.role);
  const roleText = (role: string | null | undefined) =>
    role === 'viewer' ? tr('collectionShare.roleViewer') : tr('collectionShare.roleEditor');
  const memberIds = new Set(collection.collaborators.map((c) => c.uuid));
  const candidates = (users.data ?? []).filter((u) => !memberIds.has(u.uuid));

  const send = async (uuid: string, name: string, role?: CollaboratorRole) => {
    const ok = await actions.share(collectionId, uuid, role);
    if (ok) Alert.alert(tr('collectionShare.invitationSent'), tr('collectionShare.nameWillSeeTripOnce', { name }));
  };

  const invite = (uuid: string, name: string) =>
    sheet.open(name, [
      ...(hasRoles
        ? [
            {
              label: tr('collectionShare.inviteToEdit'),
              hint: tr('collectionShare.editorHint'),
              icon: 'personAdd' as const,
              onPress: () => send(uuid, name, 'editor'),
            },
            {
              label: tr('collectionShare.inviteToView'),
              hint: tr('collectionShare.viewerHint'),
              icon: 'personAdd' as const,
              onPress: () => send(uuid, name, 'viewer'),
            },
          ]
        : [{ label: tr('collectionShare.invite'), icon: 'personAdd' as const, onPress: () => send(uuid, name) }]),
      {
        label: tr('collectionShare.withdrawInvitation'),
        icon: 'personRemove',
        onPress: () => actions.revokeInvite(collectionId, uuid),
      },
    ]);

  const remove = (uuid: string, name: string) =>
    Alert.alert(
      tr('collectionShare.removeNameConfirm', { name }),
      tr('collectionShare.tripDisappearsFromTheirPhones'),
      [
        { text: tr('common.cancel'), style: 'cancel' },
        { text: tr('common.remove'), style: 'destructive', onPress: () => void actions.unshare(collectionId, uuid) },
      ],
    );

  /** With roles: change what the collaborator may do, or remove them. */
  const manage = (uuid: string, name: string, role: string | null | undefined) =>
    hasRoles
      ? sheet.open(name, [
          role === 'viewer'
            ? {
                label: tr('collectionShare.allowEditing'),
                hint: tr('collectionShare.editorHint'),
                icon: 'edit',
                onPress: () => actions.setRole(collectionId, uuid, 'editor'),
              }
            : {
                label: tr('collectionShare.viewOnly'),
                hint: tr('collectionShare.viewerHint'),
                icon: 'visit',
                onPress: () => actions.setRole(collectionId, uuid, 'viewer'),
              },
          {
            label: tr('common.remove'),
            icon: 'personRemove',
            destructive: true,
            onPress: () => remove(uuid, name),
          },
        ])
      : remove(uuid, name);

  const settings = sharing.data;
  const visibility = (settings?.visibility ?? collection.visibility ?? 'private') as StoryVisibility;
  const publicLinks = !!settings?.allow_public_links;
  const groups = Object.fromEntries(
    STORY_GROUPS.map((g) => [g, !!(settings?.story_groups ?? collection.story_groups)?.[g]]),
  ) as Record<StoryGroup, boolean>;
  const page = `${client.baseUrl}/collections/${encodeURIComponent(collectionId)}`;
  const storyLink =
    visibility === 'unlisted' && settings?.share_secret
      ? `${page}?s=${encodeURIComponent(settings.share_secret)}`
      : page;
  const guestLink = (link: GuestLink) => `${page}?guest=${encodeURIComponent(link.token)}`;
  const activeLinks = (settings?.guest_links ?? []).filter((l) => l.is_active);
  const openPage = async (url: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      Alert.alert(tr('common.notAvailable'), tr('account.couldNotOpenWebsite'));
    }
  };

  const newGuestLink = (role: CollaboratorRole) =>
    sheet.open(tr('collectionShare.howLongShouldLinkWork'), [
      ...EXPIRIES.map((days) => ({
        label: days ? tr('collectionShare.forDays', { count: days }) : tr('collectionShare.untilRevoked'),
        onPress: async () => {
          const expires = days ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
          const label = role === 'viewer' ? tr('collectionShare.guestsViewing') : tr('collectionShare.guestsEditing');
          const result = await actions.createGuestLink(collectionId, role, label, expires);
          // The newest active link is the one just made: offer to send it at once.
          const made = result?.guest_links
            .filter((l) => l.is_active)
            .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0];
          if (made) void Share.share({ message: guestLink(made), url: guestLink(made) });
        },
      })),
    ]);

  const guestLinkActions = (link: GuestLink) =>
    sheet.open(link.label || tr('collectionShare.guestLink'), [
      {
        label: tr('collectionShare.sendLink'),
        icon: 'share',
        onPress: () => void Share.share({ message: guestLink(link), url: guestLink(link) }),
      },
      {
        label: tr('collectionShare.revokeLink'),
        hint: tr('collectionShare.revokeLinkHint'),
        icon: 'delete',
        destructive: true,
        onPress: () =>
          Alert.alert(tr('collectionShare.revokeLinkConfirm'), tr('collectionShare.revokeLinkHint'), [
            { text: tr('common.cancel'), style: 'cancel' },
            {
              text: tr('collectionShare.revokeLink'),
              style: 'destructive',
              onPress: () => void actions.revokeGuestLink(collectionId, link.id),
            },
          ]),
      },
    ]);

  const visibilityText = (v: StoryVisibility) =>
    ({
      private: tr('collectionShare.visibilityPrivate'),
      signed_in: tr('collectionShare.visibilitySignedIn'),
      unlisted: tr('collectionShare.visibilityUnlisted'),
      public: tr('collectionShare.visibilityPublic'),
    })[v];
  const visibilityHint = (v: StoryVisibility) =>
    ({
      private: tr('collectionShare.visibilityPrivateHint'),
      signed_in: tr('collectionShare.visibilitySignedInHint'),
      unlisted: tr('collectionShare.visibilityUnlistedHint'),
      public: tr('collectionShare.visibilityPublicHint'),
    })[v];
  const groupText = (g: StoryGroup) =>
    ({
      place_details: tr('collectionShare.storyPlaceDetails'),
      costs: tr('collectionShare.storyCosts'),
      reservations: tr('collectionShare.storyReservations'),
      attachments: tr('collectionShare.storyAttachments'),
      lodging_address: tr('collectionShare.storyLodgingAddress'),
      coordinates: tr('collectionShare.storyCoordinates'),
      gpx: tr('collectionShare.storyGpx'),
      note_text: tr('collectionShare.storyNoteText'),
      checklist_text: tr('collectionShare.storyChecklistText'),
    })[g];

  const storySections = (
    <>
      <FieldGroup.Section title={tr('collectionShare.story')}>
        {VISIBILITIES.map((v) => {
          const allowed = v === 'private' || v === 'signed_in' || v === visibility || publicLinks;
          return (
            <ListItem
              key={v}
              colors={rt.listColors}
              supportingText={<Sub>{visibilityHint(v)}</Sub>}
              trailing={
                <Icon
                  name={icons[visibility === v ? 'checked' : 'unchecked']}
                  size={22}
                  color={visibility === v ? colors.tint : colors.secondary}
                />
              }
              onPress={
                actions.online && allowed && v !== visibility
                  ? () => void actions.setVisibility(collectionId, v)
                  : undefined
              }>
              {allowed ? (
                visibilityText(v)
              ) : (
                // Not allowed on this server (public access off): greyed out, the footer says why.
                <Text textStyle={{ color: colors.secondary }}>{visibilityText(v)}</Text>
              )}
            </ListItem>
          );
        })}
        {visibility !== 'private' ? (
          <ListItem
            colors={rt.listColors}
            leading={<RowIcon name="share" />}
            supportingText={<Sub>{storyLink.replace(/^https?:\/\//, '')}</Sub>}
            onPress={() => void Share.share({ message: storyLink, url: storyLink })}>
            {tr('collectionShare.shareStoryLink')}
          </ListItem>
        ) : null}
        {actions.online ? (
          <ListItem
            colors={rt.listColors}
            leading={<RowIcon name="external" />}
            onPress={() => void openPage(`${page}?preview=story`)}>
            {tr('collectionShare.previewStory')}
          </ListItem>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
            {settings && !publicLinks ? tr('collectionShare.publicLinksOff') : tr('collectionShare.storyHint')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>

      {actions.online && settings ? (
        <FieldGroup.Section title={tr('collectionShare.whatReadersSee')}>
          {STORY_GROUPS.map((g) =>
            switchRow(rt, {
              label: groupText(g),
              value: groups[g],
              onChange: (on) => void actions.setStoryGroups(collectionId, { ...groups, [g]: on }),
            }),
          )}
          <FieldGroup.SectionFooter>
            <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
              {tr('collectionShare.whatReadersSeeHint')}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}

      {actions.online && settings ? (
        <FieldGroup.Section title={tr('collectionShare.guestLinks')}>
          {activeLinks.map((link) => (
            <ListItem
              key={link.id}
              colors={rt.listColors}
              leading={<RowIcon name="link" />}
              supportingText={
                <Sub>
                  {[
                    roleText(link.role),
                    link.expires_at
                      ? tr('collectionShare.validUntil', { date: formatDateTime(link.expires_at, view.timeZone) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Sub>
              }
              onPress={() => guestLinkActions(link)}>
              {link.label || tr('collectionShare.guestLink')}
            </ListItem>
          ))}
          {publicLinks ? (
            <>
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="add" />}
                supportingText={<Sub>{tr('collectionShare.viewerHint')}</Sub>}
                onPress={() => newGuestLink('viewer')}>
                {tr('collectionShare.newViewingLink')}
              </ListItem>
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="add" />}
                supportingText={<Sub>{tr('collectionShare.editorHint')}</Sub>}
                onPress={() => newGuestLink('editor')}>
                {tr('collectionShare.newEditingLink')}
              </ListItem>
            </>
          ) : null}
          <FieldGroup.SectionFooter>
            <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
              {publicLinks ? tr('collectionShare.guestLinksHint') : tr('collectionShare.guestLinksOff')}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
    </>
  );

  return (
    <>
      <Stack.Screen options={{ title: tr('common.share') }} />
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          <FieldGroup.Section title={tr('collectionShare.sharedWith')}>
            {members.length === 0 ? (
              <Text textStyle={{ color: colors.secondary }}>{tr('collectionShare.notSharedWithAnyoneYet')}</Text>
            ) : (
              members.map((m) => (
                <ListItem
                  key={m.uuid}
                  colors={rt.listColors}
                  leading={<RowIcon name="group" />}
                  supportingText={<Sub>{hasRoles ? `${m.username} · ${roleText(m.role)}` : m.username}</Sub>}
                  onPress={actions.online ? () => manage(m.uuid, fullName(m), m.role) : undefined}>
                  {fullName(m)}
                </ListItem>
              ))
            )}
          </FieldGroup.Section>

          {actions.online ? (
            <FieldGroup.Section title={tr('collectionShare.invite')}>
              {users.isLoading ? <Text textStyle={{ color: colors.secondary }}>{tr('common.loading')}</Text> : null}
              {users.isError ? (
                <Text textStyle={{ color: colors.secondary }}>{tr('collectionShare.userListNotAvailable')}</Text>
              ) : null}
              {candidates.map((u) => (
                <ListItem
                  key={u.uuid}
                  colors={rt.listColors}
                  leading={<RowIcon name="personAdd" />}
                  supportingText={<Sub>{u.username}</Sub>}
                  onPress={() => invite(u.uuid, fullName(u))}>
                  {fullName(u)}
                </ListItem>
              ))}
              {!users.isLoading && !users.isError && candidates.length === 0 ? (
                <Text textStyle={{ color: colors.secondary }}>{tr('collectionShare.noOneElseInvite')}</Text>
              ) : null}
              <FieldGroup.SectionFooter>
                <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
                  {tr('collectionShare.onlyAccountsWithPublicProfile')}
                </Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
          ) : null}

          {v014 ? storySections : null}
          {v014 ? null : (
            <FieldGroup.Section title={tr('common.visibility')}>
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="world" />}
                supportingText={<Sub>{tr('collectionShare.anyoneWithLinkCanSee')}</Sub>}
                trailing={
                  <Icon
                    name={icons[collection.is_public ? 'checked' : 'unchecked']}
                    size={22}
                    color={collection.is_public ? colors.tint : colors.secondary}
                  />
                }
                onPress={
                  actions.online ? () => void actions.setPublic(collectionId, !collection.is_public) : undefined
                }>
                {tr('common.public')}
              </ListItem>
              {collection.is_public ? (
                <ListItem
                  colors={rt.listColors}
                  leading={<RowIcon name="share" />}
                  supportingText={<Sub>{publicLink.replace(/^https?:\/\//, '')}</Sub>}
                  onPress={() => void Share.share({ message: publicLink, url: publicLink })}>
                  {tr('collectionShare.shareLink')}
                </ListItem>
              ) : null}
            </FieldGroup.Section>
          )}
        </FieldGroup>
      </Host>
      {sheet.sheet}
    </>
  );
}
