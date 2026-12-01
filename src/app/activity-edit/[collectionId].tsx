import { FieldGroup, ListItem } from '@expo/ui';
import * as DocumentPicker from 'expo-document-picker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import type { ActivityInput, UploadFile } from '@/api/client';
import type { ActivityAnalysis } from '@/api/schemas';
import { useClient } from '@/auth/session';
import { requestErrorText } from '@/api/errors';
import { useCollectionView, useCurrentApi } from '@/data/queries';
import { useCollectionEdits } from '@/data/useCollectionEdits';
import { tr } from '@/i18n';
import { FormHost } from '@/ui/FormHost';
import { fileTitle, filledFromFile, recordingSummary, recordingType, typedDuration } from '@/ui/activityFile';
import { parseServerDuration, parseTypedDuration } from '@/ui/formValues';
import { androidToolbarIcon } from '@/ui/icons';
import { RowIcon, useRowTheme } from '@/ui/rows';
import { useSelect } from '@/ui/Select';
import { sportOptions } from '@/ui/sports';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';
import { useInitialInputFocus } from '@/ui/useInitialInputFocus';
import { TextInput } from '@/ui/TextInput';

/** Typed number with `,` or `.`; '' → null, invalid → undefined. */
const typedNumber = (text: string): number | null | undefined => {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/**
 * Create (`activityId` missing) or edit an activity of a visit, or on v0.14 of a day of the trip (`dayId`). A
 * recording file fills it in: GPX, and on v0.14 also FIT, TCX, KML and KMZ, read by the server for a review first;
 * on v0.14 the file of an existing activity can be replaced. Visit activities work offline (ADR 0016), day
 * activities and replacing a file need a connection.
 */
export default function ActivityEditScreen() {
  const { collectionId, locationId, visitId, dayId, activityId } = useLocalSearchParams<{
    collectionId: string;
    locationId?: string;
    visitId?: string;
    dayId?: string;
    activityId?: string;
  }>();
  const { view } = useCollectionView(collectionId);
  const edits = useCollectionEdits(view);
  const client = useClient();
  const v014 = useCurrentApi();
  const rt = useRowTheme();
  const colors = useColors();
  const visit = visitId
    ? view?.collection.locations.find((l) => l.id === locationId)?.visits.find((v) => v.id === visitId)
    : undefined;
  const activity = activityId
    ? (visit?.activities ?? view?.collection.day_activities ?? []).find((a) => a.id === activityId)
    : undefined;

  const focus = useInitialInputFocus(!activity);
  const [name, setName] = useState(activity?.name ?? '');
  const [sport, setSport] = useState(activity?.sport_type ?? 'Hike');
  const [distance, setDistance] = useState(activity?.distance ? String(Math.round(activity.distance / 100) / 10) : '');
  const [duration, setDuration] = useState(typedDuration(parseServerDuration(activity?.moving_time)));
  const [elevation, setElevation] = useState(
    activity?.elevation_gain ? String(Math.round(activity.elevation_gain)) : '',
  );
  const [gpx, setGpx] = useState<UploadFile | null>(null);
  const [analysis, setAnalysis] = useState<ActivityAnalysis | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  // Remounts the text fields when a file fills them in.
  const [filled, setFilled] = useState(0);
  const online = edits.can('dayActivity');
  const canReplace = v014 && online;
  const sportSelect = useSelect(rt, {
    title: tr('common.type'),
    label: tr('common.type'),
    value: sport,
    onChange: setSport,
    options: sportOptions(),
  });

  if (!view || (!visit && !dayId) || (activityId && !activity)) return null;

  const pickGpx = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    const type = recordingType(asset.name, v014);
    if (!type) {
      Alert.alert(
        v014 ? tr('activityEdit.notRecordingFile') : tr('activityEdit.notGpxFile'),
        v014 ? tr('activityEdit.chooseRecordingFile') : tr('activityEdit.pleaseChooseFileEndingIn'),
      );
      return;
    }
    const file = { uri: asset.uri, name: asset.name, type };
    setGpx(file);
    setAnalysis(null);
    if (!name.trim()) setName(fileTitle(asset.name));
    if (!v014 || !online) return;
    // v0.14 reads the file first, so its values can be checked before saving.
    setReading(true);
    try {
      const read = await client.edit.analyzeActivityFile(file);
      setAnalysis(read);
      const values = filledFromFile(read);
      if (values.name && (!name.trim() || name === fileTitle(asset.name))) setName(values.name);
      if (values.sport) setSport(values.sport);
      if (values.distance && !distance.trim()) setDistance(values.distance);
      if (values.duration && !duration.trim()) setDuration(values.duration);
      if (values.elevation && !elevation.trim()) setElevation(values.elevation);
      setFilled((n) => n + 1);
    } catch (e) {
      setGpx(null);
      Alert.alert(tr('activityEdit.notRecordingFile'), requestErrorText(e, { write: true }));
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    if (!name.trim() || saving) return;
    const km = typedNumber(distance);
    const metres = typedNumber(elevation);
    const time = parseTypedDuration(duration);
    if (km === undefined || metres === undefined || time === undefined) {
      Alert.alert(tr('activityEdit.checkInput'), tr('activityEdit.distanceClimbAsNumbersDuration'));
      return;
    }
    const input: ActivityInput = {
      name: name.trim(),
      sport_type: sport,
      distance: km == null ? null : Math.round(km * 1000),
      moving_time: time,
      elevation_gain: metres,
    };
    setSaving(true);
    let saved: unknown;
    if (dayId) saved = await edits.saveDayActivity(dayId, activity?.id ?? null, input, gpx ?? undefined);
    else if (visit) {
      saved = await edits.saveActivity(visit.id, activity?.id ?? null, input, gpx ?? undefined);
      // A new file for an existing activity goes up once the fields are saved (online, v0.14).
      if (saved && activity && gpx) saved = await edits.replaceActivityFile(activity.id, gpx);
    }
    setSaving(false);
    if (saved) router.back();
  };

  const confirmDelete = () =>
    activity &&
    Alert.alert(tr('common.deleteNameConfirm', { name: activity.name }), tr('activityEdit.withGpxTrack'), [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('common.delete'),
        style: 'destructive',
        onPress: async () => {
          const deleted = dayId ? await edits.deleteDayActivity(activity.id) : await edits.deleteActivity(activity.id);
          if (deleted) router.back();
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: activity ? tr('activityEdit.editActivity') : tr('activityEdit.newActivity') }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={androidToolbarIcon('check')}
          accessibilityLabel={tr('common.save')}
          disabled={!name.trim() || saving || reading || !edits.canEdit || (!!dayId && !online)}
          onPress={() => void save()}>
          {saving ? tr('common.saving') : tr('common.save')}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <FormHost>
        <FieldGroup>
          <FieldGroup.Section title={tr('common.name')}>
            <TextInput
              key={`name-${filled}`}
              defaultValue={name}
              onChangeText={setName}
              placeholder={tr('activityEdit.eGLoopAroundLake')}
              {...focus}
            />
            {sportSelect.row}
          </FieldGroup.Section>
          <FieldGroup.Section title={tr('activityEdit.figures')}>
            <TextInput
              key={`distance-${filled}`}
              defaultValue={distance}
              onChangeText={setDistance}
              placeholder={tr('activityEdit.distanceInKm')}
              keyboardType="decimal-pad"
            />
            <TextInput
              key={`duration-${filled}`}
              defaultValue={duration}
              onChangeText={setDuration}
              placeholder={tr('activityEdit.duration130OrMinutes')}
              keyboardType="numbers-and-punctuation"
            />
            <TextInput
              key={`elevation-${filled}`}
              defaultValue={elevation}
              onChangeText={setElevation}
              placeholder={tr('activityEdit.climbInMetres')}
              keyboardType="number-pad"
            />
          </FieldGroup.Section>
          {activity && !canReplace ? null : (
            <FieldGroup.Section title={v014 ? tr('activityEdit.recording') : tr('activityEdit.gpxTrack')}>
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="uploadFile" />}
                supportingText={
                  <Sub>
                    {reading
                      ? tr('activityEdit.readingFile')
                      : gpx
                        ? [gpx.name, analysis ? recordingSummary(analysis) : null].filter(Boolean).join(' · ')
                        : activity?.gpx_file
                          ? tr('activityEdit.replacesTrack')
                          : v014
                            ? tr('activityEdit.recordingFillsIn')
                            : tr('activityEdit.serverReadsElevationStartEnd')}
                  </Sub>
                }
                onPress={reading ? undefined : () => void pickGpx()}>
                {gpx
                  ? v014
                    ? tr('activityEdit.anotherRecording')
                    : tr('activityEdit.anotherGpxFile')
                  : v014
                    ? activity
                      ? tr('activityEdit.replaceRecording')
                      : tr('activityEdit.chooseRecording')
                    : tr('activityEdit.chooseGpxFile')}
              </ListItem>
              {dayId && !online ? (
                <FieldGroup.SectionFooter>
                  <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
                    {tr('common.editingNeedsInternetConnection')}
                  </Text>
                </FieldGroup.SectionFooter>
              ) : null}
            </FieldGroup.Section>
          )}
          {activity ? (
            <FieldGroup.Section>
              <ListItem
                colors={{ ...rt.listColors, contentColor: colors.danger }}
                leading={<RowIcon name="delete" color={colors.danger} />}
                onPress={confirmDelete}>
                <Text textStyle={{ color: colors.danger }}>{tr('activityEdit.deleteActivity')}</Text>
              </ListItem>
            </FieldGroup.Section>
          ) : null}
        </FieldGroup>
      </FormHost>
      {sportSelect.sheet}
    </>
  );
}
