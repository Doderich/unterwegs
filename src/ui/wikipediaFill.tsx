import { ListItem } from '@expo/ui';
import { useState, type ReactElement } from 'react';
import { Alert } from 'react-native';

import type { ApiClient } from '@/api/client';
import { obviousArticle, searchWikipedia, type WikiArticle } from '@/api/wikipedia';
import { getLanguage, tr } from '@/i18n';

import type { useActionSheet } from './ActionSheet';
import { formatDistance } from './format';
import { RowIcon, type RowTheme } from './rows';
import { Sub } from './Sub';
import type { useTextPrompt } from './TextPrompt';

export type WikipediaFind = {
  /** The article's lead text, with its source line. */
  description: string;
  /** Its lead text alone, for a preview. */
  extract: string;
  title: string;
  /** The article's lead image, to add when the place is saved. */
  imageUrl: string | null;
};

type Place = { name: string; latitude?: number | null; longitude?: number | null };

/**
 * "Description from Wikipedia": looks for articles near the place and by its name (`api/wikipedia.ts`), lets the user
 * pick one unless the match is obvious, then asks the server for that exact article's text. The article's photo
 * comes along, for the editor to add on saving.
 */
export function useWikipediaFill(
  client: ApiClient,
  sheet: ReturnType<typeof useActionSheet>,
  prompt: ReturnType<typeof useTextPrompt>,
) {
  const [busy, setBusy] = useState(false);

  const fill = async (place: Place, onFound: (find: WikipediaFind) => void) => {
    const name = place.name.trim();
    if (!name || busy) return;
    setBusy(true);
    let articles: WikiArticle[] = [];
    try {
      articles = await searchWikipedia({ ...place, name, lang: getLanguage() });
    } catch {
      // Wikipedia itself out of reach: the server's own search by name is still worth a try.
    }
    const obvious = obviousArticle(articles, name);
    if (obvious || articles.length === 0) {
      await take(name, obvious, onFound);
      setBusy(false);
      return;
    }
    setBusy(false);
    sheet.open(tr('wikipediaFill.whichArticle'), [
      ...articles.map((a) => ({
        label: a.title,
        hint: [a.description, a.nearby ? formatDistance(a.distanceKm) : null].filter(Boolean).join(' · ') || undefined,
        icon: (a.nearby ? 'pin' : 'world') as 'pin' | 'world',
        onPress: () => void withBusy(() => take(a.title, a, onFound)),
      })),
      { label: tr('wikipediaFill.searchAnotherName'), icon: 'search', onPress: () => askName(place, onFound) },
    ]);
  };

  const withBusy = async (run: () => Promise<void>) => {
    setBusy(true);
    try {
      await run();
    } finally {
      setBusy(false);
    }
  };

  const askName = (place: Place, onFound: (find: WikipediaFind) => void) =>
    prompt.open({
      title: tr('wikipediaFill.searchWikipedia'),
      value: place.name,
      onSave: (text) => {
        // Let the prompt close before the article list opens. Another name only: no nearby articles.
        if (text.trim()) setTimeout(() => void fill({ name: text }, onFound), 400);
      },
    });

  /** The server's text for `title`; `article` (when picked) supplies the photo. */
  const take = async (title: string, article: WikiArticle | null, onFound: (find: WikipediaFind) => void) => {
    let page: Awaited<ReturnType<ApiClient['wikipediaDescription']>> = null;
    try {
      page = await client.wikipediaDescription(title, getLanguage());
    } catch {
      Alert.alert(tr('locationEdit.wikipediaNotReachable'), tr('common.notReachableRightNowTry'));
      return;
    }
    const extract = page?.extract?.trim();
    if (!extract) {
      Alert.alert(tr('common.nothingFound'), tr('locationEdit.wikipediaHasNoArticleOn', { name: title }));
      return;
    }
    const found = page?.title ?? title;
    const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
    let imageUrl = article && same(article.title, found) ? article.imageUrl : null;
    if (!article) imageUrl = await serverImage(found);
    onFound({
      extract,
      title: found,
      imageUrl,
      description: `${extract}\n\n${tr('locationEdit.sourceWikipediaTitle', { title: found })}`,
    });
  };

  /** Without a picked article: the server's image of the page it chose, if it has one. */
  const serverImage = async (title: string) => {
    try {
      const images = await client.wikipediaImages(title, getLanguage());
      return (images.find((i) => i.title === title) ?? null)?.source ?? null;
    } catch {
      return null;
    }
  };

  return { fill, busy };
}

/** The Wikipedia photo waiting for the save; tapping it leaves it out. */
export function pendingPhotoRow(t: RowTheme, find: WikipediaFind | null, onRemove: () => void): ReactElement | null {
  if (!find?.imageUrl) return null;
  return (
    <ListItem
      key="wikipedia-photo"
      colors={t.listColors}
      leading={<RowIcon name="addPhoto" />}
      supportingText={<Sub>{tr('wikipediaFill.tapToLeaveOut')}</Sub>}
      onPress={onRemove}>
      {tr('wikipediaFill.photoAddedOnSave', { title: find.title })}
    </ListItem>
  );
}
