import { createHash } from 'crypto';

import { forgetServerInfo } from '@/api/generation';

import { base64Url } from '../browserLogin';
import {
  DEFAULT_MOBILE_AUTH_CALLBACK,
  mobileAuthCallback,
  mobileAuthRedirect,
  mobileAuthUrl,
  parseMobileAuthResult,
  redeemMobileAuthCode,
  supportsMobileAuth,
} from '../serverLogin';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { scheme: 'unterwegs' } } }));

/** Native mobile sign-in on v0.14 (`mobile_auth_v1`, #1). */

const server = 'https://adventurelog.example.com';
const callback = 'unterwegs://login';

type Answer = { status: number; body?: unknown; location?: string };

/** A v0.14 server (with or without the capability) answering the other requests in order. */
function v014(capabilities: string[], ...answers: Answer[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/server-info'))
      return new Response(JSON.stringify({ version: 'v0.14.0', capabilities }), { status: 200 });
    calls.push({ url, init });
    const a = answers.shift() ?? { status: 204 };
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), {
      status: a.status,
      headers: a.location ? { location: a.location } : {},
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

beforeEach(() => forgetServerInfo());

it('returns to this build’s scheme', () => {
  expect(mobileAuthCallback()).toBe(callback);
});

it('starts at the server’s mobile page with a PKCE challenge', () => {
  expect(
    mobileAuthUrl(`${server}/`, {
      provider: 'oidc/authentik',
      challenge: 'c'.repeat(43),
      state: 's1',
      redirectUri: callback,
    }),
  ).toBe(
    `${server}/accounts/mobile/start/?provider=oidc%2Fauthentik&code_challenge=${'c'.repeat(43)}` +
      '&code_challenge_method=S256&state=s1&redirect_uri=unterwegs%3A%2F%2Flogin',
  );
});

it('makes S256 challenges the server accepts', () => {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => i * 7);
  const verifier = base64Url(bytes);
  expect(verifier).toBe(Buffer.from(bytes).toString('base64url'));
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(base64Url(Uint8Array.of(1, 2))).toBe(Buffer.from([1, 2]).toString('base64url'));
  // The server compares base64url(SHA-256(verifier)) without padding.
  expect(createHash('sha256').update(verifier).digest('base64url')).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

describe('whether native sign-in works', () => {
  it('needs the capability', async () => {
    const { impl, calls } = v014([]);
    await expect(supportsMobileAuth(server, 'oidc/authentik', impl, 'android')).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('works when the start page sends the browser on to the provider', async () => {
    const { impl, calls } = v014(['mobile_auth_v1'], {
      status: 302,
      location: '/accounts/oidc/authentik/login/?next=%2Faccounts%2Fmobile%2Fcomplete%2F',
    });
    await expect(supportsMobileAuth(server, 'oidc/authentik', impl, 'android')).resolves.toBe(true);
    expect(calls[0].init).toMatchObject({ redirect: 'manual' });
  });

  it('does not when the server doesn’t know this app’s callback (400) or refuses the provider', async () => {
    const unknown = v014(['mobile_auth_v1'], { status: 400 });
    await expect(supportsMobileAuth(server, 'oidc/authentik', unknown.impl, 'android')).resolves.toBe(false);
    forgetServerInfo();
    const refused = v014(['mobile_auth_v1'], { status: 302, location: `${callback}?error=invalid_request` });
    await expect(supportsMobileAuth(server, 'github', refused.impl, 'android')).resolves.toBe(false);
  });

  it('falls back to the server’s default callback on iOS only', async () => {
    const ios = v014(['mobile_auth_v1'], { status: 400 }, { status: 302, location: '/accounts/oidc/x/login/' });
    await expect(mobileAuthRedirect(server, 'oidc/x', ios.impl, 'ios')).resolves.toBe(DEFAULT_MOBILE_AUTH_CALLBACK);
    expect(ios.calls[1].url).toContain('redirect_uri=adventurelog%3A%2F%2Fauth%2Fcallback');
    forgetServerInfo();
    const android = v014(['mobile_auth_v1'], { status: 400 }, { status: 302, location: '/accounts/oidc/x/login/' });
    await expect(mobileAuthRedirect(server, 'oidc/x', android.impl, 'android')).resolves.toBeNull();
    expect(android.calls).toHaveLength(1);
  });
});

describe('the answer from the browser', () => {
  it('takes the code for this sign-in only', () => {
    expect(parseMobileAuthResult(`${callback}?code=abc&state=s1`, 's1', callback)).toEqual({ code: 'abc' });
    expect(parseMobileAuthResult(`${callback}?code=abc&state=other`, 's1', callback)).toEqual({ error: 'invalid' });
    expect(parseMobileAuthResult(`evil://login?code=abc&state=s1`, 's1', callback)).toEqual({ error: 'invalid' });
    expect(parseMobileAuthResult(`${callback}?error=access_denied&state=s1`, 's1', callback)).toEqual({
      error: 'access_denied',
    });
    expect(
      parseMobileAuthResult(
        `${callback}?error=invalid_request&error_description=No+such+provider&state=s1`,
        's1',
        callback,
      ),
    ).toEqual({ error: 'invalid', detail: 'No such provider' });
  });

  it('trades the code for a session that makes the device key', async () => {
    const { impl, calls } = v014(
      ['mobile_auth_v1'],
      { status: 200, body: { status: 200, meta: { is_authenticated: true, session_token: 'tok' } } },
      { status: 201, body: { key: 'al_new' } },
      { status: 204 },
    );
    await expect(
      redeemMobileAuthCode(server, { code: 'abc', verifier: 'v', redirectUri: callback }, impl),
    ).resolves.toBe('al_new');
    expect(calls.map((c) => c.url)).toEqual([
      `${server}/api/auth/mobile/token`,
      `${server}/api/account/api-keys`,
      `${server}/api/auth/app/v1/auth/session`,
    ]);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      code: 'abc',
      code_verifier: 'v',
      redirect_uri: callback,
    });
    expect(calls[1].init?.headers).toMatchObject({ 'X-Session-Token': 'tok' });
  });
});
