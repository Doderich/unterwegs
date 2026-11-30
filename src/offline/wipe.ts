import { Image } from 'expo-image';

import { deleteAllRegions } from '@/maps/offline';
import { clearExports } from '@/ui/serverFile';
import { clearEssentials } from '@/utilities/travelStore';
import { clearCurrencyHistory } from '@/utilities/currencyStore';

import { clearFileCache } from './fileCache';
import { clearKeyedImages } from './imageCache';
import { clearTripBooks } from './tripBook';

/**
 * Removes what the signed-in account left on the device besides the query cache: downloaded files and exports,
 * cached images and map areas. Runs once signed out (sign-out, account deletion, a revoked key), so the next account
 * or server starts clean. Each part is best effort; a failure never blocks signing in again.
 */
export async function wipeLocalData(): Promise<void> {
  try {
    clearEssentials();
  } catch {
    // Retried on the next start while signed out.
  }
  try {
    clearCurrencyHistory();
  } catch {
    // Retried on the next start while signed out.
  }
  try {
    clearFileCache();
    clearKeyedImages();
    clearExports();
    clearTripBooks();
  } catch {
    // Retried on the next start while signed out.
  }
  await Promise.allSettled([deleteAllRegions(), Image.clearDiskCache(), Image.clearMemoryCache()]);
}
