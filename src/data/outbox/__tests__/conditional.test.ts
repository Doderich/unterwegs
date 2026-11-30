import { createClient } from '@/api/client';
import type { Collection } from '@/api/schemas';
import { etagFor, isUuid, newUuid } from '@/api/sync';

import { sendOp } from '../model';
import type { OutboxOp } from '../types';
import { texts } from '../__fixtures__/fakes';

/** v0.14 (#31): writes based on a version (`If-Match`) and ids chosen by the app. */

const caps = { conditional: true, clientIds: true };
const base = { id: 'op', createdAt: 0, attempts: 0, collectionId: 'c1' };
const NOTE_TIME = '2026-11-01T10:00:00.123456Z';
const LODGING_TIME = '2026-11-02T08:00:00Z';

function collection(): Collection {
  return {
    id: 'c1',
    name: 'Trip',
    updated_at: '2026-11-01T00:00:00Z',
    notes: [{ id: 'n1', name: 'Packing', content: 'Socks', date: null, updated_at: NOTE_TIME }],
    checklists: [
      {
        id: 'l1',
        name: 'Before leaving',
        date: null,
        updated_at: '2026-11-01T09:00:00Z',
        items: [
          { id: 'i1', name: 'Passports', is_checked: false },
          { id: 'i2', name: 'Chargers', is_checked: false },
        ],
      },
    ],
    locations: [],
    lodging: [{ id: 'h1', name: 'Hotel', check_in: null, updated_at: LODGING_TIME, images: [], attachments: [] }],
    transportations: [],
    itinerary: [],
    itinerary_days: [],
  } as unknown as Collection;
}

type Answer = { status: number; body: unknown };

/** A v0.14 server: requests are recorded; `answers` are used in order, then the request body comes back. */
function server(host: string, answers: Answer[] = []) {
  const requests: { method: string; url: string; body: Record<string, unknown> | null; ifMatch?: string }[] = [];
  const client = createClient({ serverUrl: `https://${host}.example.org`, apiKey: 'al_test' }, async (input, init) => {
    if (String(input).endsWith('/api/server-info'))
      return new Response(
        JSON.stringify({ version: 'v0.14.0', capabilities: ['conditional_writes_v1', 'client_ids_v1'] }),
      );
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ method: init?.method ?? 'GET', url: String(input), body, ifMatch: headers['If-Match'] });
    const answer = answers.shift();
    if (answer) return new Response(JSON.stringify(answer.body), { status: answer.status });
    const items = Array.isArray(body?.items)
      ? (body.items as object[]).map((item, i) => ({ id: `item-${i}`, ...item }))
      : [];
    return new Response(JSON.stringify({ id: 'server-id', name: 'x', ...body, items }));
  });
  return { client, requests };
}

describe('the version tag', () => {
  it('is updated_at in microseconds since 1970, as the server makes it', () => {
    expect(etagFor('2026-10-31T16:20:12.828705Z')).toBe(`"${Date.UTC(2026, 9, 31, 16, 20, 12) * 1000 + 828705}"`);
    expect(etagFor('1970-01-01T00:00:01Z')).toBe('"1000000"');
    expect(etagFor('1970-01-01T01:00:00.5+01:00')).toBe('"500000"');
    expect(etagFor(null)).toBeNull();
    expect(etagFor('yesterday')).toBeNull();
  });

  it('gives new objects UUIDs', () => {
    const id = newUuid();
    expect(isUuid(id)).toBe(true);
    expect(newUuid()).not.toBe(id);
    expect(isUuid('temp-1')).toBe(false);
  });
});

describe('notes on v0.14', () => {
  const input = { name: 'Packing', content: 'Socks, hats', date: null, links: [] };
  const op: OutboxOp = { ...base, type: 'updateNote', noteId: 'n1', baseUpdatedAt: NOTE_TIME, input };

  it('sends the version the edit started from and lets the server decide', async () => {
    const { client, requests } = server('note-ok');
    // The offline copy is older than the server's note, but the server takes the write: no copy.
    const fresh = collection();
    fresh.notes[0].updated_at = '2026-11-05T00:00:00Z';
    await expect(sendOp({ client, texts, caps }, op, fresh)).resolves.toEqual({ status: 'sent' });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: 'PATCH', ifMatch: etagFor(NOTE_TIME) });
  });

  it('keeps both texts when the server refuses the write (412)', async () => {
    const { client, requests } = server('note-412', [
      { status: 412, body: { code: 'precondition_failed', current: { id: 'n1', updated_at: '2026-11-03T00:00:00Z' } } },
    ]);
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({
      status: 'conflict',
      notice: 'copied as Packing (offline)',
    });
    expect(requests[1]).toMatchObject({ method: 'POST', body: { name: 'Packing (offline)' } });
  });
});

describe('form edits on v0.14', () => {
  const op: OutboxOp = {
    ...base,
    type: 'updateObject',
    objectKind: 'lodging',
    objectId: 'h1',
    patch: { check_in: '2026-12-01T06:00:00Z' },
    base: { check_in: null },
  };

  it('sends the merged fields based on the version merged with', async () => {
    const { client, requests } = server('lodging-ok');
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({ status: 'sent' });
    expect(requests[0]).toMatchObject({ ifMatch: etagFor(LODGING_TIME), body: { check_in: '2026-12-01T06:00:00Z' } });
  });

  it('merges again with the record from a 412, keeping what someone else wrote meanwhile', async () => {
    const now = { id: 'h1', name: 'Grand Hotel', check_in: '2026-12-01T05:00:00Z', updated_at: '2026-11-04T00:00:00Z' };
    const { client, requests } = server('lodging-412', [{ status: 412, body: { current: now } }]);
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({
      status: 'conflict',
      notice: 'kept on Hotel',
    });
    // The second merge finds check_in changed by someone else: nothing left to send.
    expect(requests).toHaveLength(1);
  });

  it('sends again on the new version when the other change was elsewhere', async () => {
    const now = { id: 'h1', name: 'Grand Hotel', check_in: null, updated_at: '2026-11-04T00:00:00Z' };
    const { client, requests } = server('lodging-retry', [{ status: 412, body: { current: now } }]);
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({ status: 'sent' });
    expect(requests[1]).toMatchObject({
      ifMatch: etagFor('2026-11-04T00:00:00Z'),
      body: { name: 'Grand Hotel', check_in: '2026-12-01T06:00:00Z' },
    });
  });
});

describe('checklists on v0.14', () => {
  it('applies a tick to the list as it is after a 412', async () => {
    const now = {
      id: 'l1',
      name: 'Before leaving',
      updated_at: '2026-11-04T00:00:00Z',
      items: [
        { id: 'x1', name: 'Passports', is_checked: false },
        { id: 'x2', name: 'Chargers', is_checked: true },
        { id: 'x3', name: 'Snacks', is_checked: false },
      ],
    };
    const { client, requests } = server('checklist-412', [{ status: 412, body: { current: now } }]);
    const op: OutboxOp = {
      ...base,
      type: 'checklist',
      checklistId: 'l1',
      change: { kind: 'toggle', itemId: 'i1', name: 'Passports', checked: true },
    };
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({ status: 'sent' });
    expect(requests[1].ifMatch).toBe(etagFor('2026-11-04T00:00:00Z'));
    expect(requests[1].body?.items).toEqual([
      { name: 'Passports', is_checked: true },
      { name: 'Chargers', is_checked: true },
      { name: 'Snacks', is_checked: false },
    ]);
  });
});

describe('objects created offline on v0.14', () => {
  it('keep the id the app gave them, also on a retry', async () => {
    const tempId = newUuid();
    const { client, requests } = server('create', [{ status: 200, body: { id: tempId, name: 'Hotel' } }]);
    const op: OutboxOp = {
      ...base,
      attempts: 1,
      type: 'createObject',
      objectKind: 'lodging',
      tempId,
      input: { name: 'Hotel' },
    };
    // A retry with a lodging of the same name already there still asks the server, by id.
    await expect(sendOp({ client, texts, caps }, op, collection())).resolves.toEqual({
      status: 'sent',
      created: { tempId, id: tempId },
    });
    expect(requests[0].body).toMatchObject({ id: tempId, name: 'Hotel' });
  });

  it('send no id the server would not take', async () => {
    const { client, requests } = server('create-legacy-id');
    const op: OutboxOp = { ...base, type: 'createChecklist', tempId: 'temp-1', name: 'L', date: null };
    await sendOp({ client, texts, caps }, op, collection());
    expect(requests[0].body).not.toHaveProperty('id');
  });
});
