import { useDescriptionRows } from '@/ui/useDescriptionRows';
import { FieldGroup, ListItem } from '@expo/ui';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';

import { findItem, useCollectionView, useIntegrations, useUser } from '@/data/queries';
import { readsAffectedBy } from '@/data/affected';
import { useClient } from '@/auth/session';
import { missingCollection } from '@/ui/CollectionLoading';
import { useOnline, useOnlineAction } from '@/data/useOnlineAction';
import { categoryLabel } from '@/data/categories';
import { locationSchedule } from '@/data/locationSchedule';
import { currentUserUuid, locationZone, ownsLocation, viewToday, type CollectionView } from '@/data/selectors';
import { isTrailLink, trailHref } from '@/data/trails';
import { useCollectionEdits } from '@/data/useCollectionEdits';
import { tr } from '@/i18n';
import { sunTimes } from '@/time/sun';
import { formatDayLabel, formatDuration, formatTime, localDate, visitTime } from '@/time/tz';
import { useActionSheet } from '@/ui/ActionSheet';
import { formatDistance, formatPrice } from '@/ui/format';
import { ratingOptions, ratingStars } from '@/ui/forms';
import { androidToolbarIcon, toolbarIcon } from '@/ui/icons';
import { useMediaUploads } from '@/ui/media';
import { filesSection } from '@/ui/resourceDetail';
import { infoRow, linkRows, mapsRow, openUrl, RowIcon, useOpenAttachment, useRowTheme } from '@/ui/rows';
import { useMoreSections } from '@/ui/MoreSection';
import { useSelect } from '@/ui/Select';
import { parseServerDuration } from '@/ui/formValues';
import { sportLabel } from '@/ui/sports';
import { useTextPrompt } from '@/ui/TextPrompt';
import { safeFileName, useServerFile } from '@/ui/serverFile';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';
import { resourceHeaderRows } from '@/ui/ResourceHeader';

export default function LocationScreen() {
  const { collectionId, itemId } = useLocalSearchParams<{ collectionId: string; itemId: string }>();
  const collection = useCollectionView(collectionId);
  const { view } = collection;
  const colors = useColors();
  const rt = useRowTheme();
  const opener = useOpenAttachment();
  const edits = useCollectionEdits(view);
  const sheet = useActionSheet(rt);
  const location = view ? findItem(view.collection, 'location', itemId) : undefined;
  const descriptionRows = useDescriptionRows(rt, location?.description);
  const media = useMediaUploads(rt, edits, sheet, 'location', itemId, location?.name);
  const integrations = useIntegrations();
  const online = useOnline();
  const account = useUser();
  const client = useClient();
  const action = useOnlineAction();
  const serverFile = useServerFile();
  const prompt = useTextPrompt(rt);
  const rating = ratingStars(location?.rating);
  const more = useMoreSections(rt);
  const ratingSelect = useSelect(rt, {
    title: tr('common.rating'),
    value: String(rating),
    options: ratingOptions(),
    onChange: (v) => location && void edits.rate(location, v === '0' ? null : Number(v)),
  });
  if (!view || !location) return missingCollection(collection, !!location);

  const plannedDays = view.days.filter((d) =>
    d.entries.some((e) => e.kind === 'location' && e.location.id === location.id),
  );
  const schedule = locationSchedule(view, plannedDays, location.visits);
  const category = location.category ? categoryLabel(location.category) : null;
  const meta = [category, location.is_visited ? tr('common.visited') : null].filter(Boolean).join(' · ');
  const price = formatPrice(location.price, location.price_currency);
  const today = viewToday(view).date;
  const visitedToday = schedule.some((s) => s.date === today && s.visitId);
  // v0.14: the place on the map of the user's Immich, and copying someone else's place into one's own account.
  const immichWeb = integrations.data?.immich?.web_url?.replace(/\/+$/, '');
  const immichMap =
    immichWeb && location.latitude != null && location.longitude != null
      ? `${immichWeb}/map#15/${location.latitude}/${location.longitude}`
      : null;
  const someoneElses =
    view.collection.audience != null &&
    !ownsLocation(location, currentUserUuid(view.collection, account.data?.uuid), true);
  const sun = sunRows(view, location.latitude, location.longitude, schedule, locationZone(view, location));
  const activities = location.visits.flatMap((v) =>
    v.activities.map((a) => ({ ...a, visitId: v.id, visitDate: v.start_date })),
  );

  /** Name, then link: the server needs a link for every trail that isn't from Wanderer. */
  const addTrail = () =>
    prompt.open({
      title: tr('location.newTrail'),
      value: '',
      placeholder: tr('location.eGPhilosophersPath'),
      onSave: (name) => {
        if (!name.trim()) return;
        // Let the first sheet close before the second opens.
        setTimeout(
          () =>
            prompt.open({
              title: tr('location.linkTrail'),
              value: '',
              placeholder: tr('location.httpsKomootAlltrails'),
              onSave: (link) =>
                isTrailLink(link)
                  ? edits.saveTrail(location.id, null, { name: name.trim(), link: link.trim() })
                  : Alert.alert(tr('location.linkMissing'), tr('location.trailNeedsLinkEG')),
            }),
          400,
        );
      },
    });

  const trailActions = (t: (typeof location.trails)[number]) => {
    const link = trailHref(t);
    if (!edits.canEdit) return link ? openUrl(link) : undefined;
    sheet.open(t.name, [
      ...(link ? [{ label: tr('common.open'), icon: 'external' as const, onPress: () => openUrl(link) }] : []),
      {
        label: tr('common.rename'),
        icon: 'edit',
        onPress: () =>
          prompt.open({
            title: tr('location.renameTrail'),
            value: t.name,
            onSave: (name) => edits.saveTrail(location.id, t.id, { name }),
          }),
      },
      {
        label: link ? tr('location.changeLink') : tr('location.addLink'),
        icon: 'link',
        onPress: () =>
          prompt.open({
            title: tr('location.linkTrail'),
            value: t.link ?? '',
            placeholder: 'https://…',
            onSave: (l) =>
              isTrailLink(l)
                ? edits.saveTrail(location.id, t.id, { name: t.name, link: l.trim() })
                : Alert.alert(tr('location.linkMissing'), tr('location.trailNeedsLinkEG')),
          }),
      },
      {
        label: tr('common.delete'),
        icon: 'delete',
        destructive: true,
        onPress: () =>
          Alert.alert(tr('common.deleteNameConfirm', { name: t.name }), tr('common.cantUndone'), [
            { text: tr('common.cancel'), style: 'cancel' },
            { text: tr('common.delete'), style: 'destructive', onPress: () => void edits.deleteTrail(t.id) },
          ]),
      },
    ]);
  };

  const editActivity = (visitId: string, activityId?: string) =>
    router.push({
      pathname: '/activity-edit/[collectionId]',
      params: { collectionId, locationId: location.id, visitId, ...(activityId ? { activityId } : {}) },
    });
  const addActivity = () => {
    const visits = location.visits.filter((v) => v.start_date);
    if (visits.length === 1) return editActivity(visits[0].id);
    sheet.open(
      tr('location.whichVisitConfirm'),
      visits.map((v) => ({
        label: formatDayLabel(visitTime(v.start_date!, v.end_date, v.timezone ?? view.timeZone).date),
        hint: v.notes ?? undefined,
        onPress: () => editActivity(v.id),
      })),
    );
  };

  const editVisit = (visitId?: string) =>
    router.push({
      pathname: '/visit-edit/[collectionId]/[locationId]',
      params: { collectionId, locationId: location.id, ...(visitId ? { visitId } : {}) },
    });

  const plannedSection = (
    <FieldGroup.Section title={tr('location.plannedVisited')}>
      {schedule.map((s) =>
        infoRow(rt, {
          key: s.key,
          icon: s.offItinerary ? 'visit' : 'days',
          label: s.label,
          value: s.value,
          onPress: s.visitId && edits.canEdit ? () => editVisit(s.visitId!) : undefined,
        }),
      )}
      {visitedToday || !edits.canEdit ? null : (
        <ListItem
          colors={rt.listColors}
          leading={<RowIcon name="visit" />}
          onPress={() => void edits.addVisitToday(location)}>
          {tr('location.visitedToday')}
        </ListItem>
      )}
      {edits.canEdit ? (
        <ListItem colors={rt.listColors} leading={<RowIcon name="add" />} onPress={() => editVisit()}>
          {tr('common.addVisit')}
        </ListItem>
      ) : null}
    </FieldGroup.Section>
  );

  // Planning extras sit behind one "Mehr anzeigen" row, so the facts needed on the road stay on the first screen.
  const immichSection =
    integrations.data?.immich?.exists && online ? (
      <FieldGroup.Section key="immich">
        <ListItem
          colors={rt.listColors}
          leading={<RowIcon name="library" />}
          onPress={() =>
            router.push({
              pathname: '/immich/[collectionId]/[locationId]',
              params: { collectionId, locationId: location.id },
            })
          }>
          {tr('location.addPhotoFromImmich')}
        </ListItem>
      </FieldGroup.Section>
    ) : null;
  const trailsSection =
    location.trails.length || edits.canEdit ? (
      <FieldGroup.Section key="trails" title={tr('location.trails')}>
        {location.trails.map((t) => (
          <ListItem
            key={t.id}
            colors={rt.listColors}
            leading={<RowIcon name="walk" />}
            supportingText={
              t.link || t.provider ? (
                <Sub>{t.provider || t.link?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}</Sub>
              ) : undefined
            }
            onPress={() => trailActions(t)}>
            {t.name}
          </ListItem>
        ))}
        {edits.canEdit ? (
          <ListItem colors={rt.listColors} leading={<RowIcon name="add" />} onPress={addTrail}>
            {tr('location.addTrail')}
          </ListItem>
        ) : null}
      </FieldGroup.Section>
    ) : null;
  const activitiesSection =
    activities.length || (edits.canEdit && location.visits.length) ? (
      <FieldGroup.Section key="activities" title={tr('location.activities')}>
        {activities.map((a) => (
          <ListItem
            key={a.id}
            colors={rt.listColors}
            leading={<RowIcon name="walk" />}
            supportingText={
              <Sub>
                {[
                  sportLabel(a.sport_type),
                  formatDistance(a.distance != null ? a.distance / 1000 : null),
                  parseServerDuration(a.moving_time)
                    ? formatDuration(Math.round(parseServerDuration(a.moving_time)! / 60))
                    : null,
                  a.elevation_gain ? `↑ ${Math.round(a.elevation_gain)} m` : null,
                  a.visitDate ? formatDayLabel(localDate(a.visitDate, view.timeZone)) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Sub>
            }
            onPress={() =>
              sheet.open(a.name, [
                ...(a.gpx_file
                  ? [
                      {
                        label: tr('location.openGpxTrack'),
                        icon: 'file' as const,
                        onPress: () =>
                          void opener.open({
                            id: a.id,
                            file: a.gpx_file!,
                            name: `${a.name}.gpx`,
                            extension: 'gpx',
                          }),
                      },
                    ]
                  : []),
                ...(edits.canEdit
                  ? [
                      {
                        label: tr('common.edit'),
                        icon: 'edit' as const,
                        onPress: () => editActivity(a.visitId, a.id),
                      },
                    ]
                  : []),
              ])
            }>
            {a.name}
          </ListItem>
        ))}
        {edits.canEdit && location.visits.length ? (
          <ListItem colors={rt.listColors} leading={<RowIcon name="add" />} onPress={addActivity}>
            {tr('location.addActivity')}
          </ListItem>
        ) : null}
      </FieldGroup.Section>
    ) : null;
  const sunSection = sun.length ? (
    <FieldGroup.Section key="sun" title={tr('location.sun')}>
      {sun.map((s) => infoRow(rt, { key: s.date, icon: 'sun', label: s.label, value: s.value }))}
    </FieldGroup.Section>
  ) : null;
  const ratingSection = (
    <FieldGroup.Section key="rating" title={tr('common.rating')}>
      {ratingSelect.row}
    </FieldGroup.Section>
  );
  const tagsSection = location.tags?.length ? (
    <FieldGroup.Section key="tags" title={tr('location.tags')}>
      <Text textStyle={{ color: colors.secondary }}>{location.tags.join(' · ')}</Text>
    </FieldGroup.Section>
  ) : null;

  return (
    <>
      <Stack.Screen options={{ title: location.category?.display_name ?? tr('common.place') }} />
      {edits.canEdit ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={androidToolbarIcon('edit')}
            accessibilityLabel={tr('common.edit')}
            onPress={() =>
              router.push({ pathname: '/location-edit/[collectionId]', params: { collectionId, itemId: location.id } })
            }>
            {tr('common.edit')}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Button
            icon={toolbarIcon('more') as never}
            accessibilityLabel={tr('media.photosAndFiles')}
            onPress={media.openActions}
          />
        </Stack.Toolbar>
      ) : null}
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          <FieldGroup.Section>
            {resourceHeaderRows(rt, {
              images: location.images,
              title: location.name,
              subtitle: meta,
              icon: 'location',
              collectionId,
            })}
          </FieldGroup.Section>

          {plannedSection}

          <FieldGroup.Section title={tr('common.place')}>
            {mapsRow(rt, {
              label: location.name,
              address: location.location,
              latitude: location.latitude,
              longitude: location.longitude,
            })}
            {immichMap ? (
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="library" />}
                supportingText={<Sub>{tr('location.photosTakenHere')}</Sub>}
                onPress={() => openUrl(immichMap)}>
                {tr('location.openInImmich')}
              </ListItem>
            ) : null}
            {online && location.latitude != null && location.longitude != null ? (
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="nearby" />}
                onPress={() =>
                  router.push({
                    pathname: '/nearby/[collectionId]',
                    params: {
                      collectionId,
                      lat: String(location.latitude),
                      lon: String(location.longitude),
                      name: location.name,
                    },
                  })
                }>
                {tr('location.discoverNearby')}
              </ListItem>
            ) : null}
            {online ? (
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="share" />}
                onPress={() => {
                  const share = (aspect: string) => () =>
                    void serverFile.share(
                      `/api/locations/${location.id}/share-image/${aspect}`,
                      safeFileName(`${location.name}-${aspect}`, 'png'),
                      'image/png',
                      location.name,
                    );
                  sheet.open(tr('common.shareAsImage'), [
                    { label: tr('common.square'), icon: 'image', onPress: share('square') },
                    { label: tr('common.portraitStory'), icon: 'image', onPress: share('story') },
                    { label: tr('location.landscape'), icon: 'image', onPress: share('landscape') },
                  ]);
                }}>
                {serverFile.busy ? tr('location.creatingImage') : tr('common.shareAsImage')}
              </ListItem>
            ) : null}
            {online && someoneElses ? (
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="copy" />}
                supportingText={<Sub>{tr('location.copyToAccountHint')}</Sub>}
                onPress={() =>
                  Alert.alert(
                    tr('location.copyToAccountConfirm', { name: location.name }),
                    tr('location.copyToAccountHint'),
                    [
                      { text: tr('common.cancel'), style: 'cancel' },
                      {
                        text: tr('location.copy'),
                        onPress: async () => {
                          const copy = await action.run(
                            () => client.edit.copyLocationToAccount(location.id),
                            readsAffectedBy({ location: location.id }),
                          );
                          if (copy) Alert.alert(tr('location.copiedToAccount'), tr('location.copiedToAccountHint'));
                        },
                      },
                    ],
                  )
                }>
                {tr('location.copyToAccount')}
              </ListItem>
            ) : null}
          </FieldGroup.Section>

          {location.description || location.link || price ? (
            <FieldGroup.Section title={tr('location.info')}>
              {price ? infoRow(rt, { icon: 'price', label: tr('common.price'), value: price }) : null}
              {descriptionRows}
              {location.link ? linkRows(rt, { label: tr('common.website'), url: location.link }) : null}
            </FieldGroup.Section>
          ) : null}

          {filesSection(rt, opener, tr('common.attachments'), location.attachments)}
          {more([
            { title: 'Immich', node: immichSection },
            { title: tr('location.trails'), node: trailsSection },
            { title: tr('location.activities'), node: activitiesSection },
            { title: tr('location.sun'), node: sunSection },
            { title: tr('common.rating'), node: ratingSection },
            { title: tr('location.tags'), node: tagsSection },
          ])}
        </FieldGroup>
      </Host>
      {sheet.sheet}
      {ratingSelect.sheet}
      {prompt.sheet}
    </>
  );
}

/**
 * Sunrise and sunset for each date the location is planned or visited (else today), computed on the phone and
 * shown in the location's own zone (`locationZone`).
 */
function sunRows(
  view: CollectionView,
  latitude: number | null | undefined,
  longitude: number | null | undefined,
  schedule: { date: string | null }[],
  zone: string,
) {
  if (latitude == null || longitude == null) return [];
  // Days without a date have no sun times.
  const dates = schedule.length ? schedule.flatMap((s) => (s.date ? [s.date] : [])) : [localDate(new Date(), zone)];
  return dates.map((date) => {
    const sun = sunTimes(date, latitude, longitude);
    const value =
      sun.kind === 'normal'
        ? tr('location.sunriseRiseSunsetSet', {
            rise: formatTime(sun.sunrise, zone),
            set: formatTime(sun.sunset, zone),
          })
        : sun.kind === 'midnight-sun'
          ? tr('location.midnightSun')
          : tr('location.polarNight');
    return { date, label: formatDayLabel(date), value };
  });
}
