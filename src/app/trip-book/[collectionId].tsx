import { Button, FieldGroup, ListItem } from '@expo/ui';
import { File } from 'expo-file-system';
import { useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert } from 'react-native';

import type { PdfOptions } from '@/api/client';
import { requestErrorText } from '@/api/errors';
import { useClient, useCredentials } from '@/auth/session';
import { JobFailedError } from '@/data/jobs';
import { useCollectionView, useUser } from '@/data/queries';
import { isFolder } from '@/data/selectors';
import { useOnline } from '@/data/useOnlineAction';
import { tr } from '@/i18n';
import { deleteTripBook, makeTripBook, savedTripBook, type SavedTripBook } from '@/offline/tripBook';
import { missingCollection } from '@/ui/CollectionLoading';
import { formatUpdatedAt } from '@/ui/format';
import { Host } from '@/ui/Host';
import { RowIcon, switchRow, useRowTheme } from '@/ui/rows';
import { useSelect } from '@/ui/Select';
import { Sub } from '@/ui/Sub';
import { useColors } from '@/ui/theme';
import { Text } from '@/ui/Text';

/**
 * v0.14: the collection as a PDF made for travelling (a trip's Trip Book, a folder's Field Guide), kept on the phone
 * with the offline copy and opened without a connection. Making it (again) needs one: the server builds it in the
 * background.
 */
export default function TripBookScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const query = useCollectionView(collectionId);
  const credentials = useCredentials();
  const client = useClient();
  const online = useOnline();
  const user = useUser();
  const rt = useRowTheme();
  const colors = useColors();
  const serverUrl = credentials?.serverUrl ?? '';
  const [saved, setSaved] = useState<SavedTripBook | null>(() => savedTripBook(serverUrl, collectionId));
  const folder = query.view ? isFolder(query.view.collection) : false;
  const [paper, setPaper] = useState<'a4' | 'letter'>(
    saved?.options.paper ?? (user.data?.measurement_system === 'imperial' ? 'letter' : 'a4'),
  );
  const [photos, setPhotos] = useState(saved?.options.photos ?? true);
  const [journal, setJournal] = useState(saved?.options.journal ?? folder);
  const [status, setStatus] = useState<string | null>(null);
  const paperSelect = useSelect(rt, {
    title: tr('tripBook.paper'),
    label: tr('tripBook.paper'),
    value: paper,
    options: [
      { value: 'a4', label: 'A4' },
      { value: 'letter', label: 'Letter' },
    ],
    onChange: (v) => setPaper(v as 'a4' | 'letter'),
  });
  if (!query.view) return missingCollection(query, false);
  const name = query.view.collection.name;

  const make = async () => {
    if (!credentials || status) return;
    const options: PdfOptions = { paper, photos, journal };
    setStatus('queued');
    try {
      setSaved(await makeTripBook(client, credentials, collectionId, options, setStatus));
    } catch (e) {
      Alert.alert(
        tr('tripBook.couldNotMake'),
        e instanceof JobFailedError
          ? e.message
          : e instanceof Error && e.message === 'timeout'
            ? tr('tripBook.tookTooLong')
            : requestErrorText(e),
      );
    } finally {
      setStatus(null);
    }
  };

  const open = async () => {
    if (!saved) return;
    const file = new File(saved.uri);
    try {
      await file.preview({ title: name });
    } catch {
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: name });
    }
  };

  const remove = () =>
    Alert.alert(tr('tripBook.deleteConfirm'), undefined, [
      { text: tr('common.cancel'), style: 'cancel' },
      {
        text: tr('common.delete'),
        style: 'destructive',
        onPress: () => {
          deleteTripBook(serverUrl, collectionId);
          setSaved(null);
        },
      },
    ]);

  const title = folder ? tr('tripBook.fieldGuide') : tr('tripBook.tripBook');
  return (
    <>
      <Host style={{ flex: 1 }}>
        <FieldGroup>
          <FieldGroup.Section title={title}>
            {saved ? (
              <ListItem
                colors={rt.listColors}
                leading={<RowIcon name="pdf" />}
                supportingText={<Sub>{tr('tripBook.savedAt', { time: formatUpdatedAt(saved.savedAt) })}</Sub>}
                onPress={() => void open()}>
                {tr('tripBook.open')}
              </ListItem>
            ) : (
              <Text textStyle={{ color: colors.secondary }}>{tr('tripBook.notSavedYet')}</Text>
            )}
            <FieldGroup.SectionFooter>
              <Text textStyle={{ fontSize: 13, color: colors.secondary }}>
                {folder ? tr('tripBook.fieldGuideHint') : tr('tripBook.tripBookHint')}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <FieldGroup.Section title={tr('tripBook.options')}>
            {paperSelect.row}
            {switchRow(rt, {
              label: tr('tripBook.photos'),
              hint: tr('tripBook.photosHint'),
              value: photos,
              onChange: setPhotos,
            })}
            {switchRow(rt, {
              label: tr('tripBook.writingSpace'),
              hint: tr('tripBook.writingSpaceHint'),
              value: journal,
              onChange: setJournal,
            })}
            <Button
              label={
                status
                  ? status === 'running'
                    ? tr('tripBook.making')
                    : tr('tripBook.waiting')
                  : saved
                    ? tr('tripBook.makeAgain')
                    : tr('tripBook.makeAndKeep')
              }
              variant="text"
              disabled={!online || !!status}
              onPress={() => void make()}
            />
            {!online ? <Text textStyle={{ color: colors.secondary }}>{tr('tripBook.needsConnection')}</Text> : null}
          </FieldGroup.Section>
          {saved ? (
            <FieldGroup.Section>
              <ListItem colors={rt.listColors} leading={<RowIcon name="delete" />} onPress={remove}>
                {tr('tripBook.deleteFromPhone')}
              </ListItem>
            </FieldGroup.Section>
          ) : null}
        </FieldGroup>
      </Host>
      {paperSelect.sheet}
    </>
  );
}
