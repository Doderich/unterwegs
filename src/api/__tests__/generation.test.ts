import { apiGeneration, authRoot, forgetServerInfo, recheckServerInfo, serverInfo } from '../generation';

const base = 'https://al.example';

function serverAnswering(...answers: (() => Response | Promise<Response>)[]) {
  let calls = 0;
  const impl = (async () => {
    const answer = answers[Math.min(calls, answers.length - 1)];
    calls++;
    return answer();
  }) as unknown as typeof fetch;
  return { impl, calls: () => calls };
}

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status });

beforeEach(() => forgetServerInfo());

describe('serverInfo', () => {
  it('recognises v0.14 by its version and keeps its capabilities', async () => {
    const { impl } = serverAnswering(json({ version: 'v0.14.0', capabilities: ['mobile_auth_v1', 3] }));
    await expect(serverInfo(base, impl)).resolves.toEqual({
      generation: 'current',
      version: 'v0.14.0',
      capabilities: ['mobile_auth_v1'],
    });
  });

  it.each([
    ['a 404', json({ detail: 'Not found.' }, 404)],
    ['an HTML page', () => new Response('<html></html>', { status: 200 })],
    ['JSON without a version', json({ public_url: base })],
  ])('treats %s as a legacy server', async (_, answer) => {
    expect(await apiGeneration(base, serverAnswering(answer).impl)).toBe('legacy');
  });

  it('asks once per server, also for concurrent callers', async () => {
    const server = serverAnswering(json({ version: 'v0.14.0' }));
    await Promise.all([apiGeneration(base, server.impl), apiGeneration(base, server.impl)]);
    await apiGeneration(base, server.impl);
    expect(server.calls()).toBe(1);
  });

  it('does not remember a network failure', async () => {
    const server = serverAnswering(
      () => Promise.reject(new TypeError('Network request failed')),
      json({ version: 'v0.14.0' }),
    );
    await expect(apiGeneration(base, server.impl)).rejects.toThrow('Network request failed');
    await expect(apiGeneration(base, server.impl)).resolves.toBe('current');
  });

  it('asks again after a 404, but at most once a minute', async () => {
    const server = serverAnswering(json({}, 404), json({ version: 'v0.14.0' }));
    expect(await apiGeneration(base, server.impl)).toBe('legacy');
    recheckServerInfo(base);
    expect(await apiGeneration(base, server.impl)).toBe('legacy');
    recheckServerInfo(base, Date.now() + 60_000);
    expect(await apiGeneration(base, server.impl)).toBe('current');
  });
});

it('puts the account endpoints where each generation has them', () => {
  expect(authRoot('legacy')).toBe('/auth');
  expect(authRoot('current')).toBe('/api/auth');
});
