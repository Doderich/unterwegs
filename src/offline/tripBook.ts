import { Directory, File, Paths } from 'expo-file-system';

import { authHeaders, normalizePath, normalizeServerUrl, type ApiClient, type Credentials, type PdfOptions } from '@/api/client';
import { downloadToFile } from '@/api/http';
import { waitForJob } from '@/data/jobs';

import { hostFolder } from './fileCache';

/**
 * The v0.14 Trip Book (a folder's Field Guide) kept with the offline copy (ADR 0007): made by the server in the
 * background, downloaded into the documents folder, one per collection and server, and opened without a connection.
 * Signing out deletes them (`clearTripBooks`).
 */
const ROOT = new Directory(Paths.document, 'trip-books');

export type SavedTripBook = { uri: string; savedAt: number; options: PdfOptions };

function filesFor(serverUrl: string, collectionId: string) {
  const folder = new Directory(ROOT, hostFolder(serverUrl));
  const name = collectionId.replace(/[^A-Za-z0-9-]+/g, '_');
  return { folder, pdf: new File(folder, `${name}.pdf`), meta: new File(folder, `${name}.json`) };
}

/** The saved Trip Book of a collection, or null. */
export function savedTripBook(serverUrl: string, collectionId: string): SavedTripBook | null {
  try {
    const { pdf, meta } = filesFor(serverUrl, collectionId);
    if (!pdf.exists || !(pdf.size ?? 0)) return null;
    let info: { savedAt?: number; options?: PdfOptions } = {};
    try {
      info = meta.exists ? JSON.parse(meta.textSync()) : {};
    } catch {
      // A missing note about it doesn't make the PDF unusable.
    }
    return { uri: pdf.uri, savedAt: info.savedAt ?? pdf.modificationTime ?? 0, options: info.options ?? {} };
  } catch {
    return null;
  }
}

/** Makes the Trip Book on the server, waits for it and keeps it on the phone, replacing an older one. */
export async function makeTripBook(
  client: ApiClient,
  credentials: Credentials,
  collectionId: string,
  options: PdfOptions,
  onStatus?: (status: string) => void,
): Promise<SavedTripBook> {
  const job = await waitForJob((id) => client.job(id), await client.edit.startPdf(collectionId, options), {
    onStatus,
  });
  if (!job.download_url) throw new Error('no download');
  const { folder, pdf, meta } = filesFor(credentials.serverUrl, collectionId);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  // Downloaded next to the old one first, so a failed download keeps the book there was.
  const next = new File(folder, `${pdf.name}.part`);
  if (next.exists) next.delete();
  const base = normalizeServerUrl(credentials.serverUrl);
  // `/api/jobs/{id}/download/`: called without the trailing slash, like every API path.
  const url = /^https?:\/\//.test(job.download_url) ? job.download_url : base + normalizePath(job.download_url);
  await downloadToFile(url, authHeaders(credentials.apiKey), next);
  if (pdf.exists) pdf.delete();
  next.move(pdf);
  const savedAt = Date.now();
  meta.write(JSON.stringify({ savedAt, options }));
  return { uri: pdf.uri, savedAt, options };
}

export function deleteTripBook(serverUrl: string, collectionId: string): void {
  const { pdf, meta } = filesFor(serverUrl, collectionId);
  if (pdf.exists) pdf.delete();
  if (meta.exists) meta.delete();
}

/** Every saved Trip Book, at sign-out. */
export function clearTripBooks(): void {
  if (ROOT.exists) ROOT.delete();
}
