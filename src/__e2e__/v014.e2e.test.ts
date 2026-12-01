/**
 * @jest-environment node
 */
/**
 * Live check of the v0.14 features (#27) against a real AdventureLog v0.14+ server. Runs only with E2E_SERVER and
 * E2E_KEY_FILE set, and skips itself on older servers. Works in a throwaway collection, created and deleted again.
 *
 *   E2E_SERVER=https://… E2E_KEY_FILE=/path/to/key npx jest src/__e2e__/v014
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { createClient, normalizePath, type ApiClient } from '@/api/client';
import { compatIssues } from '@/api/compat';
import type { Collection } from '@/api/schemas';
import { fetchLoginOptions, mobileAuthCallback, mobileAuthRedirect, redeemMobileAuthCode } from '@/auth/serverLogin';
import { waitForJob } from '@/data/jobs';
import { buildCollectionView } from '@/data/selectors';

import { nodeFetch, nodeUpload } from './nodeFetch';

const server = process.env.E2E_SERVER;
const keyFile = process.env.E2E_KEY_FILE;
const run = server && keyFile ? describe : describe.skip;

jest.setTimeout(180_000);

run('v0.14 features against a real server', () => {
  let client: ApiClient;
  let current = false;
  let collectionId = '';
  const locations: string[] = [];
  const read = (): Promise<Collection> => client.getCollection(collectionId);
  const read_ = read;

  beforeAll(async () => {
    client = createClient({ serverUrl: server!, apiKey: readFileSync(keyFile!, 'utf8').trim() }, nodeFetch, nodeUpload);
    current = (await client.serverInfo()).generation === 'current';
    if (!current) return;
    const c = await client.edit.createCollection({
      name: 'Unterwegs Testsammlung (v0.14)',
      description: 'Automatischer Test, wird wieder gelöscht.',
      start_date: '2027-05-01',
      end_date: '2027-05-03',
    });
    collectionId = c.id;
  });

  afterAll(async () => {
    for (const id of locations) await client.edit.deleteLocation(id).catch(() => undefined);
    if (collectionId) await client.edit.deleteCollection(collectionId).catch(() => undefined);
  });

  afterEach(() => expect(compatIssues()).toEqual([]));

  it('plans day by day (#32)', async () => {
    if (!current) return;
    const temple = await client.edit.createLocation({ name: 'Tempel', collection: collectionId });
    const garden = await client.edit.createLocation({ name: 'Garten', collection: collectionId });
    locations.push(temple.id, garden.id);
    const note = await client.edit.createNote({
      name: 'Packliste',
      content: 'Socken',
      date: null,
      links: [],
      collection: collectionId,
    });
    let c = await read();
    expect(c.type).toBe('trip');
    expect(c.itinerary_days.map((d) => d.index)).toEqual([1, 2, 3]);

    const stop = await client.edit.addToItinerary({
      collection: collectionId,
      content_type: 'location',
      object_id: temple.id,
      date: '2027-05-01',
      order: 0,
    });
    await client.edit.updatePlacement(collectionId, stop.id, { is_optional: true });
    await client.edit.placeOffDay(collectionId, 'note', note.id, true);
    await client.edit.placeOffDay(collectionId, 'location', garden.id, false);
    c = await read();
    let view = buildCollectionView(c);
    expect(view.days[0].entries.map((e) => [e.key, e.placement?.optional])).toEqual([[stop.id, true]]);
    expect(view.tripWide.map((e) => e.kind)).toEqual(['note']);

    // Day actions: insert before day 1, duplicate the (now second) day, move it, delete one into Ideas.
    await client.edit.insertDay(collectionId, 1);
    c = await read();
    expect(c.itinerary_days).toHaveLength(4);
    view = buildCollectionView(c);
    const withTemple = view.days.find((d) => d.entries.some((e) => e.key === stop.id))!;
    expect(withTemple.number).toBe(2);
    await client.edit.duplicateDay(collectionId, withTemple.id!);
    c = await read();
    expect(c.itinerary_days).toHaveLength(5);
    expect(c.itinerary.filter((i) => i.object_id === temple.id && i.day_index)).toHaveLength(2);
    await client.edit.moveDay(collectionId, withTemple.id!, 5);
    view = buildCollectionView(await read());
    expect(view.days[4].entries.map((e) => e.key)).toEqual([stop.id]);
    await client.edit.deleteDay(collectionId, view.days[4].id!, null);
    c = await read();
    expect(c.itinerary_days).toHaveLength(4);
    expect(c.itinerary.find((i) => i.id === stop.id)).toMatchObject({ day_index: null, is_global: false });

    // Logging a day makes visits; shifting moves the dates.
    view = buildCollectionView(c);
    const copy = view.days.find((d) => d.entries.some((e) => e.kind === 'location'))!;
    // The copy is optional like the original, and optional stops are not logged.
    const copied = copy.entries.find((e) => e.kind === 'location')!;
    expect(copied.placement?.optional).toBe(true);
    await client.edit.updatePlacement(collectionId, copied.itineraryId!, { is_optional: false });
    await client.edit.logDay(collectionId, copy.id!);
    c = await read();
    expect(c.locations.find((l) => l.id === temple.id)?.visits.length).toBeGreaterThan(0);
    const start = c.start_date;
    await client.edit.shiftTrip(collectionId, 1);
    c = await read();
    expect(c.start_date).not.toBe(start);
    console.log(`day plan: ${c.itinerary_days.length} days from ${c.start_date}, ${c.itinerary.length} items`);
  });

  it('makes a folder without dates (#32)', async () => {
    if (!current) return;
    const folder = await client.edit.createCollection({
      name: 'Unterwegs Testordner (v0.14)',
      start_date: null,
      end_date: null,
      type: 'folder',
    });
    try {
      const c = await client.getCollection(folder.id);
      expect(c).toMatchObject({ type: 'folder', start_date: null });
      expect(buildCollectionView(c).days).toEqual([]);
    } finally {
      await client.edit.deleteCollection(folder.id);
    }
  });

  it('shares through visibility, story options and guest links (#33)', async () => {
    if (!current) return;
    let sharing = await client.sharing(collectionId);
    expect(sharing.visibility).toBe('private');
    await client.edit.updateCollection(collectionId, {
      visibility: 'signed_in',
      story_groups: { ...sharing.story_groups, costs: true },
    });
    sharing = await client.sharing(collectionId);
    expect(sharing).toMatchObject({ visibility: 'signed_in', story_groups: { costs: true } });
    expect((await read()).visibility).toBe('signed_in');

    const note = await client.edit.createNote({
      name: 'Geheim',
      content: 'x',
      date: null,
      links: [],
      is_private: true,
      collection: collectionId,
    });
    expect((await read()).notes.find((n) => n.id === note.id)?.is_private).toBe(true);

    if (sharing.allow_public_links) {
      sharing = await client.edit.createGuestLink(collectionId, { role: 'viewer', label: 'Familie' });
      const link = sharing.guest_links.find((l) => l.label === 'Familie')!;
      expect(link).toMatchObject({ role: 'viewer', is_active: true });
      await client.edit.revokeGuestLink(collectionId, link.id);
      expect((await client.sharing(collectionId)).guest_links.find((l) => l.id === link.id)?.is_active).toBe(false);
    } else {
      // Public access is off on this server: guest links are refused with the server's words.
      await expect(client.edit.createGuestLink(collectionId, { role: 'viewer' })).rejects.toThrow(/turned off/);
    }
    const user = await client.getUser();
    expect(['private', 'signed_in', 'public']).toContain(user.profile_visibility);
  });

  it('comments on the plan and lists what changed (#34)', async () => {
    if (!current) return;
    const day = (await read()).itinerary_days[0];
    const comment = await client.edit.postComment(collectionId, { body: 'Früh los?', day: day.id });
    const reply = await client.edit.postComment(collectionId, { body: 'Ja', parent: comment.id });
    let thread = await client.comments(collectionId);
    expect(thread.can_post).toBe(true);
    const top = thread.comments.find((c) => c.id === comment.id)!;
    expect(top).toMatchObject({ day: day.id, can_edit: true });
    expect(top.replies.map((r) => r.id)).toEqual([reply.id]);
    await client.edit.updateComment(reply.id, 'Ja, um 7');
    await client.edit.deleteComment(comment.id);
    thread = await client.comments(collectionId);
    expect(thread.comments.find((c) => c.id === comment.id)).toBeUndefined();

    const feed = await client.activity(collectionId);
    expect(feed.some((e) => e.verb === 'comment_added')).toBe(true);
    // Own comments never reach the own inbox.
    const inbox = await client.inbox();
    expect(inbox.comments.some((c) => c.id === comment.id)).toBe(false);
    await client.edit.markInboxSeen();
    expect((await client.inbox()).unread_count).toBe(0);
  });

  it('makes the Trip Book in the background (#35)', async () => {
    if (!current) return;
    const started = await client.edit.startPdf(collectionId, { paper: 'a4', photos: false, journal: true });
    const done = await waitForJob((id) => client.job(id), started, { intervalMs: 1000, timeoutMs: 120_000 });
    expect(done.download_url).toBeTruthy();
    const res = await nodeFetch(server!.replace(/\/+$/, '') + normalizePath(done.download_url!), {
      headers: { 'X-API-Key': readFileSync(keyFile!, 'utf8').trim() },
    });
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    console.log(`trip book: ${done.filename}, ${bytes.length} bytes`);
  });

  it('fills in an activity from a recording file (#36)', async () => {
    if (!current) return;
    const dir = mkdtempSync(join(tmpdir(), 'unterwegs-e2e-'));
    const at = (minute: number) => `2027-05-02T07:${String(minute).padStart(2, '0')}:00Z`;
    const points = [
      [35.0116, 135.7681, 50],
      [35.0126, 135.7701, 62],
      [35.0141, 135.7722, 80],
      [35.0159, 135.7745, 95],
    ];
    const tcx = `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Id>${at(0)}</Id><Lap StartTime="${at(0)}"><Track>${points
      .map(
        ([lat, lon, ele], i) =>
          `<Trackpoint><Time>${at(i * 5)}</Time><Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position><AltitudeMeters>${ele}</AltitudeMeters><HeartRateBpm><Value>${120 + i * 10}</Value></HeartRateBpm></Trackpoint>`,
      )
      .join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
    const path = join(dir, 'Morgenlauf.tcx');
    writeFileSync(path, tcx);
    const file = { uri: path, name: 'Morgenlauf.tcx', type: 'application/vnd.garmin.tcx+xml' };

    const read = await client.edit.analyzeActivityFile(file);
    expect(read.format).toBe('tcx');
    expect(read.point_count).toBe(4);
    expect(read.values.distance).toBeGreaterThan(0);
    expect(read.values.average_heart_rate).toBeGreaterThan(0);

    const day = (await read_()).itinerary_days[0];
    const saved = await client.edit.createDayActivity(day.id, { name: 'Morgenlauf', sport_type: 'Run' }, file);
    let c = await read_();
    const onDay = c.day_activities.find((a) => a.id === saved.id);
    expect(onDay).toMatchObject({ day: day.id, sport_type: 'Run' });
    expect(onDay?.distance).toBeGreaterThan(0);
    expect(
      buildCollectionView(c)
        .days.find((d) => d.id === day.id)
        ?.activities.map((a) => a.id),
    ).toEqual([saved.id]);

    // A new recording replaces the track; the name stays as given.
    const gpxPath = join(dir, 'Abend.gpx');
    writeFileSync(
      gpxPath,
      `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points
        .map(
          ([lat, lon, ele], i) =>
            `<trkpt lat="${lat}" lon="${lon}"><ele>${ele * 2}</ele><time>${at(i * 10)}</time></trkpt>`,
        )
        .join('')}</trkseg></trk></gpx>`,
    );
    await client.edit.replaceActivityFile(
      saved.id,
      { uri: gpxPath, name: 'Abend.gpx', type: 'application/gpx+xml' },
      {
        name: 'Morgenlauf (neu)',
      },
    );
    c = await read_();
    expect(c.day_activities.find((a) => a.id === saved.id)?.name).toBe('Morgenlauf (neu)');
    await client.edit.deleteActivity(saved.id);
  });

  it('copies places and lists planned stops in the calendar (#37)', async () => {
    if (!current) return;
    const original = await client.edit.createLocation({ name: 'Brücke', collection: collectionId });
    locations.push(original.id);
    // v0.14 names the target `collection`: the copy lands in the collection.
    const copy = await client.edit.duplicateLocation(original.id, collectionId);
    locations.push(copy.id);
    expect(copy.collections).toContain(collectionId);
    const own = await client.edit.copyLocationToAccount(original.id);
    locations.push(own.id);
    expect(own.collections ?? []).toEqual([]);

    const c = await read();
    const day = c.itinerary_days[0];
    await client.edit.addToItinerary({
      collection: collectionId,
      content_type: 'location',
      object_id: copy.id,
      date: day.date ?? `day-${day.index}`,
      order: 0,
    });
    const events = await client.calendar();
    expect(events.some((e) => e.type === 'stop' && e.resource_id === copy.id && e.collection_id === collectionId)).toBe(
      true,
    );
    // "Open in Immich" needs the Immich web app's address, when Immich is connected.
    const immich = (await client.integrations()).immich;
    if (immich?.exists) expect(immich.web_url ?? null).not.toBe(undefined);
  });

  it('signs in natively only where the server takes the app’s callback (#1)', async () => {
    if (!current) return;
    const options = await fetchLoginOptions(server!, nodeFetch);
    const provider = options.providers.find((p) => p.id)?.id;
    if (!provider) return;
    // Android: only the app's own callback; iOS also the server's default, which every v0.14 server takes.
    const android = await mobileAuthRedirect(server!, provider, nodeFetch, 'android');
    const ios = await mobileAuthRedirect(server!, provider, nodeFetch, 'ios');
    console.log(`native sign-in: android ${android ?? 'no'}, ios ${ios ?? 'no'}`);
    expect(ios).not.toBeNull();
    // A made-up code is refused before any session exists.
    await expect(
      redeemMobileAuthCode(server!, { code: 'x', verifier: 'y', redirectUri: mobileAuthCallback() }, nodeFetch),
    ).rejects.toThrow();
  });
});
