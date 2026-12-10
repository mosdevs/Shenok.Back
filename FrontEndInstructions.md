# Shenok Frontend Development Instructions

**Purpose:** a source-based guide for building Shenok’s frontend against the backend that exists today. The backend contracts were inspected on 2026-12-03, before the React Native app was scaffolded. The Expo application now lives in `Shenok.Frontend`.

## 1. Backend work completed

The backend plan marks implementation phases 0–6 complete. The solution targets .NET 10 and contains Identity, Content, Engagement, Recognition, a public Gateway, shared libraries, and an Aspire AppHost.

- **Shared foundation:** domain events and shared domain types; use-case abstractions; a common API pipeline with validation, correlation IDs, health checks, and RFC problem responses; internal-service authentication; and a waveform-codec library.
- **Identity:** user registration, username and contact identity, password hashing, email/phone OTP challenges, verification, password and OTP login, JWT access tokens, rotating/revocable refresh tokens, profile read/update, password change, public profile lookup, and internal role grants.
- **Content:** pages and ordered voices; creator metadata changes; audio upload to private blob storage; FFmpeg/ffprobe packaging into HLS; publish/archive rules; waveform registration/revocation and layout data; signed playback playlist generation; and private segment streaming.
- **Engagement:** scan receipts and unlocks, follows, subscriber counts, per-user listening position/completion, play sessions and play counts, favorites, user playlists, and download-request records. Scan receipts, play sessions, and counter commands have idempotency protections.
- **Recognition:** version-1 waveform image decoding and index projection, with Content outbox publication and Recognition inbox processing over RabbitMQ when messaging is enabled.
- **Gateway:** the public HTTP edge; verified-user JWT validation; caller identity propagation; scan orchestration; page/listening aggregation; identity and creator-route proxying; signed HLS playlist/segment delivery; and the public library APIs described below.
- **Local orchestration and tests:** an Aspire AppHost wires PostgreSQL databases, blob storage emulator, RabbitMQ, and the five HTTP APIs. The plans record a solution test run of 687 passed, 0 failed, and 0 skipped.

The backend code phases are marked complete, but the AppHost acceptance checklist is not fully closed. `HostPlan.md` still lists the dedicated OTP request walk (M), page-read walk (T), follow/unfollow walk (U), and final backend exit walk (Z) as open. Z also calls for an archive-scan proof. Treat these as unrecorded end-to-end walkthroughs, not as missing API routes. The later `HostPlan.md` and `Remainings.md` status notes supersede older handoff notes that describe the AppHost or Gateway as absent.

## 2. Frontend integration rules

1. **Call the Gateway only.** Local Gateway base URL is `http://localhost:5080` (AppHost and the Gateway launch profile). Do not call Identity, Content, Engagement, or Recognition directly from the frontend. Their service APIs use internal authentication and caller headers intended for service-to-service traffic.
2. **Use JSON over HTTP for JSON routes.** JSON uses camelCase property names. Send `Content-Type: application/json` for JSON request bodies. Route IDs are GUIDs.
3. **Attach the access token to protected routes.** Send `Authorization: Bearer <accessToken>`. Gateway's fallback policy requires an authenticated, verified caller for routes unless they are explicitly anonymous. The Gateway derives the caller from the token; do not send a `userId` field as caller identity.
4. **Treat validation and failures as problem responses.** Errors use `application/problem+json` with fields such as `type`, `title`, `status`, `detail`, `traceId`, and, for validation, `errors` (field name to message array). Common statuses are 400, 401, 403, 404, 409, 413, and 503. Handle the status and body; do not assume every error has the same `errors` property.
5. **Use list query parameters consistently.** The supported list routes accept `query`, `limit`, and `offset` as applicable. Defaults are `limit=20` and `offset=0`; limits are capped at 50. Queries are trimmed and limited to 200 characters. A supplied limit must be positive and offset nonnegative.
6. **Use multipart forms for binary input.** For scans, use `FormData` fields `scanId` and `image`. For creator voice uploads, use `FormData` fields `title` and `file`. Let the browser/client set the multipart boundary; do not manually set the multipart `Content-Type` header.
7. **Play the returned HLS URL as-is.** Playback endpoints return a short-lived signed `audioUrl`. Fetch the HLS playlist and segments through the exact signed Gateway links; these media GETs are anonymous because their expiring signatures are the credentials. Do not strip or reconstruct their query parameters.
8. **Check cross-origin hosting before browser integration.** No CORS registration was found in the API source. If the frontend is served from a different origin than the Gateway, browser requests require an allowed-origin CORS policy to be configured in the backend/deployment.

### Authentication details to account for

Anonymous Gateway routes are:

- `POST /register`
- `POST /otp/request`
- `POST /otp/confirm`
- `POST /login`
- `GET /audio/{voiceId}/playlist.m3u8`
- `GET /audio/{voiceId}/segments/{*path}`
- `GET /health`

All other Gateway routes require a valid verified-user access token. This includes `POST /refresh`, `POST /logout`, and `GET /users/{username}` even though refresh tokens are also sent in the request body and that profile's returned data is public. In particular, the current `/refresh` route cannot be used with only a refresh token after the access token has expired; it is behind the Gateway's verified-caller fallback policy.

## 3. Public controllers and APIs

These are the frontend-facing Gateway controllers. All listed paths are relative to `http://localhost:5080`. Controller actions that proxy Content/Identity preserve the downstream status and response body; use the response body from the running backend as the source for those proxied result DTOs.

### IdentityController

| Method and path | Auth | Request | Success result |
| --- | --- | --- | --- |
| `POST /register` | Anonymous | `{ "username", "displayName", "email", "phoneNumber", "password", "avatarUrl", "bio" }` | `{ userId, username, verificationStatus }`. Requires username, display name, and email or phone. Email-only registration requires a password; phone-only can omit it. Registration stages/sends a verification OTP. |
| `POST /otp/request` | Anonymous | `{ "email", "phoneNumber", "purpose" }` | Empty success response. `purpose` is `register` or `login`; provide email or phone. |
| `POST /otp/confirm` | Anonymous | `{ "email", "phoneNumber", "code", "purpose" }` | `{ accessToken, refreshToken, accessTokenExpiresAt }`. Code is six characters; purpose is `register` or `login`. |
| `POST /login` | Anonymous | `{ "email", "phoneNumber", "password" }` | `{ accessToken, refreshToken, accessTokenExpiresAt }`. Supply email or phone and password. The account must be verified. |
| `POST /refresh` | Verified JWT required | `{ "refreshToken" }` | New access and refresh token object. Refresh tokens rotate; store the replacement. Current Gateway policy also requires the still-valid access token in the Authorization header. |
| `POST /logout` | Verified JWT required | `{ "refreshToken" }` | Empty success response; revokes the supplied refresh token. |
| `GET /users/me` | Verified JWT required | None | `{ userId, username, displayName, avatarUrl, bio, email, phoneNumber, roles, verificationStatus }` |
| `PATCH /users/me` | Verified JWT required | `{ "username", "displayName", "avatarUrl", "bio" }` | Updated profile object. Username and display name are required; email and phone are not updated here. |
| `POST /users/me/password` | Verified JWT required | `{ "currentPassword", "newPassword" }` | Empty success response. New password is 8–128 characters and must include uppercase, lowercase, and a digit. `currentPassword` can be omitted for an account without an existing password. |
| `GET /users/{username}` | Verified JWT required | None | `{ username, displayName, avatarUrl, bio }` |

Use `POST /register` for account creation; a successful registration already sends an OTP. The separate `POST /otp/request` is available for OTP re-requests and login-code flows. Do not assume OTP delivery means the user is verified until `/otp/confirm` succeeds.

### PagesController

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `GET /pages?query=&limit=&offset=` | Verified JWT required | Optional query parameters | Array of published page cards: `{ id, title, cover, subscriberCount }`. |
| `GET /pages/{pageId}` | Verified JWT required | None | `{ page: { id, title, coverUrl, subscriberCount }, isFollowing, voices: [{ id, title, duration, isCompleted, positionSeconds }] }`. Does not include playback URLs. Published pages are available to verified users; draft/archived pages are owner/admin only. |
| `POST /pages/{pageId}/follow` | Verified JWT required | None | Empty success response. Following is independent of scan unlock and favorites. |
| `DELETE /pages/{pageId}/follow` | Verified JWT required | None | Empty success response. |
| `POST /pages` | Verified JWT required | `{ "title", "description", "coverImageUrl" }` | Proxied Content create result (normally 201). Creates a draft page; creator authorization is checked by Content. |
| `PUT /pages/{pageId}` | Verified JWT required | `{ "title", "description", "coverImageUrl" }` | Proxied Content update result. |
| `POST /pages/{pageId}/publish` | Verified JWT required | None | Proxied Content result. Publishing requires at least one voice and all voices packaged as `Ready`. |
| `POST /pages/{pageId}/archive` | Verified JWT required | None | Proxied Content result. Archived pages are hidden from new scans. |
| `PUT /pages/{pageId}/voices/order` | Verified JWT required | `{ "voiceIds": ["guid", ...] }` | Proxied Content result. Supply the desired complete ordering. |
| `POST /pages/{pageId}/voices/{voiceId}` | Verified JWT required | None | Proxied Content result; associates an existing voice with the page. |
| `POST /pages/{pageId}/voices` | Verified JWT required | Multipart: `title`, `file` | Proxied upload result (normally 201). Source upload limit is 100 MB; oversized request is 413. A newly uploaded voice is packaged asynchronously, so wait for `Ready` before publishing. |

Creator actions require the appropriate role/ownership accepted by Content. The Gateway does not expose the internal role-grant API.

### ScansController

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `POST /scans` | Verified JWT required | Multipart: `scanId` (client-generated stable ID, 1–64 characters after trim), `image` (JPEG or PNG, 1–8 MiB) | `{ voice: { id, title, audioUrl, duration }, page: { id, title }, promptFollow, resumePositionSeconds }`. A page-target waveform resolves to the page's first ordered voice. A scan can unlock and return a follow prompt, but does not follow the page. Reuse the same `scanId` when retrying the same scan. |

### VoicesController and ProgressController

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `POST /voices/{voiceId}/playback` | Verified JWT required | None | `{ audioUrl, duration, expiresUnixSeconds, notice?, storePath? }`. Returns a signed HLS URL. A purchase notice may be included for published content; playback is not blocked by that notice. |
| `PUT /voices/{voiceId}` | Verified JWT required | `{ "title" }` | Proxied Content title-update result. Creator permission is checked by Content. |
| `POST /voices/{voiceId}/progress` | Verified JWT required | `{ "playSessionId", "positionSeconds", "completed", "isSeek" }` | Empty success response. `playSessionId` is a stable client ID up to 64 characters; position must be nonnegative. Use a new ID for a new play session; repeat progress writes with the same ID do not count another play. Set `isSeek: true` for an intentional backward seek. Completion stays true once recorded. |

### PlaylistsController (HLS delivery)

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `GET /audio/{voiceId}/playlist.m3u8?exp={unix}&sig={signature}` | Anonymous, signed URL required | Use the exact `audioUrl` returned from scan/playback; scan URLs may also contain `waveformId`. | HLS playlist body (`application/vnd.apple.mpegurl`), with signed segment links. Responses use `Cache-Control: no-store`. |
| `GET /audio/{voiceId}/segments/{path}?exp={unix}&sig={signature}` | Anonymous, signed URL required | Player follows playlist segment links | Binary HLS segment stream (`video/mp2t`); responses use `Cache-Control: no-store`. |

The expiry and signature are part of the URL credential. They expire and are bound to the voice/segment path. When playback expires, request a fresh URL through `/voices/{voiceId}/playback` or rescan.

### WaveformsController

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `POST /waveforms` | Verified JWT required | `{ "targetType": "Page" or "Voice", "targetId": "guid" }` | Proxied Content registration result, including the generated waveform identifier/code/layout fields returned by Content. Creator permission is checked by Content. |
| `POST /waveforms/{waveformId}/revoke` | Verified JWT required | None | Proxied Content revoke result. |

### StoreController, LibraryController, FavoritesController, UserPlaylistsController, DownloadsController

| Method and path | Auth | Request | Success result / behavior |
| --- | --- | --- | --- |
| `GET /store/products/{pageId}` | Verified JWT required | None | `{ pageId, title, available }`. `available` is currently always `false`; there is no checkout, payment, or purchase API yet. |
| `GET /library/following?query=&limit=&offset=` | Verified JWT required | Optional list parameters | Array of page cards `{ id, title, cover, subscriberCount }` for followed pages. `query` filters by page title. |
| `GET /favorites?query=&limit=&offset=` | Verified JWT required | Optional list parameters | Array of page cards for favorites; `query` filters by title. Favoriting does not follow. |
| `POST /favorites` | Verified JWT required | `{ "pageId": "guid" }` | `{ pageId, createdAt }` |
| `DELETE /favorites/{pageId}` | Verified JWT required | None | Empty success response. |
| `GET /playlists?query=&limit=&offset=` | Verified JWT required | Optional list parameters | Array of `{ id, name, voiceCount }`. |
| `POST /playlists` | Verified JWT required | `{ "name", "voiceIds": ["guid", ...] }` | `{ id, name, voices: [{ id, title }] }`. Name is 1–200 characters; a playlist can contain at most 500 voices. |
| `GET /playlists/{playlistId}` | Verified JWT required | None | `{ id, name, voices: [{ id, title }] }` |
| `PUT /playlists/{playlistId}` | Verified JWT required | `{ "name" }` | Updated playlist detail. |
| `PUT /playlists/{playlistId}/voices` | Verified JWT required | `{ "voiceIds": ["guid", ...] }` | Updated playlist detail; replaces the full voice list. Maximum 500 voices. |
| `DELETE /playlists/{playlistId}` | Verified JWT required | None | Empty success response. |
| `GET /downloads?status=&limit=&offset=` | Verified JWT required | Optional parameters; status is `Pending` or `Completed` | Array of `{ voiceId, title, status, requestedAt, completedAt }`. |
| `POST /downloads` | Verified JWT required | `{ "voiceId": "guid" }` | `{ voiceId, title, status, requestedAt, completedAt }`, typically `Pending`. This records a request; it does not create or return a downloadable file. |
| `POST /downloads/{voiceId}/complete` | Verified JWT required | None | Updated download record. This marks the record complete; file delivery is not provided by this API. |

### Health endpoint

`GET /health` is anonymous and checks that the Gateway process is responding. It does not verify Identity, Content, or Engagement availability. Use it for a basic readiness/liveness screen only.

## 4. Internal service controllers (not frontend APIs)

The service APIs are protected by the internal API key and, where relevant, propagated caller headers. They are listed here to distinguish internal backend capabilities from the public Gateway contract. Never put the internal API key in frontend code.

| Service/controller | Internal routes |
| --- | --- |
| Identity — `AuthController`, `UsersController` | Service-side implementations of registration, OTP, login, refresh, logout, and profile routes that the Gateway proxies. |
| Identity — `InternalUsersController` | `POST /internal/users/{userId}/roles` (role grant; intentionally not exposed by Gateway). |
| Content — `PagesController`, `VoicesController`, `WaveformsController` | Service-side page, voice, and waveform operations that the Gateway proxies. Do not call the Content host directly. |
| Content — `InternalCatalogController` | `GET /internal/pages`, `GET /internal/pages/{pageId}`, `POST /internal/pages/summaries`, `GET /internal/voices/{voiceId}`, `POST /internal/voices/labels`. |
| Content — `InternalPlaybackController` | `POST /internal/playback`, `GET /internal/voices/{voiceId}/segments/{*path}`. |
| Content — `InternalCountersController` | `POST /internal/pages/{pageId}/subscribers`, `POST /internal/voices/{voiceId}/plays`. |
| Engagement — `InternalScansController`, `InternalProgressController`, `InternalCanPlayController`, `InternalListeningController`, `InternalFollowsController` | `POST /internal/scans`, `POST /internal/progress`, `POST /internal/can-play`, `POST /internal/listening-state`, `POST` and `DELETE /internal/pages/{pageId}/follow`. |
| Engagement — `InternalLibraryController` | Internal following, favorites, playlists, and download routes under `/internal/library/following`, `/internal/favorites`, `/internal/playlists`, and `/internal/downloads`. |
| Recognition — `DecodeController` | `POST /internal/decode` (waveform-image decoding called by the Gateway). |

## 5. Step-by-step frontend development workflow

1. **Create the frontend app and configuration.** Keep the Gateway URL in an environment setting (local: `http://localhost:5080`). Never embed downstream service URLs, the internal API key, JWT signing keys, or playback signing keys in client bundles.
2. **Build a small API client.** Centralize JSON serialization, bearer-token attachment, query encoding, `FormData` uploads, and conversion of `application/problem+json` into UI-safe errors. Expose typed methods for Gateway routes only. Keep proxied Content/Identity response types aligned with actual responses from the backend.
3. **Implement sign-up and sign-in.** Support email or phone registration, OTP confirmation, password login, and OTP login. Store access/refresh tokens using the platform's secure storage mechanism. Track `accessTokenExpiresAt`; handle a 401 by attempting the currently supported refresh flow when its access-token requirement can still be met, otherwise clear the session and return to sign-in.
4. **Implement session and profile screens.** Load `/users/me` after authentication. Update profile via PATCH and password via the password route. Public profile lookup also needs the verified bearer token under the current Gateway policy.
5. **Implement catalog and page details.** Use `/pages` for published discovery and `/pages/{id}` for page details, follow state, and listening progress. Use `query`, `limit`, and `offset`; do not assume page-list results include voice details or playback links.
6. **Implement scan and player flow.** Generate a stable `scanId`, upload the photo as `image` plus `scanId`, show the returned page/voice and `promptFollow`, then play `voice.audioUrl` with an HLS-capable player. The scan response includes `resumePositionSeconds`; use it to resume playback. The audio URL is short-lived and already signed.
7. **Implement playback from the catalog.** For a voice opened without scanning, call `/voices/{id}/playback`, then pass its `audioUrl` to the HLS player. Display `notice` and link to `storePath` when supplied, while making clear that the current store API does not provide purchase flow.
8. **Report playback progress.** Create one `playSessionId` per playback session and send progress to `/voices/{id}/progress`. Send nonnegative positions, set `completed` when appropriate, and mark explicit backward seeks with `isSeek`. Retain the same session ID across retries.
9. **Add user library features.** Build following, favorites, playlists, and download-request history from the endpoints in section 3. Treat a download as a backend tracking record until actual file-delivery functionality is added.
10. **Add creator tools only when the UX needs them.** Create/update draft pages, upload audio with `FormData`, poll/reload page state for voice packaging readiness, reorder voices, register/revoke waveforms, and publish/archive. Handle 413 uploads and validation/authorization errors. Do not assume the role-grant API is available to creators.
11. **Verify local and deployed integration.** Start the stack through the Aspire AppHost; confirm Gateway `/health`, then test an anonymous auth route, a verified bearer route, uploads/scans, and signed playlist/segment playback. Configure CORS for the real frontend origin where required. Keep any future end-to-end frontend tests focused on these user flows.

## 6. Backend gaps that affect frontend scope

- The React Native / Expo frontend now lives in `Shenok.Frontend`; the design-to-API feature gaps discovered in the Stitch project are listed in `Shenok.Frontend/BACKEND_API_GAPS.md`.
- Store product availability is currently false and there are no order, payment, or purchase endpoints.
- Download APIs create and update download tracking records only; they do not provide a file URL or binary download.
- `/refresh` currently requires a verified access token at the Gateway in addition to the refresh-token body. A later backend change may be needed if refresh must work after access-token expiry.
- No CORS setup was found in the API source; browser deployment on a separate origin needs a backend/deployment CORS policy.
- Several AppHost live walkthroughs remain unrecorded in `HostPlan.md` (M, T, U, and Z). Re-run or record those checks before treating every end-to-end acceptance flow as complete.

## 7. Source of truth

The public routes above were checked against `Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Controllers` and the Gateway application contracts. The global auth and error behavior comes from `GatewayAuthentication`, `GatewayHost`, and the shared API error pipeline. Backend completion and outstanding acceptance work are summarized in `plan.md`, `Remainings.md`, and the later status tables in `HostPlan.md`.
