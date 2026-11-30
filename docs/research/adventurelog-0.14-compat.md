# AdventureLog v0.14.0: what Unterwegs has to change

Checked **29.11.2026** against a staging copy of the owner's server running v0.14.0 (`ghcr.io/seanmorley15/adventurelog@sha256:9b375cba3ba49cca2d020c0b0b6932a3153d8e3dbc08075c1c9384bfd4797807`, release 24.11.2026) with a restored production dump, plus the v0.14.0 source. Production still runs v0.13.1 (ADR 0011).

## Status (29.11.2026)

The app speaks both layouts. `src/api/generation.ts` asks `GET /api/server-info` once per server (no key; v0.14+ only), remembers the answer, and asks again after a 404 at most once a minute, so a server upgraded while the app runs is picked up. `client.ts`, `serverLogin.ts`, `accountSecurity.ts`, the WebView key script and `server/unterwegs-login.html` choose their paths from it. Trips planned by number of days without a start date have days with only an `index`, and their items point at a day by `day_index` with no `date`; the app keys such a day `day-n` instead of its date (`src/data/dayKey.ts`), shows it as "Tag n", and places items on it by position (#28). On v0.14 the app sends `day_index` (from `GET /api/collections/{id}/days`) when it places or moves day-plan items, because day-based trips ignore `date` there. It also creates the key after a password sign-in with `X-Session-Token` instead of the session cookie.

Verified live against the v0.14.0 staging copy, with no compat issues reported:

- `npx jest src/__e2e__/serverApi` (`E2E_SERVER`, `E2E_KEY_FILE`): every read, file downloads, a write round trip in a throwaway collection (notes, checklist, lodging, location, day plan add / move / reorder / remove, day names) and marking a region.
- `npx jest src/__e2e__/offlineSync`: the real outbox, including the conflict paths.
- `npx jest src/__e2e__/login` (`E2E_LOGIN_USER`, `E2E_LOGIN_PASSWORD_FILE`, a throwaway account with a password): sign-in options, password sign-in to a working key, revoking it, and an account-security session.
- The login page's own calls with a browser session cookie (`/api/server-info`, `/api/account`, `POST /api/account/api-keys`, session DELETE).

Fixed along the way, on both versions: ending an allauth app session (`lock`, and the clean-up after a password sign-in) was refused by the website's proxy as a cross-site form, because the DELETE had no JSON content type, so those sessions stayed open until they expired.

Still open:

- SSO through the browser sheet end to end (the staging server has no Authentik callback). allauth is 0.63.6 in both versions, so `next=/unterwegs/login.html` should still be kept.
- Native mobile sign-in (`mobile_auth_v1`): used since #1 where the server takes the app's callback (ADR 0004); the round trip through a real identity provider is still to be checked.
- Roles, guest links, comments, conditional writes and the other v0.14 features are used since #28–#37; see [SERVER.md](../SERVER.md#v014-features-verified-01122026-against-the-v0140-staging-server).

## Summary

- **Sign-in breaks completely.** Every `/auth/*` path is gone (404). The login page `server/unterwegs-login.html` fails the same way.
- **Existing API keys keep working.** Legacy PBKDF2 key hashes are moved to the new SHA-256 scheme the first time a key is used. Installed apps keep their keys and only need the new paths.
- **Collection detail is additive.** `GET /api/collections/{id}` against the v0.13.1 sample (`docs/samples/collection-detail.json`) lost no field and gained `type`, `day_count`, `timezone`, `visibility`, `audience`, `comment_access`, `allow_public_links`, `share_secret`, `story_groups`, `day_activities`, `day_images`, `day_trails`. `country.latitude/longitude` are now floats. Migrations 0079/0080 converted all six trips to day plans without errors.
- **48 of the 97 paths the hand-written client calls no longer exist.** Most were renamed rather than removed. The full list is below.
- **The server now reports itself.** `GET /api/server-info` returns `{public_url, allow_public_access, version: "v0.14.0", capabilities: ["mobile_auth_v1", "conditional_writes_v1", "client_ids_v1"]}`. `compat.ts` can check capabilities instead of probing.
- **Errors use one format:** `{detail, code, fields}`, e.g. `{"detail":"Not found.","code":"not_found"}`. Trailing slashes still get a 308, so keep calling paths without them.

## Sign-in

| v0.13.1                                                               | v0.14.0                                                                                                                                                                                                                      |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth/social-providers`                                              | `GET /api/auth/config` → `social_providers[{id, provider, name, url, usage_required}]`, plus `registration`, `password_policy`, `legal_links` (replaces `is-registration-disabled`, `password-policy`, `signup-legal-links`) |
| `/auth/app/v1/…`, `/auth/browser/v1/…` (allauth headless)             | `/api/auth/app/v1/…`, `/api/auth/browser/v1/…`                                                                                                                                                                               |
| `/auth/api-keys`, `/auth/api-keys/{id}`                               | `/api/account/api-keys`, `/api/account/api-keys/{id}`                                                                                                                                                                        |
| `/auth/user-metadata`, `/auth/current-user`                           | `GET /api/account` → `{user, cloud_mode, has_access, pending_invite_count, unread_comment_count, subscription}`                                                                                                              |
| `/auth/users`, `/auth/user/{username}`                                | `/api/users`, `/api/users/{username}` (+ `/locations`, `/pins`, `/stats`)                                                                                                                                                    |
| `/auth/update-user`, `/auth/delete-account`, `/auth/disable-password` | under `/api/account` (`AccountViewSet`; `password-login/enable` / `disable` actions). Exact methods: see the schema                                                                                                          |
| `/auth/mobile-qr`                                                     | gone                                                                                                                                                                                                                         |
| CSRF from the SvelteKit proxy                                         | `GET /api/auth/csrf`                                                                                                                                                                                                         |

**Native mobile sign-in** (capability `mobile_auth_v1`) could replace the custom login page. The app opens `/accounts/mobile/start/?provider=…&code_challenge=…&code_challenge_method=S256&state=…&redirect_uri=…` in the system browser sheet (so passkeys work). After the provider login the server redirects to `redirect_uri?code=…&state=…`, and `POST /api/auth/mobile/token` with `{code, code_verifier, redirect_uri}` returns an allauth app **session token**. Codes are valid for 60 s, the browser hand-off for 10 min. `redirect_uri` must be listed in the server's `MOBILE_AUTH_REDIRECT_URIS` (default `adventurelog://auth/callback`), so the owner's server needs `MOBILE_AUTH_REDIRECT_URIS=unterwegs://login`. Other people's servers won't have it set, so keep a fallback. The app can then create its API key with that session (`POST /api/account/api-keys`) or keep the session.

If the login page stays for now, it needs `/api/auth/browser/v1/auth/session`, `/api/account` and `POST /api/account/api-keys` with the CSRF token from `/api/auth/csrf`.

## Data paths

| v0.13.1 (app call)                                                                                  | v0.14.0                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/lodging`, `/api/lodging/{id}`, `/api/lodging/quick-add`                                       | `/api/lodgings…` (`quick-add` is still an action)                                                                                                                  |
| `/api/itineraries…`, `/api/itinerary-days…`, `itineraries/reorder`, `itineraries/auto-generate`     | per collection: `/api/collections/{id}/itinerary-items`, `/days`, `/itinerary` (`auto-generate`, `plan-by-days`)                                                   |
| `/api/collections/shared`, `archived`, `invites` (404 live)                                         | `/api/collections?as=…` plus the `archive`, `invitations`, `invitation/accept`, `invitation/decline`, `leave`, `sharing`, `guest-links`, `shareable-users` actions |
| `/api/collections/{id}/share/{uuid}`, `unshare`, `revoke-invite`, `accept-invite`, `decline-invite` | the sharing actions above (Editor/Viewer roles)                                                                                                                    |
| `/api/collections/{id}/export`, `export-pdf`                                                        | `…/pdf` action (now a background job) and `/api/backup`                                                                                                            |
| `/api/stats/dashboard`, `/api/stats/counts/{username}`                                              | `/api/dashboard`, `/api/users/{username}/stats`                                                                                                                    |
| `/api/visitedregion…`, `/api/visitedcity…`                                                          | `/api/visited-regions…`, `/api/visited-cities…`, `/api/visited-regions/sync`                                                                                       |
| `/api/{country}/regions`, `/api/{country}/visits`, `/api/regions/{id}/cities/visits`                | `/api/countries…`, `/api/regions…` routers. Check the schema                                                                                                       |
| `/api/reverse-geocode/search`, `reverse_geocode`, `mark_visited_region`                             | `/api/places/search`, `/api/places/reverse`                                                                                                                        |
| `/api/sunrise-sunset/lookup`                                                                        | `sun-times` action                                                                                                                                                 |
| `/api/images/{id}/toggle_primary`, `fetch_from_url`, `import_from_urls`, `map_pins`                 | hyphenated: `toggle-primary`, `fetch-from-url`, `import-from-urls`, `map-pins`                                                                                     |
| `/api/generate/desc`, `/api/generate/img`                                                           | `/api/places/description` and the photo action                                                                                                                     |
| `/api/ics-calendar/generate`                                                                        | `/api/calendar…`                                                                                                                                                   |
| `/api/recommendations/query`                                                                        | `/api/recommendations` (`suggest`)                                                                                                                                 |
| `/api/integrations/{kind}/{id}`, `/disable`                                                         | check against the schema; Immich update now keeps the stored key on save                                                                                           |

How this was checked: the app's path literals (excluding `generated.ts`) were matched against the 159 paths in the v0.14.0 OpenAPI schema. A path counts as present when a schema path with parameters matches it. The match is loose, so `collections/shared|archived|invites` passed only because `/api/collections/{id}` matched them; live they return 404. Re-check each row against `/api/schema` while porting.

## Useful for the outbox

`conditional_writes_v1` (`If-Match`) and `client_ids_v1` (client-chosen IDs) let ADR 0016 drop its `updated_at` comparison and copy notes only on a real conflict.

## Not verified

- Write paths (`npm run smoke:write`) and response shapes other than collection detail.
- `npm run smoke` itself: under `tsx` it fails before the first request because `src/api/client.ts` imports `react-native` (`Unexpected "typeof"` in `react-native/index.js`). It needs a Node-safe client entry or a stub before it can run against any server. `src/__e2e__/serverApi.e2e.test.ts` covers the same reads through jest.
- The native mobile sign-in flow end to end. The staging server has no Authentik callback.

## Staging server

LAN only, `http://<nas>:8016`, Compose project `adventurelog-staging` in `/volume2/docker/adventurelog-staging` on the owner's NAS. It runs on its own volumes, its DB is restored from `prod-20261129-210411.dump` (same folder), and it has `ALLOW_PUBLIC_ACCESS=False` and no Google Maps key. It also holds copies of all accounts and key hashes, so don't publish it. One extra key, `staging smoke`, exists for the owner's account **only in staging**, and so does the password account `e2e-login` for the sign-in check. Remove the whole thing with `docker compose -p adventurelog-staging down -v` and delete the folder.
