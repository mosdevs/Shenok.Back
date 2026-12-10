# Gateway — Implementation Plan

This plan implements **Phase 4 — Gateway** from [plan.md](plan.md), aligned with [scope.md](scope.md) §3.5, Flows B–F, and §6. The shape matches [EngagementPlan.md](EngagementPlan.md) and [ContentPlan.md](ContentPlan.md).

The Gateway is the only public ingress. It composes Identity, Content, Engagement, and Recognition over HTTP. It has no domain project, no database, and no business rules that those services already own. Unlock, follow, completion, playback rights inside Content, and counter increments stay where they are.

**Phase 4 exit criteria:**

- One authenticated scan returns voice, page, `resumePositionSeconds`, and `promptFollow`.
- A call with no access token is `401`.
- An unverified token is rejected.
- Repeating `scanId` does not change Engagement.

**Akka stays out of this service.** The decision is below, before the work list. Do not add an Akka package, an actor system, or a reference from either Gateway project.

---

## Current state (baseline)

| Area | Status |
| :--- | :--- |
| `src/Gateway/` | Done. `Shenok.Back.Gateway.Application` and `Shenok.Back.Gateway.Api` are in the solution. JWT, the scan saga, page view, follow, progress, playback, and the creator proxy are implemented. |
| Identity, Content, Engagement | Internal HTTP APIs. The Gateway calls them through `IIdentityClient`, `IContentGateway`, and `IEngagementGateway`. |
| Recognition | `POST /internal/decode` exists. A set `Gateway:RecognitionBaseUrl` selects `HttpScanDecoder`. |
| AppHost | Wired. The Gateway is the public endpoint on port 5080. §10 is done. |
| Shared pipeline | `Shenok.Back.Api.Shared` (`AddShenokApi`, problem details, correlation id, validation filter) and `Shenok.Back.Application.Abstractions` (`IUseCase`, `PlaybackSignature`, application exceptions). |

**Downstream contracts this plan calls. Do not invent new paths for these.**

| Caller | Method and path | What the Gateway sends |
| :--- | :--- | :--- |
| Identity | `POST /register`, `POST /otp/request`, `POST /otp/confirm`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /users/me`, `PATCH /users/me`, `POST /users/me/password`, `GET /users/{username}` | `X-Internal-Key`. User routes also get `X-User-Id`. |
| Content catalog | `GET /internal/pages/{pageId}`, `GET /internal/voices/{voiceId}` | Internal key. These routes skip the owner check because they are marked internal. The Gateway applies unlock itself. |
| Content playback | `POST /internal/playback` body `{ voiceId, waveformId }` | Internal key. `waveformId` null is allowed. A scan passes the decoded id so Content rejects a revoked mapping, an archived page, a voice that is not `Ready`, and a waveform aimed at a different target. |
| Content creator | `POST /pages`, `PUT /pages/{pageId}`, `POST /pages/{pageId}/publish`, `POST /pages/{pageId}/archive`, `PUT /pages/{pageId}/voices/order`, `POST /pages/{pageId}/voices/{voiceId}`, `POST /pages/{pageId}/voices` (multipart), `PUT /voices/{voiceId}`, `POST /waveforms`, `POST /waveforms/{waveformId}/revoke` | Internal key, `X-User-Id`, and `X-User-Roles` as a comma-separated list. Content enforces creator and owner. |
| Engagement | `POST /internal/scans`, `POST /internal/pages/{pageId}/follow`, `DELETE /internal/pages/{pageId}/follow`, `POST /internal/progress`, `POST /internal/listening-state`, `POST /internal/can-play` | Internal key and `X-User-Id`. The JSON body has no `userId`. |
| Recognition | `POST /internal/decode` | Implemented. `HttpScanDecoder` posts the image when `Gateway:RecognitionBaseUrl` is set. |

`POST /internal/playback` returns `voiceId`, `pageId`, `title`, `durationSeconds`, the rewritten playlist text, and `expiresUnixSeconds`. Segment URLs inside that text are already absolute Gateway URLs:

```text
{authority}{pathPrefix}/audio/{voiceId}/segments/{relativePath}?exp={unix}&sig={hmac}
```

`PlaybackSignature` in `Shenok.Back.Application.Abstractions` is the HMAC. Content signs with `Playback:SigningKey` and `Playback:GatewayBaseUrl`. The Gateway verifies with the same key and the same helper. It does not invent a second signature.

The Content page document includes `subscriberCount`. `GET /internal/voices/{voiceId}/segments/{*path}` streams the private blob. The Gateway does not read blob storage itself.

---

## Akka

A scan is one HTTP request. The next request is independent. Engagement already stores the scan outcome in `ScanReceipt`, keyed by the client `scanId`. A second Gateway process sees the same receipt because the database is the single writer.

An actor per scan, or a `GenericChildPerEntityParent` standing in for cluster sharding, would only serialize work inside one process. A second instance would still race, and this product does not add a cluster. The actor would also keep state the receipt already stores. Restarting it after a downstream timeout would run the saga again. The client retry of `scanId` is the recovery. Supervision is the wrong tool: a timeout, a 409, and a decode miss are expected results, and a restart would not repair them.

`EventStream` is local to one process. `DistributedPubSub` needs a cluster. Waveform traffic is the Content outbox, and that publisher is phase 5. Follow and play counts are phase 6 commands. The Gateway never increments them.

Content uses Akka.Streams for one local FFmpeg packaging graph. The Gateway does not package audio and does not run a background job queue, so the database-queue and throttle patterns do not apply.

Consequence for the projects: no Akka package, no `ActorSystem` in DI, no actor test kit. The API surface test asserts neither Gateway assembly references Akka.

---

## Working assumptions locked here

- Two projects only: `Shenok.Back.Gateway.Api` and `Shenok.Back.Gateway.Application`. No Domain project, no Infrastructure project, no EF Core, no migration. HTTP clients live in the Api project and implement Application ports. Neither project references Identity, Content, Engagement, or Recognition. The boundary is HTTP.
- `AddShenokApi(applicationAssembly, requireInternalApiKey: false)`. The public edge does not accept `X-Internal-Key` as a credential. The Gateway adds that header on the way out. The mobile client never sees it.
- The access token is Identity's JWT: issuer `shenok`, audience `shenok-mobile`, HMAC-SHA256, claims `sub`, `username`, one `roles` claim per role, and `verified`. Configuration key `Jwt:SigningKey` is the same value Identity uses. A missing or invalid token is `401`. `verified` other than `true` is `403`. The Gateway reads `sub` and forwards that Guid. A `userId` field in any body is ignored.
- Open routes, and only these, skip the token: `POST /register`, `POST /otp/request`, `POST /otp/confirm`, `POST /login`. `POST /refresh` and `POST /logout` require a still-valid access token. The refresh token travels in the body to Identity. A client refreshes before the access token expires.
- Roles are forwarded as the comma-separated names `HttpContentCaller` already splits (`Listener`, `ContentCreator`, `Admin`). The Gateway does not grant roles and does not expose `POST /internal/users/{userId}/roles`.
- Scan order differs from the numbered list in Flow B for one reason. Flow B assumes Recognition has already dropped revoked codes. This phase's fixture cannot. Content is the source of truth for archived, revoked, and `Ready`. The Gateway calls `POST /internal/playback` with the waveform id **before** `RegisterScan`. A rejected playlist does not unlock. When a receipt already exists, `RegisterScan` returns the stored snapshot and the Gateway issues the playlist again. Repeating `scanId` still does not write a second unlock.
- A page target uses the first voice in Content's ordered list. An empty page, a missing voice, or a decode miss is `404` and does not call Engagement. An archived page is `403` and does not call Engagement.
- `subscriberCount` is a read of the existing `PageCounter` row. Phase 6 still owns the increment. The Gateway does not call `POST /internal/pages/{pageId}/subscribers` or `POST /internal/voices/{voiceId}/plays`.
- The scan body is `multipart/form-data` with `scanId` and `image`. The image is greater than 0 bytes and at most **8 MB**, content type `image/jpeg` or `image/png`. A larger body is `413` or validation `400` and is not forwarded.
- Development recognition is a configured fixture, not a code supplied by the phone. `Recognition:Mode=Fixture` is refused outside Development. `Recognition:Mode=Http` is the phase 5 client and is written now so the use case does not change later.
- Downstream problem+json (`400`, `401`, `403`, `404`, `409`, `503`) is returned as that status and body. A timeout or a non-problem `5xx` becomes `503` with a stable sentence. Response bodies are not logged. Authorization, refresh tokens, passwords, OTP, and image bytes are not logged.
- JSON names are camelCase and match Flows B and E. The page-view voice list has no playback URL.

---

## 1. Foundation — projects and host

- [x] **1.1** Create `src/Gateway/Shenok.Back.Gateway.Application` (`net10.0`). References `Shenok.Back.Application.Abstractions` and FluentValidation. No EF Core, no ASP.NET, no Akka, no service project.
- [x] **1.2** Create `src/Gateway/Shenok.Back.Gateway.Api` (`Microsoft.NET.Sdk.Web`, `net10.0`). References Application and `Shenok.Back.Api.Shared`. No service project.
- [x] **1.3** Add both projects to `Shenok.Back.slnx` under `/src/Gateway/`.
- [x] **1.4** Add `tests/Gateway/Shenok.Back.Gateway.Application.Tests` and `tests/Gateway/Shenok.Back.Gateway.Api.Tests` (xUnit, `net10.0`) to the solution. No Postgres package.
- [x] **1.5** `GatewayHost.AddServices` and `GatewayHost.Map`. `Program.cs` calls those and nothing else. Route tests call the same methods with the downstream clients replaced.
- [x] **1.6** `AddShenokApi(..., requireInternalApiKey: false)`, controllers, validation filter, correlation id, exception middleware, `/health`. `/health` does not call another service.
- [x] **1.7** JWT bearer authentication with `Jwt:Issuer`, `Jwt:Audience`, and `Jwt:SigningKey`. A key shorter than 32 characters fails startup. `MapInboundClaims` keeps `sub` as `sub`.
- [x] **1.8** An authorization policy `VerifiedCaller` requires an authenticated user whose `verified` claim is `true`. Open routes do not use it. Every other route does.
- [x] **1.9** Named `HttpClient`s for Identity, Content, and Engagement. Each has a base address from configuration and a timeout (`Gateway:JsonTimeoutSeconds`, default 10). A delegating handler copies `X-Correlation-Id` (the shared `CorrelationIdDelegatingHandler`), sets `X-Internal-Key` from `InternalAuth:ApiKey`, and sets `X-User-Id` and `X-User-Roles` from the current token when a caller exists. A blank internal key fails startup.
- [x] **1.10** `Playback:SigningKey` and `Playback:GatewayBaseUrl` use the same validation rules as Content's `PlaybackSigningSettings`. The Gateway process fails startup when they are missing. `GatewayBaseUrl` is the public origin Content already writes into segment URLs.

---

## 2. Content additions this phase needs

These two reads belong to Content because it owns the rows and the blob. The Gateway plan does not open Azurite and does not increment a counter. Do them before the slice that calls them. Scan, follow, and progress do not need §2.2. The playlist proxy needs §2.1. The page view needs §2.2.

- [x] **2.1** Content `GET /internal/voices/{voiceId}/segments/{*path}`. Internal key, no user id. The voice must be `Ready`. The path is one relative segment name under that voice's `SegmentPrefix`. The handler streams the private blob. A missing object is `404`.
- [x] **2.2** `subscriberCount` is a field on the Content page document, read with the catalog. A missing counter value is `0`. The read does not update the row. There is no separate `GET /internal/pages/{pageId}/counter`.

---

## 3. Application ports

Ports live under `Common/Interfaces`. Use cases depend on ports. Controllers depend on use cases.

- [x] **3.1** `IIdentityClient` — one method per Identity route in the table above. Methods take the request body and a `CancellationToken`. They return the downstream status and body.
- [x] **3.2** `IContentGateway` — `GetPage`, `GetVoice`, `IssuePlaylist`, `OpenSegment`, and one method per creator route. `subscriberCount` comes from `GetPage`. `IssuePlaylist` takes `voiceId` and a nullable `waveformId`. `OpenSegment` returns a stream and a length.
- [x] **3.3** `IEngagementGateway` — `RegisterScan`, `Follow`, `Unfollow`, `ReportProgress`, `GetListeningState`, `CanPlay`. The user id is a header, not a property the use case puts in JSON.
- [x] **3.4** `IScanDecoder` — `DecodeAsync` returns `WaveformHit` or null. A null result is a miss. `HttpScanDecoder` is selected when `Gateway:RecognitionBaseUrl` is set.
- [x] **3.5** `IPlaybackLink` — given the voice id, an optional waveform id, and `expiresUnixSeconds`, returns the public playlist URL. Segment URLs are not rewritten again. Content already wrote them.
- [x] **3.6** `Gateway:JsonTimeoutSeconds` sets the downstream timeout. Decoder selection is not a `Recognition:Mode` switch. A set `Gateway:RecognitionBaseUrl` selects `HttpScanDecoder`. Otherwise `Gateway:AllowFixtureDecoder=true` selects `FixtureScanDecoder`. Otherwise the decoder is `ClosedScanDecoder`. The AppHost sets the Recognition URL and `AllowFixtureDecoder` false.
- [x] **3.7** `DependencyInjection.cs` — `AddGatewayApplication` scans this assembly for `IUseCase` implementations. A second call does not register the same use case again. Validators are scanned by `AddShenokApi`.

A port method that talks to HTTP accepts `CancellationToken` and passes it through. A canceled request does not start the next downstream call.

---

## 4. Authentication proxy

Thin pass-through. The Gateway does not hash passwords, store refresh tokens, or call Kavenegar.

- [x] **4.1** `POST /register` → Identity `POST /register`. Anonymous.
- [x] **4.2** `POST /otp/request` → Identity. Anonymous.
- [x] **4.3** `POST /otp/confirm` → Identity. Anonymous. The token body is Identity's response.
- [x] **4.4** `POST /login` → Identity. Anonymous.
- [x] **4.5** `POST /refresh` → Identity. `VerifiedCaller`. Forward the body unchanged.
- [x] **4.6** `POST /logout` → Identity. `VerifiedCaller`.
- [x] **4.7** `GET /users/me`, `PATCH /users/me`, `POST /users/me/password`. `VerifiedCaller`. `X-User-Id` is the token `sub`.
- [x] **4.8** `GET /users/{username}`. `VerifiedCaller`. Public profile is not an anonymous route.

---

## 5. Scan saga

`Scans/UseCases/ScanWaveform/`.

Request: `scanId` (string, trim, length 1–64) and the image stream. The validator rejects an empty id, an id longer than 64, a missing image, a content type other than jpeg or png, and a length outside 1 byte through 8 MB.

`ScanWaveformUseCase`:

- [x] **5.1** Decode. A null hit throws `NotFoundException` with detail `No waveform matched.` Do not call Content or Engagement.
- [x] **5.2** Resolve the target. `Voice`: `GetVoice`, then `GetPage`. `Page`: `GetPage`, then the first voice in `Voices`. No voice on the page, or an unknown id, throws `NotFoundException`. `Status == Archived` throws `ForbiddenException` with detail `Archived pages are hidden from new scans.`
- [x] **5.3** Call `IssuePlaylist(voiceId, waveformId)` **before** `RegisterScan` on every attempt, including a retry. Content's rejection propagates and Engagement is not called.
- [x] **5.4** `RegisterScan(scanId, waveformId, voiceId, pageId)` with `X-User-Id`. A second call with the same id returns the stored snapshot and does not unlock again.
- [x] **5.5** A retry still issues the playlist before `RegisterScan`. Engagement returns the stored snapshot and does not write a second unlock.
- [x] **5.6** Build `audioUrl` from `IPlaybackLink` and `expiresUnixSeconds` returned by Content. Do not put the playlist text in the scan JSON.
- [ ] **5.7** Response, and only these fields:

```json
{
  "voice": { "id": "...", "title": "...", "audioUrl": "https://.../audio/{voiceId}/playlist.m3u8?exp=...&sig=...", "duration": 180 },
  "page": { "id": "...", "title": "..." },
  "promptFollow": true,
  "resumePositionSeconds": 0
}
```

`duration` is the number Content returned. `promptFollow` and `resumePositionSeconds` are the Engagement values, unchanged.

```mermaid
flowchart TD
  scan[POST /scans]
  decode[IScanDecoder]
  catalog[Content GetPage and GetVoice]
  playlist[Content IssuePlaylist]
  receipt[Engagement RegisterScan]
  scan --> decode
  decode -->|miss| stop404[404 and stop]
  decode -->|hit| catalog
  catalog -->|archived or empty| stop4xx[403 or 404 and stop]
  catalog --> playlist
  playlist -->|revoked or not ready| stopConflict[Content status and stop]
  playlist --> receipt
  receipt --> response[Flow B JSON]
```

`FixtureScanDecoder` accepts a short `fixture:` text payload only when `Gateway:AllowFixtureDecoder` is true and `Gateway:RecognitionBaseUrl` is empty. A real image is a miss. `HttpScanDecoder` posts the image to Recognition `POST /internal/decode`. The AppHost sets the Recognition URL, so the fixture decoder is not selected there. Phase 5 did not replace `ScanWaveformUseCase`.

---

## 6. Page view

`Pages/UseCases/OpenPage/`. `GET /pages/{pageId}`. `VerifiedCaller`.

- [x] **6.1** `GetPage` on the internal catalog route.
- [x] **6.2** `GetListeningState` with the page id and the ordered voice ids.
- [x] **6.3** Allow the response only when the token `sub` equals `ownerId`, the caller is an admin, or `unlocked` is true. Otherwise `ForbiddenException`. Do not return the voice list on that failure.
- [x] **6.4** `subscriberCount` comes from `GetPage`. A failure of that read fails the page view. A missing counter value is `0`. A stored zero is a real zero.
- [x] **6.5** Response matches Flow E. Voice order is Content's order. `isCompleted` and `positionSeconds` come from Engagement. A voice Engagement does not know is `isCompleted: false` and `positionSeconds: 0`. No `audioUrl` on a voice.

```json
{
  "page": { "id": "...", "title": "...", "coverUrl": "...", "subscriberCount": 42 },
  "isFollowing": true,
  "voices": [
    { "id": "...", "title": "...", "duration": 180, "isCompleted": true, "positionSeconds": 180 }
  ]
}
```

---

## 7. Follow, progress, and later playback

- [x] **7.1** `POST /pages/{pageId}/follow` → Engagement follow. `200` with an empty body on success.
- [x] **7.2** `DELETE /pages/{pageId}/follow` → Engagement unfollow. Same `200`.
- [x] **7.3** `POST /voices/{voiceId}/progress` body `playSessionId`, `positionSeconds`, `completed`, `isSeek`. Forward to Engagement. The Gateway does not apply the monotonic-position rule and does not mark a play.
- [x] **7.4** `POST /voices/{voiceId}/playback`. `VerifiedCaller`. Load the voice and its page. Allow when `sub` is the owner or `CanPlay` is true. Then `IssuePlaylist(voiceId, waveformId: null)` and return `{ "audioUrl", "duration", "expiresUnixSeconds" }`. This is how a listener starts a voice from the page list. The scan response is the other way.
- [x] **7.5** `GET /audio/{voiceId}/playlist.m3u8`. No bearer token. Require `exp` and `sig`. A scan URL may also carry `waveformId`. A bad signature is `403`. An expiry in the past is `403`. On success, call `IssuePlaylist` and return the playlist text as `application/vnd.apple.mpegurl`. This second issue refreshes segment signatures inside the still-valid playlist URL.
- [x] **7.6** `GET /audio/{voiceId}/segments/{*path}`. No bearer token. Verify `exp` and `sig` over the resource path. Then stream §2.1. A bad signature does not call Content.

`POST /voices/{voiceId}/playback` is the authorization gate. The playlist and segment GETs trust the HMAC for their short life. A leaked URL dies at `exp`. The blob stays private.

---

## 8. Creator proxy

`VerifiedCaller` on every route. Forward the body, including the upload stream, and return Content's status. Do not re-check owner or creator in the Gateway. Content already does.

- [x] **8.1** Page create, update, publish, archive, reorder, add existing voice.
- [x] **8.2** Voice upload. Multipart. Request size limit `100 MB + 64 KB`, the same ceiling as Content's `AudioAsset.MaxSourceSizeBytes`. Stream the file. Do not buffer the whole source into a `byte[]`.
- [x] **8.3** Voice title update. `PUT /voices/{voiceId}`.
- [x] **8.4** `POST /waveforms` and `POST /waveforms/{waveformId}/revoke`. The register response, including the bar layout, is passed through.

---

## 9. Tests

Fakes implement the four ports. No Postgres, no Azurite, no Recognition process, no actor system.

- [x] **9.1** Application tests. `Shenok.Back.Gateway.Application.Tests` covers the saga, page view, follow, progress, and playback.
  - Decode miss does not call Content or Engagement.
  - Archived page does not call Engagement.
  - Page target with no voice does not call Engagement.
  - Playlist rejection does not call `RegisterScan`.
  - A successful scan calls `IssuePlaylist` then `RegisterScan` and returns Flow B with a signed `audioUrl`.
  - A second `scanId` calls `RegisterScan` and does not depend on a new unlock. The fake records one unlock.
  - Page view merges follow, unlock, positions, and `subscriberCount`. A stranger who is not the owner and not unlocked is forbidden, and the voice titles are not in the exception.
  - Owner can open a page that is not unlocked.
  - Playback proxy allows the owner and an unlocked listener, and refuses anyone else before `IssuePlaylist`.
  - Follow and progress forward the body and never set a user id on it.
  - `Gateway:AllowFixtureDecoder` selects `FixtureScanDecoder` only when `Gateway:RecognitionBaseUrl` is empty. The AppHost sets that URL and sets the flag false. A non-boolean flag fails startup.
- [x] **9.2** API tests. `Shenok.Back.Gateway.Api.Tests` hosts the real routes with fake ports behind `GatewayHost`. No Postgres, no Azurite, and no Recognition process.
  - Anonymous `POST /scans` is `401` problem+json.
  - A token with `verified` other than `true` is `403`.
  - Register, OTP request, OTP confirm, and login are reachable without a token and are forwarded.
  - Refresh without a token is `401`.
  - One scan returns the Flow B document. The repeated `scanId` leaves the fake Engagement store unchanged.
  - `GET /pages/{pageId}` returns Flow E and includes no `audioUrl`.
  - Follow and progress return the downstream status.
  - Playlist and segment routes reject a bad `sig` and an expired `exp` without calling Content.
  - A valid segment signature calls the segment port once.
  - Upload over the size limit does not call Content.
  - `/health` is `200` without a token.
  - Neither assembly references Akka.
  - A downstream problem is preserved. An unknown exception is `500` with detail `Server error` and does not copy the exception message.

---

## 10. Aspire / hosting

Wired in [AppHost.cs](Shenok.Back/src/AppHost/Shenok.Back.AppHost/AppHost.cs). The Gateway project does not reference Aspire. The test host does not copy the AppHost environment.

- [x] Gateway project on the public endpoint, host port 5080. Identity, Content, Engagement, and Recognition stay internal.
- [x] `Jwt:SigningKey`, `InternalAuth:ApiKey`, and `Playback:SigningKey` from the AppHost, matching Identity and Content.
- [x] `Playback:GatewayBaseUrl` is `http://localhost:5080`.
- [x] `Gateway:RecognitionBaseUrl` is set and `Gateway:AllowFixtureDecoder` is false, so scan uses `HttpScanDecoder`. RabbitMQ is a Content and Recognition resource. The Gateway does not take a broker connection.
- [x] Content's container image includes FFmpeg. The Gateway image does not.

---

## 11. Suggested implementation sequence

1. §1, so the host starts, rejects a bad token, and exposes `/health`.
2. §3 and §4, so a phone can register and log in through the Gateway.
3. §5 with the fixture recognition client and the application tests for the saga.
4. §7.1–§7.3, follow and progress.
5. §2.2 and §6, page view.
6. §2.1 and §7.4–§7.6, playback proxy.
7. §8, creator routes.
8. §9.2, the HTTP exit checks.
9. §10 is wired in the AppHost. Do not add a second host.

§5 is the phase exit. Later sections do not rewrite `ScanWaveformUseCase`.

---

## 12. Out of scope for this plan

- Recognition camera decode, perspective correction, `WaveformIndexEntry`, the inbox, and the Content RabbitMQ publisher (phase 5). The HTTP port is the only piece that stays.
- Idempotent `SubscriberCount` and `PlayCount` updates (phase 6). The Gateway never calls those commands.
- A Gateway call to the counter routes. Engagement's `HttpContentCounters` is the publisher. The Gateway never increments a count.
- A Gateway database, an outbox, or a stored scan of its own.
- `POST /internal/users/{userId}/roles`.
- Public catalog, search, recommendations, notifications, analytics consumers.
- Auto-follow. The scan response already returns `promptFollow`. The switch stays off in Engagement.
- Akka actors, cluster sharding, `EventStream`, and `DistributedPubSub`.
- Kubernetes, a service mesh, and a separate read-model database.

---

## 13. Quick reference

```text
Shenok.Back.Gateway.Api
  JWT, VerifiedCaller, HTTP clients, controllers
  └── Shenok.Back.Gateway.Application
        ScanWaveformUseCase
        OpenPageUseCase
        follow, progress, playback, identity and creator proxies
        ports: IIdentityClient, IContentGateway, IEngagementGateway, IScanDecoder

Engagement ScanReceipt     → the only scan idempotency
Content IssuePlaylist      → revoked, archived, Ready, signed segment URLs
Content PageCounter        → read subscriberCount; Engagement's HTTP counter call increments it
PlaybackSignature          → one HMAC, shared with Content
```

Phase 5 is in the tree. `HttpScanDecoder` posts to Recognition when `Gateway:RecognitionBaseUrl` is set. That did not change the public scan document.
