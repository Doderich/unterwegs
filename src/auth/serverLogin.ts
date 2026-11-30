import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import { z } from 'zod';

import { normalizeServerUrl } from '@/api/client';
import { apiGeneration, authRoot, forgetServerInfo, serverInfo } from '@/api/generation';
import { keyedFetch } from '@/api/http';
import { tr } from '@/i18n';

/*
 * Logins that end in an API key for this device. Legacy servers (v0.13): the website's SvelteKit proxy adds CSRF
 * itself and strips Set-Cookie, but forwards a `sessionid` cookie we send. allauth's app-client session token is
 * the Django session key, so it works as that cookie for `POST /auth/api-keys/`. v0.14 accepts the token as
 * `X-Session-Token` on its own API (`POST /api/account/api-keys`). See `@/api/generation`.
 */

export class LoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoginError';
  }
}

const providerSchema = z.object({
  name: z.string(),
  url: z.string(),
  usage_required: z.boolean().nullish(),
  /** v0.14: how the server names the provider for native sign-in (`oidc/authentik`, `github`). */
  id: z.string().nullish(),
});
const providersSchema = z.array(providerSchema);
/** v0.14 `GET /api/auth/config`. */
const authConfigSchema = z.object({ social_providers: z.array(providerSchema).default([]) });

export type LoginOptions = {
  /** SSO providers: in the browser sheet (native sign-in on v0.14, or the server's login page), else a WebView. */
  providers: { name: string; url: string; id?: string }[];
  /** False when the server enforces SSO (`FORCE_SOCIALACCOUNT_LOGIN`). */
  passwordAllowed: boolean;
};

export async function fetchLoginOptions(
  serverUrl: string,
  fetchImpl: typeof fetch = keyedFetch,
): Promise<LoginOptions> {
  const base = normalizeServerUrl(serverUrl);
  // The start of every sign-in: ask the server afresh, it may have been upgraded since the app last asked.
  forgetServerInfo(base);
  let current: boolean;
  try {
    current = (await apiGeneration(base, fetchImpl)) === 'current';
  } catch {
    throw new LoginError(tr('common.cantReachServer'));
  }
  const path = current ? '/api/auth/config' : '/auth/social-providers';
  const res = await fetchImpl(`${base}${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new LoginError(tr('common.cantReachServer'));
  const body: unknown = await res.json().catch(() => null);
  const parsed = current
    ? authConfigSchema.transform((c) => c.social_providers).safeParse(body)
    : providersSchema.safeParse(body);
  if (!parsed.success) throw new LoginError(tr('serverLogin.isntAdventurelogServer'));
  return {
    providers: parsed.data.map((p) => ({ name: p.name, url: p.url, ...(p.id ? { id: p.id } : {}) })),
    passwordAllowed: !parsed.data.some((p) => p.usage_required),
  };
}

/** `Unterwegs · Pixel 8` – shown in the website's API key list. */
export function deviceKeyName(): string {
  return `Unterwegs · ${Device.deviceName ?? Device.modelName ?? 'Handy'}`;
}

export type PasswordLoginResult = { status: 'ok'; apiKey: string } | { status: 'mfa'; sessionToken: string };

type AllauthBody = {
  meta?: { session_token?: string };
  data?: { flows?: { id: string; is_pending?: boolean }[] };
};

async function json(res: Response): Promise<unknown> {
  return res.json().catch(() => null);
}

export async function passwordLogin(
  serverUrl: string,
  username: string,
  password: string,
  fetchImpl: typeof fetch = keyedFetch,
): Promise<PasswordLoginResult> {
  const base = normalizeServerUrl(serverUrl);
  const root = authRoot(await apiGeneration(base, fetchImpl));
  const res = await fetchImpl(`${base}${root}/app/v1/auth/login`, {
    method: 'POST',
    credentials: 'omit',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
  });
  const body = (await json(res)) as AllauthBody | null;
  const token = body?.meta?.session_token;
  if (res.status === 200 && token) return { status: 'ok', apiKey: await createKeyFromSession(base, token, fetchImpl) };
  if (res.status === 401 && token && body?.data?.flows?.some((f) => f.id === 'mfa_authenticate' && f.is_pending)) {
    return { status: 'mfa', sessionToken: token };
  }
  if (res.status === 400 || res.status === 401) {
    const code = (body as { errors?: { code?: string }[] } | null)?.errors?.[0]?.code;
    throw new LoginError(
      code === 'username_password_mismatch'
        ? tr('serverLogin.wrongUsernameOrPassword')
        : tr('serverLogin.signinFailedDoesAccountHave'),
    );
  }
  throw new LoginError(tr('common.cantReachServer'));
}

export async function confirmMfa(
  serverUrl: string,
  sessionToken: string,
  code: string,
  fetchImpl: typeof fetch = keyedFetch,
): Promise<string> {
  const base = normalizeServerUrl(serverUrl);
  const root = authRoot(await apiGeneration(base, fetchImpl));
  const res = await fetchImpl(`${base}${root}/app/v1/auth/2fa/authenticate`, {
    method: 'POST',
    credentials: 'omit',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
    body: JSON.stringify({ code: code.replace(/\s/g, '') }),
  });
  const body = (await json(res)) as AllauthBody | null;
  if (!res.ok) throw new LoginError(tr('serverLogin.wrongOrExpiredCode'));
  return createKeyFromSession(base, body?.meta?.session_token ?? sessionToken, fetchImpl);
}

/** Creates this device's API key with a logged-in session, then ends the session. */
export async function createKeyFromSession(
  base: string,
  sessionToken: string,
  fetchImpl: typeof fetch = keyedFetch,
): Promise<string> {
  const current = (await apiGeneration(base, fetchImpl)) === 'current';
  const res = await fetchImpl(`${base}${current ? '/api/account/api-keys' : '/auth/api-keys'}`, {
    method: 'POST',
    credentials: 'omit',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(current ? { 'X-Session-Token': sessionToken } : { Cookie: `sessionid=${sessionToken}` }),
    },
    body: JSON.stringify({ name: deviceKeyName() }),
  });
  const body = (await json(res)) as { key?: string } | null;
  if (!res.ok || !body?.key) throw new LoginError(tr('serverLogin.signedInButServerDidnt'));
  await fetchImpl(`${base}${current ? '/api/auth' : '/auth'}/app/v1/auth/session`, {
    method: 'DELETE',
    credentials: 'omit',
    // Without a JSON content type the website's proxy rejects the DELETE as a cross-site form (403).
    headers: { 'Content-Type': 'application/json', 'X-Session-Token': sessionToken },
  }).catch(() => undefined);
  return body.key;
}

/**
 * Injected into the SSO WebView once it is back on the website: if the session is logged in, create
 * this device's key (same-origin, the proxy adds CSRF), post it to the app and end the web session.
 * `/api/server-info` exists from v0.14 on, which moved these endpoints under `/api/`.
 */
export function ssoKeyScript(keyName: string): string {
  return `(function () {
  if (window.__unterwegsKey) return;
  window.__unterwegsKey = true;
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var json = { Accept: 'application/json' };
  fetch('/api/server-info', { credentials: 'omit', headers: json })
    .then(function (r) { return r.ok ? r.json() : null; })
    .catch(function () { return null; })
    .then(function (info) {
      var current = !!(info && typeof info.version === 'string');
      var me = current ? '/api/account' : '/auth/user-metadata/';
      var keys = current ? '/api/account/api-keys' : '/auth/api-keys/';
      var session = current ? '/api/auth/browser/v1/auth/session' : '/auth/browser/v1/auth/session';
      return fetch(me, { credentials: 'include', headers: json }).then(function (r) {
        if (!r.ok) { window.__unterwegsKey = false; post({ signedOut: true }); return null; }
        return fetch(keys, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ name: ${JSON.stringify(keyName)} })
        }).then(function (k) { return k.json(); }).then(function (k) {
          if (!k || !k.key) { post({ error: 'no-key' }); return; }
          post({ key: k.key });
          fetch(session, { method: 'DELETE', credentials: 'include' }).catch(function () {});
        });
      });
    })
    .catch(function (e) { window.__unterwegsKey = false; post({ error: String(e) }); });
})(); true;`;
}

/** The WebView is back on the website (not the login pages or the identity provider). */
export function isBackOnWebsite(url: string, serverUrl: string): boolean {
  const base = normalizeServerUrl(serverUrl);
  if (!url.startsWith(base + '/') && url !== base) return false;
  const path = url.slice(base.length) || '/';
  return !/^\/(login|accounts|auth|signup)(\/|\?|$)/.test(path);
}

/*
 * Browser-sheet SSO: when the server serves `server/unterwegs-login.html` at BROWSER_LOGIN_PATH, the
 * app can sign in through the system browser (passkeys work there) instead of the WebView.
 */
export const BROWSER_LOGIN_PATH = '/unterwegs/login.html';
export const BROWSER_LOGIN_CALLBACK = 'unterwegs://login';
const BROWSER_LOGIN_MARKER = 'unterwegs-login-v1';
/** Pages with this marker also return the key encrypted (`seal` → `sealed`). */
const SEALED_LOGIN_MARKER = 'unterwegs-login-v2';

/**
 * How the server's login page can hand the key back: `sealed` encrypts it for this sign-in, `plain` puts it in the
 * callback as is. On Android another app can register `unterwegs://` and catch the callback, so only `sealed`
 * counts there; iOS delivers it to the calling app only (ASWebAuthenticationSession).
 */
export type BrowserLoginMode = 'sealed' | 'plain' | false;

/** Whether the server serves the login page for the browser sheet, and in which mode. */
export async function supportsBrowserLogin(
  serverUrl: string,
  fetchImpl: typeof fetch = keyedFetch,
  platform: string = Platform.OS,
): Promise<BrowserLoginMode> {
  // The deployed browser handoff returns to the production scheme. Staging uses the WebView
  // until that server page supports its own callback, so it cannot open the family app.
  if (Constants.expoConfig?.scheme === 'unterwegs-staging') return false;
  try {
    const res = await fetchImpl(`${normalizeServerUrl(serverUrl)}${BROWSER_LOGIN_PATH}`, { credentials: 'omit' });
    if (!res.ok) return false;
    const page = await res.text();
    if (page.includes(SEALED_LOGIN_MARKER)) return 'sealed';
    return page.includes(BROWSER_LOGIN_MARKER) && platform !== 'android' ? 'plain' : false;
  } catch {
    return false;
  }
}

/**
 * The provider's login URL, sending allauth on to the login page after SSO. `seal` (base64url AES-256 key) asks
 * the page to encrypt the key with it.
 */
export function browserLoginUrl(providerUrl: string, state: string, keyName: string, seal?: string): string {
  // Built by hand: React Native's URL / URLSearchParams lack setters and parts of the parser.
  const next =
    `${BROWSER_LOGIN_PATH}?state=${encodeURIComponent(state)}&name=${encodeURIComponent(keyName)}` +
    (seal ? `&seal=${encodeURIComponent(seal)}` : '');
  return `${providerUrl}${providerUrl.includes('?') ? '&' : '?'}next=${encodeURIComponent(next)}`;
}

export type BrowserLoginResult =
  { key: string } | { sealed: string } | { error: 'signed-out' | 'no-key' | 'network' | 'invalid' };

function queryParams(query: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const part of query.split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      params.set(decodeURIComponent(part.slice(0, i)), decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' ')));
    } catch {
      // Malformed escape: ignore the pair.
    }
  }
  return params;
}

/**
 * Reads `unterwegs://login?state=…&key=…` (or `sealed=…` when the app sent a `seal`); anything with the wrong state
 * is rejected, and so is a plain key when a sealed one was asked for.
 */
export function parseBrowserLoginResult(url: string, state: string, sealed = false): BrowserLoginResult {
  if (!url.startsWith(`${BROWSER_LOGIN_CALLBACK}?`)) return { error: 'invalid' };
  const params = queryParams(url.slice(BROWSER_LOGIN_CALLBACK.length + 1).split('#')[0]);
  if (!state || params.get('state') !== state) return { error: 'invalid' };
  const box = params.get('sealed');
  if (sealed && box) return /^[A-Za-z0-9_-]+$/.test(box) ? { sealed: box } : { error: 'invalid' };
  const key = params.get('key');
  if (key) return sealed ? { error: 'invalid' } : { key };
  const error = params.get('error');
  return { error: error === 'signed-out' || error === 'no-key' || error === 'network' ? error : 'invalid' };
}

/*
 * Native mobile sign-in (v0.14, `mobile_auth_v1`): the system browser sheet signs in with the provider on the
 * server's own pages, the server hands a one-time code to the app's callback, and the app trades it, with the PKCE
 * verifier, for an app session (`POST /api/auth/mobile/token`) that creates this device's key. The callback must be
 * in the server's `MOBILE_AUTH_REDIRECT_URIS`; servers without it keep the other ways.
 */
export const MOBILE_AUTH_CAPABILITY = 'mobile_auth_v1';

/** Where the server sends the browser back: this build's scheme (`unterwegs://login`, staging its own). */
export function mobileAuthCallback(): string {
  return `${Constants.expoConfig?.scheme ?? 'unterwegs'}://login`;
}

/** `/accounts/mobile/start/?…`: where the browser sheet starts a native sign-in with `provider`. */
export function mobileAuthUrl(
  serverUrl: string,
  {
    provider,
    challenge,
    state,
    redirectUri,
  }: { provider: string; challenge: string; state: string; redirectUri: string },
): string {
  const q = (k: string, v: string) => `${k}=${encodeURIComponent(v)}`;
  return (
    `${normalizeServerUrl(serverUrl)}/accounts/mobile/start/?` +
    [
      q('provider', provider),
      q('code_challenge', challenge),
      q('code_challenge_method', 'S256'),
      q('state', state),
      q('redirect_uri', redirectUri),
    ].join('&')
  );
}

/** The callback every v0.14 server takes unless configured otherwise (`MOBILE_AUTH_REDIRECT_URIS`). */
export const DEFAULT_MOBILE_AUTH_CALLBACK = 'adventurelog://auth/callback';

/**
 * The callbacks to try, in order: this app's own, then on iOS the server's default. The iOS browser sheet hands its
 * callback to the app that opened it whatever the scheme, so the default works there without the server knowing
 * Unterwegs; the PKCE verifier keeps a code that went elsewhere useless. Android delivers a callback only to an app
 * registered for its scheme, so it uses the app's own.
 */
export function mobileAuthCallbacks(platform: string = Platform.OS): string[] {
  return platform === 'ios' ? [mobileAuthCallback(), DEFAULT_MOBILE_AUTH_CALLBACK] : [mobileAuthCallback()];
}

/**
 * The callback native sign-in can use on this server, or null when it can't: the server must report
 * `mobile_auth_v1`, and its start page must take the callback (asked without opening a browser: an unregistered
 * callback answers 400, a registered one redirects on to the provider, a refusal goes back to the callback).
 */
export async function mobileAuthRedirect(
  serverUrl: string,
  provider: string,
  fetchImpl: typeof fetch = keyedFetch,
  platform: string = Platform.OS,
): Promise<string | null> {
  const base = normalizeServerUrl(serverUrl);
  try {
    const info = await serverInfo(base, fetchImpl);
    if (!info.capabilities.includes(MOBILE_AUTH_CAPABILITY)) return null;
    for (const redirectUri of mobileAuthCallbacks(platform)) {
      const res = await fetchImpl(
        mobileAuthUrl(base, { provider, challenge: 'A'.repeat(43), state: 'probe', redirectUri }),
        { redirect: 'manual', credentials: 'omit' },
      );
      if (res.status < 300 || res.status >= 400) continue;
      if (!(res.headers.get('location') ?? '').startsWith(redirectUri)) return redirectUri;
    }
    return null;
  } catch {
    return null;
  }
}

/** Whether native sign-in works for this app on the server (see `mobileAuthRedirect`). */
export async function supportsMobileAuth(
  serverUrl: string,
  provider: string,
  fetchImpl: typeof fetch = keyedFetch,
  platform: string = Platform.OS,
): Promise<boolean> {
  return (await mobileAuthRedirect(serverUrl, provider, fetchImpl, platform)) != null;
}

export type MobileAuthResult = { code: string } | { error: 'cancelled' | 'access_denied' | 'invalid'; detail?: string };

/** Reads `unterwegs://login?code=…&state=…` (or `error=…`); anything with the wrong state is rejected. */
export function parseMobileAuthResult(
  url: string,
  state: string,
  redirectUri = mobileAuthCallback(),
): MobileAuthResult {
  if (!url.startsWith(`${redirectUri}?`)) return { error: 'invalid' };
  const params = queryParams(url.slice(redirectUri.length + 1).split('#')[0]);
  if (!state || params.get('state') !== state) return { error: 'invalid' };
  const code = params.get('code');
  if (code) return { code };
  const error = params.get('error');
  const detail = params.get('error_description') ?? undefined;
  return error === 'access_denied' ? { error: 'access_denied' } : { error: 'invalid', ...(detail ? { detail } : {}) };
}

/** Trades the one-time code for an app session and creates this device's key with it. */
export async function redeemMobileAuthCode(
  serverUrl: string,
  { code, verifier, redirectUri }: { code: string; verifier: string; redirectUri: string },
  fetchImpl: typeof fetch = keyedFetch,
): Promise<string> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchImpl(`${base}/api/auth/mobile/token`, {
    method: 'POST',
    credentials: 'omit',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }),
  });
  const body = (await json(res)) as { meta?: { session_token?: string } } | null;
  const token = body?.meta?.session_token;
  if (!res.ok || !token) throw new LoginError(tr('browserLogin.signinWasntCompletedPleaseTry'));
  return createKeyFromSession(base, token, fetchImpl);
}
