/**
 * @jest-environment node
 */
/**
 * Live check of the sign-in paths against a real AdventureLog server (v0.13 or v0.14+). Runs only with E2E_SERVER,
 * E2E_LOGIN_USER and E2E_LOGIN_PASSWORD_FILE set, for a throwaway account with a password and no two-factor sign-in.
 * Signs in with the password, which creates an API key, checks the key, then revokes it again; then opens and
 * closes an account-security session.
 */
import { readFileSync } from 'fs';

import { createClient } from '@/api/client';
import { lock, listEmails, unlock } from '@/auth/accountSecurity';
import { fetchLoginOptions, passwordLogin } from '@/auth/serverLogin';

import { nodeFetch } from './nodeFetch';

const server = process.env.E2E_SERVER;
const user = process.env.E2E_LOGIN_USER;
const passwordFile = process.env.E2E_LOGIN_PASSWORD_FILE;
const run = server && user && passwordFile ? describe : describe.skip;

jest.setTimeout(60_000);

run('sign-in against a real server', () => {
  const password = () => readFileSync(passwordFile!, 'utf8').trim();

  it('lists the sign-in options', async () => {
    const options = await fetchLoginOptions(server!, nodeFetch);
    expect(typeof options.passwordAllowed).toBe('boolean');
    for (const p of options.providers) expect(p.url).toMatch(/^https?:\/\//);
  });

  it('signs in with a password and gets a working key', async () => {
    const result = await passwordLogin(server!, user!, password(), nodeFetch);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    const client = createClient({ serverUrl: server!, apiKey: result.apiKey }, nodeFetch);
    expect((await client.getUser()).username).toBe(user);
    expect(await client.revokeOwnKey()).toBe(true);
    await expect(client.getUser()).rejects.toThrow();
  });

  it('opens and closes an account-security session', async () => {
    const result = await unlock(server!, user!, password(), nodeFetch);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(Array.isArray(await listEmails(result.session, nodeFetch))).toBe(true);
    await lock(result.session, nodeFetch);
    await expect(listEmails(result.session, nodeFetch)).rejects.toThrow();
  });
});
