import { FieldGroup, ListItem } from '@expo/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';

import type { Activity, Trail } from '@/api/schemas';
import {
  entryTitle,
  isDayPlan,
  isFolder,
  unscheduled,
  viewToday,
  type DayEntry,
  type UnscheduledItem,
} from '@/data/selectors';
import { tripCenter } from '@/data/recommendations';
import { useCollectionEdits } from '@/data/useCollectionEdits';
import { useCollectionContext } from '@/data/CollectionContext';
import { tr } from '@/i18n';
import { useActionSheet } from '@/ui/ActionSheet';
import { canBeTripWide, dayChoices, dayHeading } from '@/ui/dayPlan';
import { entryRow, openEntryDetail, openLodging, openNote, stayRow } from '@/ui/entries';
import { Sub } from '@/ui/Sub';
import { RowIcon, useRowTheme } from '@/ui/rows';
import { useColors, useListColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { Host } from '@/ui/Host';
import { typeScale } from '@/ui/typeScale';
import { CollectionLoading } from '@/ui/CollectionLoading';
import { usePhotoColumns, photoSection } from '@/ui/PhotoListItem';
import { RefreshableFieldGroup } from '@/ui/RefreshableFieldGroup';

type ListColors = ReturnType<typeof useListColors>;

/** `12,4 km` */
const km = (metres: number) => `${(metres / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;

/** An activity on a day itself (v0.14), e.g. a hike without one place. */
function activityRow(a: Activity, colors: ListColors, onPress?: () => void) {
  const sub = [a.sport_type, a.distance ? km(a.distance) : null].filter(Boolean).join(' · ');
  return (
    <ListItem
      key={`activity-${a.id}`}
      colors={colors}
      onPress={onPress}
      leading={<RowIcon name="walk" />}
      supportingText={sub ? <Sub>{sub}</Sub> : undefined}>
      {a.name}
    </ListItem>
  );
}

/** A trail on a day itself (v0.14); opens its link. */
function trailRow(t: Trail, colors: ListColors) {
  const link = t.link ?? t.wanderer_link;
  return (
    <ListItem
      key={`trail-${t.id}`}
      colors={colors}
      leading={<RowIcon name="link" />}
      supportingText={t.provider ? <Sub>{t.provider}</Sub> : undefined}
      onPress={link ? () => void Linking.openURL(link) : undefined}>
      {t.name}
    </ListItem>
  );
}

export default function DaysScreen() {
  const photoColumns = usePhotoColumns();
  const listColors = useListColors();
  const { view } = useCollectionContext();
  const colors = useColors();
  const rt = useRowTheme();
  const edits = useCollectionEdits(view);
  const sheet = useActionSheet(rt);
  const [generating, setGenerating] = useState(false);
  if (!view) return <CollectionLoading />;
  const today = viewToday(view).date;
  const open = unscheduled(view);
  const collectionId = view.collection.id;
  // v0.14 day plans: trip-wide stops, Ideas, and day actions (online).
  const dayPlan = isDayPlan(view.collection);
  const planActions = dayPlan && edits.can('dayPlan');
  const center = tripCenter(view.collection);

  const openItem = (u: UnscheduledItem) => {
    if (u.kind === 'note' || u.kind === 'checklist') openNote(collectionId, u.id);
    else if (u.kind === 'lodging') openLodging(collectionId, u.id);
    else router.push({ pathname: '/location/[collectionId]/[itemId]', params: { collectionId, itemId: u.id } });
  };
  const itemActions = (u: UnscheduledItem) =>
    sheet.open(u.title, [
      { label: tr('common.open'), icon: 'chevron', onPress: () => openItem(u) },
      ...(edits.canEdit
        ? [
            {
              label: tr('days.addDay'),
              icon: 'addToPlan' as const,
              onPress: () => {
                sheet.open(
                  tr('common.whichDayConfirm'),
                  dayChoices(view.days, (d) => edits.addToDay(d.key, u.kind, u.id)),
                );
                return false as const;
              },
            },
          ]
        : []),
      ...(planActions && canBeTripWide(u.kind)
        ? [
            {
              label: tr('dayEdit.toWholeTrip'),
              icon: 'luggage' as const,
              onPress: () => void edits.addTripWide(u.kind, u.id),
            },
          ]
        : []),
    ]);

  const tripWideActions = (entry: DayEntry) =>
    sheet.open(entryTitle(entry), [
      { label: tr('common.open'), icon: 'chevron', onPress: () => openEntryDetail(collectionId, entry) },
      ...(edits.canEdit
        ? [
            {
              label: tr('dayEdit.moveAnotherDay'),
              icon: 'moveDay' as const,
              onPress: () => {
                sheet.open(
                  tr('common.whichDayConfirm'),
                  dayChoices(view.days, (d) => edits.moveEntryToDay(d, entry)),
                );
                return false as const;
              },
            },
          ]
        : []),
      ...(planActions
        ? [
            {
              label: tr('dayEdit.toIdeas'),
              icon: 'addToPlan' as const,
              onPress: () => void edits.moveOffDay(entry, false),
            },
          ]
        : []),
    ]);

  const shiftDates = () =>
    sheet.open(tr('days.shiftDates'), [
      { label: tr('days.weekEarlier'), onPress: () => void edits.shiftTrip(-7) },
      { label: tr('days.dayEarlier'), onPress: () => void edits.shiftTrip(-1) },
      { label: tr('days.dayLater'), onPress: () => void edits.shiftTrip(1) },
      { label: tr('days.weekLater'), onPress: () => void edits.shiftTrip(7) },
    ]);

  const canGenerate =
    edits.can('autoGenerateItinerary') && view.collection.itinerary.length === 0 && !!view.collection.start_date;
  const generate = () =>
    Alert.alert(tr('days.fillDayPlanFromDatesConfirm'), tr('days.visitsGoOnTheirDays'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('days.fill'),
        onPress: async () => {
          setGenerating(true);
          const result = await edits.autoGenerateItinerary();
          setGenerating(false);
          if (result) Alert.alert(tr('days.entriesPlanned', { count: result.items.length }));
        },
      },
    ]);

  return (
    <>
      <Host style={{ flex: 1 }}>
        <RefreshableFieldGroup>
          {canGenerate ? (
            <FieldGroup.Section>
              <ListItem
                colors={listColors}
                leading={<RowIcon name="addToPlan" />}
                onPress={generating ? undefined : generate}>
                {generating ? tr('days.planning') : tr('days.fillDayPlanFromDates')}
              </ListItem>
              <FieldGroup.SectionFooter>
                <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
                  {tr('days.dayPlanEmptyEverythingWith')}
                </Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
          ) : null}
          {view.tripWide.length > 0 ? (
            <FieldGroup.Section title={tr('days.wholeTrip')}>
              {view.tripWide.map((entry) => entryRow(rt, entry, view, null, tripWideActions))}
              <FieldGroup.SectionFooter>
                <Text textStyle={{ fontSize: 13, color: colors.secondary }}>{tr('days.wholeTripHint')}</Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
          ) : null}
          {view.days.map((day) =>
            photoSection(
              { key: day.key },
              <>
                <FieldGroup.SectionHeader>
                  {/* Sentence case and a size up from the default section label, so a day reads as a heading. */}
                  <Text
                    textStyle={{
                      ...typeScale.supporting,
                      fontWeight: '600',
                      color: day.date === today ? colors.tint : colors.text,
                    }}>
                    {dayHeading(day, day.date === today)}
                  </Text>
                </FieldGroup.SectionHeader>
                {[
                  day.entries.map((entry) => entryRow(rt, entry, view, day.date, undefined, day.number)),
                  day.activities.map((a) =>
                    activityRow(
                      a,
                      listColors,
                      edits.canEdit && day.id
                        ? () =>
                            router.push({
                              pathname: '/activity-edit/[collectionId]',
                              params: { collectionId, dayId: day.id!, activityId: a.id },
                            })
                        : undefined,
                    ),
                  ),
                  day.trails.map((t) => trailRow(t, listColors)),
                  day.nightLodging &&
                  !day.entries.some((e) => e.kind === 'lodging' && e.lodging.id === day.nightLodging!.id)
                    ? stayRow(rt, view, day, day.nightLodging)
                    : null,
                ]}
                {day.entries.length === 0 &&
                !day.nightLodging &&
                day.activities.length === 0 &&
                day.trails.length === 0 ? (
                  <Text textStyle={{ color: colors.secondary }}>{tr('common.nothingPlanned')}</Text>
                ) : null}
              </>,
              photoColumns,
            ),
          )}
          {open.length > 0 ? (
            <FieldGroup.Section
              title={
                isFolder(view.collection)
                  ? tr('days.inFolder')
                  : dayPlan
                    ? tr('days.ideas')
                    : tr('common.notPlannedYet')
              }>
              {open.map((u) => (
                <ListItem
                  key={u.id}
                  colors={listColors}
                  leading={<RowIcon name={u.kind} color={colors.secondary} />}
                  onPress={() => itemActions(u)}>
                  {u.title}
                </ListItem>
              ))}
              {isFolder(view.collection) ? null : (
                <FieldGroup.SectionFooter>
                  <Text textStyle={{ fontSize: 13, color: colors.secondary }}>{tr('days.onNoDayYetTap')}</Text>
                </FieldGroup.SectionFooter>
              )}
            </FieldGroup.Section>
          ) : null}
          {center && edits.can('quickAdd') ? (
            <FieldGroup.Section>
              <ListItem
                colors={listColors}
                leading={<RowIcon name="nearby" />}
                supportingText={<Sub>{tr('days.recommendationsHint')}</Sub>}
                onPress={() =>
                  router.push({
                    pathname: '/nearby/[collectionId]',
                    params: {
                      collectionId,
                      lat: String(center.latitude),
                      lon: String(center.longitude),
                      name: view.collection.name,
                    },
                  })
                }>
                {tr('days.recommendationsNearTrip')}
              </ListItem>
            </FieldGroup.Section>
          ) : null}
          {planActions ? (
            <FieldGroup.Section>
              <ListItem colors={listColors} leading={<RowIcon name="add" />} onPress={() => void edits.insertDay(null)}>
                {tr('days.addDayAtEnd')}
              </ListItem>
              {view.collection.start_date ? (
                <ListItem colors={listColors} leading={<RowIcon name="time" />} onPress={shiftDates}>
                  {tr('days.shiftDates')}
                </ListItem>
              ) : null}
              <FieldGroup.SectionFooter>
                <Text textStyle={{ fontSize: 13, color: colors.secondary }}>{tr('days.dayActionsHint')}</Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
          ) : null}
        </RefreshableFieldGroup>
      </Host>
      {sheet.sheet}
    </>
  );
}
