import * as Crypto from 'expo-crypto';

/**
 * What v0.14 offers a client that writes from an offline copy (`conditional_writes_v1`, `client_ids_v1` in
 * `/api/server-info`). The server tags a record with its `updated_at` in microseconds since 1970, quoted
 * (`core/sync.py`), so the app can make the tag of the version it saw from the offline copy without asking.
 */

export const CONDITIONAL_WRITES = 'conditional_writes_v1';
export const CLIENT_IDS = 'client_ids_v1';

/** `2026-10-31T16:20:12.828705Z` → `"1793463612828705"`; null when the time can't be read. */
export function etagFor(updatedAt: string | null | undefined): string | null {
  if (!updatedAt) return null;
  const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i.exec(updatedAt.trim());
  if (!m) return null;
  const seconds = Date.parse(`${m[1]}${m[3] ?? 'Z'}`);
  if (Number.isNaN(seconds)) return null;
  const micros = Number((m[2] ?? '').padEnd(6, '0').slice(0, 6));
  return `"${seconds * 1000 + micros}"`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Only a UUID can be sent as a client-chosen id. */
export const isUuid = (value: string) => UUID.test(value);

/** A random version 4 UUID from the platform's secure random numbers. */
export function newUuid(): string {
  try {
    const id = Crypto.randomUUID();
    if (typeof id === 'string' && isUuid(id)) return id;
  } catch {
    // Below.
  }
  {
    const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
  }
}
