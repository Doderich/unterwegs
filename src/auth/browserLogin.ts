import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { tr } from '@/i18n';

import {
  BROWSER_LOGIN_CALLBACK,
  browserLoginUrl,
  type BrowserLoginMode,
  deviceKeyName,
  LoginError,
  mobileAuthUrl,
  parseBrowserLoginResult,
  parseMobileAuthResult,
  redeemMobileAuthCode,
} from './serverLogin';

const toBase64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (b64url: string) => {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  return b64 + '='.repeat((4 - (b64.length % 4)) % 4);
};
const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/**
 * Opens the page's `sealed` result: AES-256-GCM, `iv (12) | ciphertext | tag (16)`, the state as additional data.
 * Only this app instance has the key, so an app that catches the `unterwegs://` callback gets nothing usable.
 */
async function unseal(sealed: string, key: Crypto.AESEncryptionKey, state: string): Promise<string | null> {
  try {
    const box = Crypto.AESSealedData.fromCombined(fromBase64Url(sealed));
    const bytes = await Crypto.aesDecryptAsync(box, key, { output: 'bytes', additionalData: ascii(state) });
    const text = String.fromCharCode(...bytes);
    return /^[\x21-\x7e]{8,512}$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/**
 * SSO in the system browser sheet (ASWebAuthenticationSession / Custom Tabs), so passkeys and the
 * browser's password autofill work. Needs `server/unterwegs-login.html` on the server.
 * Resolves with the new API key, or null when the user closed the sheet.
 */
export async function signInWithBrowser(
  providerUrl: string,
  mode: Exclude<BrowserLoginMode, false>,
): Promise<string | null> {
  const state = Crypto.randomUUID().replace(/-/g, '');
  const sealKey = mode === 'sealed' ? await Crypto.AESEncryptionKey.generate() /* AES-256 */ : null;
  const seal = sealKey ? toBase64Url(await sealKey.encoded('base64')) : undefined;
  const result = await WebBrowser.openAuthSessionAsync(
    browserLoginUrl(providerUrl, state, deviceKeyName(), seal),
    BROWSER_LOGIN_CALLBACK,
    // Private session: no AdventureLog or identity-provider cookies stay behind in Safari.
    { preferEphemeralSession: true },
  );
  if (result.type !== 'success') return null;
  const parsed = parseBrowserLoginResult(result.url, state, !!sealKey);
  if ('key' in parsed) return parsed.key;
  if ('sealed' in parsed) {
    const key = sealKey && (await unseal(parsed.sealed, sealKey, state));
    if (key) return key;
    throw new LoginError(tr('browserLogin.responseDoesntMatchSigninPlease'));
  }
  switch (parsed.error) {
    case 'signed-out':
      throw new LoginError(tr('browserLogin.signinWasntCompletedPleaseTry'));
    case 'no-key':
      throw new LoginError(tr('common.signingInWorkedButServer'));
    case 'network':
      throw new LoginError(tr('common.cantReachServer'));
    default:
      throw new LoginError(tr('browserLogin.responseDoesntMatchSigninPlease'));
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Bytes as base64url without padding (no `btoa` needed). */
export function base64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = [(n >> 18) & 63, (n >> 12) & 63, (n >> 6) & 63, n & 63].map((c) => B64[c]);
    out += chars.slice(0, Math.min(4, bytes.length - i + 1)).join('');
  }
  return out;
}

/** A PKCE pair: a random verifier and its SHA-256 challenge, both base64url without padding. */
export async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = Crypto.getRandomBytes(32);
  const verifier = base64Url(bytes);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return { verifier, challenge: toBase64Url(digest) };
}

/**
 * Native sign-in on v0.14 (`mobile_auth_v1`): the provider's login in the system browser sheet (passkeys and
 * autofill work), a one-time code back to the app, traded with the PKCE verifier for a session that creates this
 * device's key. No page on the server is needed. Resolves with the key, or null when the user closed the sheet.
 */
export async function signInWithMobileAuth(
  serverUrl: string,
  provider: string,
  /** The callback the server takes (`mobileAuthRedirect`). */
  redirectUri: string,
): Promise<string | null> {
  const state = Crypto.randomUUID().replace(/-/g, '');
  const { verifier, challenge } = await pkcePair();
  const result = await WebBrowser.openAuthSessionAsync(
    mobileAuthUrl(serverUrl, { provider, challenge, state, redirectUri }),
    redirectUri,
    // Private session: no AdventureLog or identity-provider cookies stay behind in Safari.
    { preferEphemeralSession: true },
  );
  if (result.type !== 'success') return null;
  const parsed = parseMobileAuthResult(result.url, state, redirectUri);
  if ('code' in parsed) return redeemMobileAuthCode(serverUrl, { code: parsed.code, verifier, redirectUri });
  if (parsed.error === 'access_denied') throw new LoginError(tr('browserLogin.signinWasntCompletedPleaseTry'));
  throw new LoginError(parsed.detail ?? tr('browserLogin.responseDoesntMatchSigninPlease'));
}
