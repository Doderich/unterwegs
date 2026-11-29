/**
 * @jest-environment node
 */
/**
 * Live check of the API client against a real AdventureLog server (v0.13 or v0.14+). Runs only with E2E_SERVER and
 * E2E_KEY_FILE set. Reads everything the app reads and checks each response with the app's schemas; then writes in a
 * throwaway collection (created and deleted again) and marks / unmarks one region. Use a staging server or a test
 * account: the write part changes data.
 *
 *   E2E_SERVER=https://… E2E_KEY_FILE=/path/to/key npx jest src/__e2e__/serverApi
 */
import { readFileSync } from 'fs';

import { createClient, type ApiClient } from '@/api/client';
import { compatIssues } from '@/api/compat';

import { nodeFetch } from './nodeFetch';

const server = process.env.E2E_SERVER;
const keyFile = process.env.E2E_KEY_FILE;
const run = server && keyFile ? describe : describe.skip;

jest.setTimeout(180_000);

run('API client against a real server', () => {
  let client: ApiClient;

  beforeAll(() => {
    client = createClient({ serverUrl: server!, apiKey: readFileSync(keyFile!, 'utf8').trim() }, nodeFetch);
  });

  afterEach(() => {
    // A list that dropped entries or an unreadable response is recorded here instead of failing the call.
    expect(compatIssues()).toEqual([]);
  });

  it('detects the server generation', async () => {
    const info = await client.serverInfo();
    console.log(`server: ${info.generation} ${info.version ?? '(no version)'} [${info.capabilities.join(', ')}]`);
    expect(['legacy', 'current']).toContain(info.generation);
  });

  it('reads the account, keys and users', async () => {
    const user = await client.getUser();
    expect(user.username).toBeTruthy();
    expect((await client.listApiKeys()).length).toBeGreaterThan(0);
    await client.listUsers();
    const profile = await client.profile(user.username);
    expect(profile.user.username).toBe(user.username);
    expect((await client.profileStats(user.username)).location_count).toBeGreaterThanOrEqual(0);
  });

  it('reads every collection in full', async () => {
    const collections = await client.listCollections();
    expect(collections.length).toBeGreaterThan(0);
    for (const summary of collections) {
      const c = await client.getCollection(summary.id);
      expect(c.id).toBe(summary.id);
    }
    await client.archivedCollections();
    await client.listInvites();
  });

  it('reads the library, world and calendar', async () => {
    await client.listLocations();
    await client.listCategories();
    await client.categoriesWithCount();
    await client.calendar();
    const stats = await client.world.stats();
    expect(stats.total_countries).toBeGreaterThan(0);
    await client.world.pins();
    const countries = await client.world.countries();
    const country = countries.find((c) => c.num_visits > 0) ?? countries.find((c) => c.country_code === 'JP')!;
    const regions = await client.world.regions(country.country_code);
    expect(regions.length).toBeGreaterThan(0);
    await client.world.regionVisits(country.country_code);
    await client.world.cities(regions[0].id);
    await client.world.cityVisits(regions[0].id);
  });

  it('reads integrations', async () => {
    const integrations = await client.integrations();
    if (integrations.immich?.exists) {
      await client.integrationSettings('immich');
      await client.immich.albums();
    }
  });

  it('looks up places', async () => {
    const results = await client.searchPlaces('Kyoto');
    expect(results.length).toBeGreaterThan(0);
    const place = await client.reverseGeocode(35.0116, 135.7681);
    expect(place.country).toBeTruthy();
    await client.wikipediaDescription('Kyoto', 'de');
    await client.wikipediaImages('Kyoto', 'de');
  });

  it('downloads the calendar and a collection as ZIP', async () => {
    const [first] = await client.listCollections();
    for (const path of [await client.filePath('calendarIcs'), await client.filePath('collectionZip', first.id)]) {
      const res = await nodeFetch(client.baseUrl + path, {
        headers: { 'X-API-Key': readFileSync(keyFile!, 'utf8').trim() },
      });
      expect([path, res.status]).toEqual([path, 200]);
    }
  });

  it('writes in a throwaway collection', async () => {
    const c = await client.edit.createCollection({
      name: 'Unterwegs API-Test',
      description: 'Automatischer Test, wird wieder gelöscht.',
      start_date: '2027-03-01',
      end_date: '2027-03-03',
    });
    try {
      const note = await client.edit.createNote({
        name: 'Test',
        content: 'eins',
        date: '2027-03-02',
        links: [],
        collection: c.id,
      });
      await client.edit.updateNote(note.id, { content: 'zwei', collection: c.id });
      const checklist = await client.edit.createChecklist({
        name: 'Packen',
        items: [{ name: 'Pass', is_checked: false }],
        collection: c.id,
      });
      await client.edit.updateChecklist(checklist.id, {
        items: [{ name: 'Pass', is_checked: true }],
        collection: c.id,
      });
      const lodging = await client.edit.createLodging({ name: 'Ryokan', collection: c.id });
      await client.edit.updateLodging(lodging.id, { reservation_number: 'A1', collection: c.id });
      const location = await client.edit.createLocation({
        name: 'Tempel',
        latitude: 35.0394,
        longitude: 135.7292,
        collection: c.id,
      });

      const a = await client.edit.addToItinerary({
        collection: c.id,
        content_type: 'location',
        object_id: location.id,
        date: '2027-03-02',
        order: 0,
      });
      const b = await client.edit.addToItinerary({
        collection: c.id,
        content_type: 'lodging',
        object_id: lodging.id,
        date: '2027-03-02',
        order: 1,
      });
      await client.edit.reorderItinerary(c.id, [
        { id: b.id, date: '2027-03-02', order: 0 },
        { id: a.id, date: '2027-03-02', order: 1 },
      ]);
      await client.edit.reorderItinerary(c.id, [{ id: a.id, date: '2027-03-03', order: 0 }]);
      await client.edit.createDay({ collection: c.id, date: '2027-03-01', name: 'Anreise', description: 'Zug' });

      let full = await client.getCollection(c.id);
      expect(full.itinerary.find((i) => i.id === a.id)?.date).toBe('2027-03-03');
      expect(full.itinerary.find((i) => i.id === b.id)?.order).toBe(0);
      const day = full.itinerary_days.find((d) => d.date === '2027-03-01');
      expect(day?.name).toBe('Anreise');
      await client.edit.updateDay(c.id, day!.id, { name: 'Anreise!', description: 'Zug' });

      await client.edit.removeFromItinerary(c.id, b.id);
      full = await client.getCollection(c.id);
      expect(full.itinerary.map((i) => i.id)).toEqual([a.id]);
      expect(full.itinerary_days.find((d) => d.date === '2027-03-01')?.name).toBe('Anreise!');
      expect(full.notes.find((n) => n.id === note.id)?.content).toBe('zwei');
      expect(full.lodging.find((l) => l.id === lodging.id)?.reservation_number).toBe('A1');

      await client.edit.deleteLodging(lodging.id);
      await client.edit.deleteLocation(location.id);
    } finally {
      await client.edit.deleteCollection(c.id);
    }
  });

  it('marks and unmarks a region', async () => {
    const regions = await client.world.regions('IS');
    const region = regions[regions.length - 1];
    const visited = await client.world.regionVisits('IS');
    if (visited.some((v) => v.region === region.id)) return;
    await client.edit.markRegionVisited(region.id);
    expect((await client.world.regionVisits('IS')).some((v) => v.region === region.id)).toBe(true);
    await client.edit.unmarkRegionVisited(region.id);
    expect((await client.world.regionVisits('IS')).some((v) => v.region === region.id)).toBe(false);
  });
});
