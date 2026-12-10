# Shenok — Remaining Work

This file is the current gap list. It was written by comparing [scope.md](scope.md), [plan.md](plan.md), [ContentPlan.md](ContentPlan.md), [EngagementPlan.md](EngagementPlan.md), [RecognitionPlan.md](RecognitionPlan.md), and [GatewayPlan.md](GatewayPlan.md) with the source under `Shenok.Back`.

Several plans still describe work that is already in the tree. Use this file for what is left. Do not rebuild a service because an older checkbox is still open.

The product contract stays [scope.md](scope.md). Later phases do not rewrite earlier aggregates. The Gateway stays the only public ingress. Service projects do not take a reference to Aspire. The AppHost, when it exists, turns resources into ordinary configuration keys (`ConnectionStrings__content`, `Messaging__Enabled`, and the same keys the APIs already bind).

---

## Already in the tree

These phases meet their exit checks in code and tests. They are listed so the jobs below stay limited to real gaps.

| Area | What is written |
| :--- | :--- |
| Identity | Register, OTP request, OTP confirm, login, refresh, logout, profile read and update, password change, public profile by username, internal role grant. JWT claims are `sub`, `username`, `roles`, `verified`. The template `WeatherForecast` route and the unused `GetUserProfile` / `UpdateUser` types are removed. |
| Content catalog | Draft, update, upload, reorder, publish, archive, waveform register and revoke, signed playlist issuance, private blobs, FFmpeg packaging actor, waveform outbox rows. Private segment read is `GET /internal/voices/{voiceId}/segments/{*path}`. The WeatherForecast controller and both `Class1` files are removed. |
| Content counters | `PostgresCounterLedger` applies a subscriber delta or a play increment once, guarded by a receipt row. Unfollow at zero stays zero. The internal routes call those use cases. `CounterLedgerTests` covers the double-delivery rule. |
| Engagement | Unlock, follow, unfollow, progress, listening state, scan receipt, play session. `HttpContentCounters` stores a command in the same save and `CounterCommandDispatchService` posts it to Content. The three `Class1` files are removed. |
| Recognition | Index projection, inbox, ImageSharp decoder, layout version 1 geometry, `POST /internal/decode`, RabbitMQ consumer. The consumer and the `waveform-broker` ready check are registered only when `Messaging:Enabled` is true. A closed broker does not stop decode. |
| Content publisher | `OutboxPublisher` claims unpublished waveform rows and confirms them to `shenok.waveforms`. It starts only when `Messaging:Enabled` is true. |
| Gateway, partial | JWT `VerifiedCaller`, corrected scan saga, identity proxy, creator proxy, page-list playback, waveform-less playlist GET, and signed segment GET. Downstream clients exist for Identity, Content, Engagement, and Recognition. Hosting inputs in §5.6 are still for the AppHost. |

`plan.md` still says phases 2–6 are pending and that Content, Engagement, and Recognition are empty templates. That overview is stale. `scope.md` §8 still marks phases 3–6 pending and still says the counter routes answer 501. The routes now update the counts. `ContentPlan.md` and `EngagementPlan.md` still describe the counter port as a no-op. The production registration is `HttpContentCounters`.

---

## Do these in this order

1. **Content segment stream** (§2.1, done) and the **Gateway segment route** (§5.3, done). A signed playlist points at segment URLs. Content streams the private object, and `GET /audio/{voiceId}/segments/{*path}` streams it to the player after the signature check.
2. **Scan saga correction** (§5.1, done). Playlist issuance is before `RegisterScan`. A Content rejection or an archived page does not unlock.
3. **Page-list playback** (§5.3, done). `POST /voices/{voiceId}/playback` returns a playlist URL that does not require a waveform id.
4. **Identity proxy** (§5.2, done). A phone can register and log in through the Gateway. Role grant stays on Identity's internal route.
5. **Creator proxy** (§5.4, done). Page, voice, and waveform writes go through the Gateway. An upload larger than 100 MB + 64 KB is 413 and does not call Content.
6. **Template cleanup** on Identity, Content, and Engagement (done). Identity’s `WeatherForecast` route and unused `GetUserProfile` / `UpdateUser` types are removed. Content’s `WeatherForecast` route and both `Class1` files are removed. Engagement’s three `Class1` files are removed.
7. **Aspire AppHost** for the whole local stack.
8. **One end-to-end pass** of Flows A–F. Leave notifications, recommendations, search, and Kubernetes until that pass is green.

---

## 1. IdentityService

Phase 1 behavior is done. The template and the abandoned profile types are removed. The service is still not on the public edge or in a local host.

### 1.1 Remove the template and the abandoned profile types — done

`WeatherForecastController`, `WeatherForecast`, `GetUserProfile`, and `UpdateUser` are no longer compiled into Identity. The live profile surface is still `GetMyProfile`, `UpdateProfile`, `GetPublicProfile`, and `ChangePassword`.

1. Deleted `src/Services/Identity/Shenok.Back.IdentityService.Api/Controllers/WeatherForecastController.cs` and `WeatherForecast.cs`.
2. Deleted `Users/UseCases/GetUserProfile/` and `Users/UseCases/UpdateUser/`.
3. `Shenok.Back.IdentityService.Api` builds with 0 warnings and 0 errors. Identity domain tests: 18 passed. Identity integration tests: 16 passed. The Identity API, Application, Domain, and Infrastructure assemblies contain no `WeatherForecast`, `GetUserProfile`, or `UpdateUser` type name.
4. A running Identity host on `http://localhost:5203` answers `GET /WeatherForecast` with 404 after `X-Internal-Key` is supplied (the same status as any unknown path). Without the key the shared middleware answers 401 before routing. Swagger lists no WeatherForecast path. `GET /users/me` is still a route.

### 1.2 Leave these Identity behaviors alone — respected

No public catalog, guest token, or `UserRegistered` consumer was added. Role grant stays `POST /internal/users/{userId}/roles`. The Gateway must not expose that route. Phone OTP stays behind `ISmsSender`. Email OTP stays behind `IEmailSender`.

Hosting for this service is in [§6](#6-entire-project). The public routes are in [§5.2](#52-identity-proxy).

---

## 2. ContentService

Phase 2, the waveform publisher, the phase 6 counter ledger, the private segment read, and the template cleanup are written. What is left for this service is the AppHost wiring in [§2.3](#23-content-hosting-inputs). The player-facing segment route is written in [§5.3](#53-playback-from-the-page-list-and-segment-proxy).

### 2.1 Stream one private HLS segment — done

`HlsPlaylistSigner` rewrites every segment to:

```text
{authority}{pathPrefix}/audio/{voiceId}/segments/{relativePath}?exp={unix}&sig={hmac}
```

The signature covers `{pathPrefix}/audio/{voiceId}/segments/{escapedPath}`. Content now opens that private object for the Gateway. Blob containers stay private. The Gateway still must not receive a storage connection string. The Gateway route itself is not part of this job.

1. `IBlobStorage.OpenReadAsync` returns `OpenedBlob` (stream, content type, length) or null. `AzureBlobStorage` uses `OpenReadAsync` with `BlobOpenReadOptions(allowModifications: false)`. A missing blob is null, not an empty stream.
2. `OpenVoiceSegmentUseCase` requires the internal caller, loads the voice, and requires `PackagingStatus.Ready` through `EnsureReadyForPlayback`. A path that fails the shared `SegmentPath` rules (the same character rules as `HlsPlaylistSigner.NormalizeSegment`) is `409` with detail `Segment path is invalid.` and does not call storage. A path that carries a prefix other than this voice’s `SegmentPrefix` is the same rejection. The voice’s own prefix is stripped, then the relative name is joined back onto that prefix. A missing object is `404` with detail `Segment was not found.`
3. `GET /internal/voices/{voiceId:guid}/segments/{*path}` is on `InternalPlaybackController` with `[InternalService]`. The internal API key is required. `X-User-Id` is not. The body is streamed as `video/mp2t` through `FileStreamResult`. It is not base64 and it is not copied into a `byte[]`.
4. `Shenok.Back.ContentService.Api` builds with 0 warnings and 0 errors. Content application tests: 72 passed, 0 warnings. Content API tests: 47 passed, 0 warnings. Blob storage tests (`AzureBlobStorageTests` and `AzureBlobStorageGuardTests`): 28 passed, 0 warnings. A ready voice returns the stored bytes. An anonymous container read still fails. `..`, `?`, `#`, and a foreign prefix do not call storage. A missing object is 404. Pending and failed packaging are rejected and do not call storage.
5. Kestrel canonicalizes a `..` segment before the action, so an HTTP request that contains `foo/../secret.ts` arrives as `secret.ts`. The use case still rejects `..` when that path is what it receives. The application tests cover that case directly.

`GET /internal/pages/{pageId}/counter` from GatewayPlan §2.2 is not a separate job. `PostgresPageCatalogReader` already returns `subscriberCount` on the internal page read, and `OpenPageUseCase` copies it into Flow E. Keep that read. A failure of the page read already fails the page view.

### 2.2 Remove the Content template types — done

`WeatherForecastController`, `WeatherForecast`, and both Content `Class1` files are no longer compiled.

1. Deleted `src/Services/Content/Shenok.Back.ContentService.Api/Controllers/WeatherForecastController.cs` and `WeatherForecast.cs`.
2. Deleted `src/Services/Content/Shenok.Back.ContentService.Application/Class1.cs` and `src/Services/Content/Shenok.Back.ContentService.Infrastructure/Class1.cs`.
3. The Content API, Application, and Infrastructure assemblies have no `WeatherForecast` or `Class1` type. Swagger has no WeatherForecast path. `CounterUpdateDeferredException` and the 501 branch in `UseCaseHttp` are still there. The live counter use cases do not throw it.

### 2.3 Content hosting inputs

These values are applied when the AppHost in [§6](#6-entire-project) is wired. This pass did not add an AppHost, a Dockerfile, or new Content settings.

When the AppHost is wired, this service needs:

- Postgres database `content` → `ConnectionStrings:content`
- Azurite → `ConnectionStrings:blobs`
- `Messaging:Enabled=true` and `ConnectionStrings:rabbitmq`
- `Playback:SigningKey` and `Playback:GatewayBaseUrl` equal to the Gateway’s values
- `InternalAuth:ApiKey` equal to the key the Gateway and Engagement send
- `Database:MigrateOnStartup=true` on the single local process
- FFmpeg on the Content container image, because `FfmpegAudioPackager` runs in this process

The image does not need RabbitMQ client configuration beyond the connection string. The publisher already declares `shenok.waveforms`, the dead-letter exchange, and the two routing keys.

---

## 3. EngagementService

Phase 3, the phase 6 counter client, and the template cleanup are written. `IContentCounters` in production is `HttpContentCounters`. `NoOpContentCounters` remains the test double and should stay. What is left for this service is the AppHost wiring in [§3.2](#32-hosting-inputs).

### 3.1 Delete the leftover `Class1` types — done

The three scaffold types are no longer compiled. Nothing referenced them. No outbox table, Akka package, or second counter path was added. Follow and play still write `counter_commands`, and `CounterCommandDispatchService` still retries them.

1. Deleted `src/Services/Engagement/Shenok.Back.EngagementService.Domain/Class1.cs`, `src/Services/Engagement/Shenok.Back.EngagementService.Application/Class1.cs`, and `src/Services/Engagement/Shenok.Back.EngagementService.Infrastructure/Class1.cs`.
2. `EngagementHostTests.Template_types_are_not_compiled_into_engagement` asserts the Domain, Application, and Infrastructure assemblies contain no `Class1` type.
3. `Shenok.Back.EngagementService.Api` builds with 0 warnings and 0 errors. The Engagement API test project builds with 0 warnings and 0 errors. Domain tests: 30 passed. Application tests: 33 passed. Infrastructure tests: 24 passed. API tests: 43 passed.

### 3.2 Hosting inputs

These values are applied when the AppHost in [§6](#6-entire-project) is wired. This pass did not add an AppHost, a Dockerfile, or new Engagement settings.

- Postgres database `engagement` → `ConnectionStrings:engagement`
- `ContentCounters:BaseUrl` is the Content base URL. `ContentCounterOptions.IsValid` rejects a missing or relative URL at startup, so Engagement does not boot without it.
- `ContentCounters:TimeoutSeconds` and `DispatchSeconds` stay inside the validated ranges (1–30 and 1–60).
- `InternalAuth:ApiKey` is the same key Content accepts. The counter `HttpClient` sends it as `X-Internal-Key`.
- `Database:MigrateOnStartup=true` on the single local process.
- No Azurite, no FFmpeg, and no RabbitMQ on this service.

`Engagement:AutoFollowOnScan` stays false. The scan response already carries `promptFollow`.

---

## 4. RecognitionService

The phase 5 service is written: domain index rules, apply use cases, decoder, inbox, consumer, API, and the tests named in `RecognitionPlan.md` §9. The checkboxes §1.4 and §1.4c (delete `Class1`, replace `Matching/` with `Imaging/`) match the tree. There is no `Class1` and the decoder lives under `Imaging/`. `RecognitionPlan.md` still shows those two boxes open. [§6.3](#63-plan-documents-to-correct-after-the-code-lands) is the pass that updates the plan documents. Do not delete those types again.

No further Recognition feature work is required before the AppHost. `ScanWaveformUseCase` was not changed.

### 4.1 Hosting inputs — service contract done

The AppHost in [§6](#6-entire-project) still has to emit these values. This pass did not add an AppHost, a Dockerfile, or a Gateway URL. `appsettings.json` keeps empty connection strings and `Messaging:Enabled` false, so the existing test hosts still boot without a broker.

When the AppHost is wired, this service needs:

- Postgres database `recognition` → `ConnectionStrings:recognition`. A missing or blank value throws `ConnectionStrings:recognition is required.` before any service is registered.
- `Messaging:Enabled=true` and `ConnectionStrings:rabbitmq` on this service and on Content together. The flag defaults to false. The inbox consumer and the `waveform-broker` ready check are registered only when it is true. A missing rabbit connection string then throws before the consumer is registered.
- Decode does not use the consumer. With messaging on and the broker port closed, the host stays up, the broker ready check is `Unhealthy` with detail `The waveform broker is not connected.`, and `POST /internal/decode` still returns the hit from the index port. That test does not open Postgres.
- `Database:MigrateOnStartup=true` on the single local process. The default is true. `false` skips startup migration. Ready probes do not migrate.
- `InternalAuth:ApiKey` shared with the Gateway. A blank key stops startup before the process listens and registers nothing.
- `/ready` is the database check, plus `waveform-broker` only when messaging is enabled. Both use `DependencyInjection.ReadyTag`. `/health` stays the process check.
- The Gateway resource gets `Gateway:RecognitionBaseUrl` pointed at this service. That selects `HttpScanDecoder`. Leave `Gateway:AllowFixtureDecoder` false outside Development.
- The Recognition assemblies reference neither FFmpeg, OpenCV, Emgu, Akka, nor Aspire. ImageSharp and `RabbitMQ.Client` are referenced by Infrastructure only.

Do not change `ScanWaveformUseCase` while wiring this URL. A miss is already HTTP 404 with detail `No waveform matched.`

1. `RecognitionHost.ReadyTag` now uses the infrastructure `ReadyTag` constant, and the broker check is registered under `BrokerHealthCheckName` (`waveform-broker`). The `/ready` filter and the check cannot drift.
2. `RecognitionHostingTests` locks the connection string, the messaging gate, the closed-port broker, and startup without a broker. `RecognitionHostTests` locks the API key, migration default, ready tags, absent template and native-image references, and decode while the real consumer is aimed at a closed port. That decode test uses an index double so it does not open Postgres. `IndexPersistenceTests` still covers a stored row when Docker is available.
3. `Shenok.Back.RecognitionService.Api` builds with 0 C# warnings and 0 errors. The only build warning is the existing SixLabors license notice from the ImageSharp package targets. Domain tests: 21 passed, 0 warnings. Application tests: 24 passed, 0 warnings. Infrastructure tests: 14 passed, 9 skipped (the existing Postgres and RabbitMQ facts; Docker was not available). API tests: 13 passe+d.

---

## 5. Gateway

The host, JWT gate, corrected scan saga, identity proxy, creator proxy, page-list playback, waveform-less playlist, and segment proxy are written. What is left on the Gateway is the hosting input list in [§5.6](#56-gateway-hosting-inputs), which the AppHost still has to emit.

Projects stay `Shenok.Back.Gateway.Api` and `Shenok.Back.Gateway.Application`. No domain project, no database, no Akka package.

### 5.1 Correct the scan saga — done

`ScanWaveformUseCase` decodes, resolves the target, rejects an archived page, issues the playlist, and then calls `RegisterScan`. `audioUrl` is the Gateway playlist URL. The old branch that unlocked first, and the branch that returned `audioUrl: null` when packaging was not `Ready`, are gone.

`GatewayPlan.md` §5 and scope Flow B require this order for every `scanId`, including a retry:

1. Decode. `RecognitionMiss` throws `NotFoundException` with detail `No waveform matched.` Do not call Content or Engagement.
2. Resolve the target. A Page target uses the first voice. No voice, or an unknown id, is 404 and does not call Engagement. `Archived` is 403 with detail `Archived pages are hidden from new scans.` and does not call Engagement.
3. Call `IssuePlaylist(voiceId, waveformId)` **before** `RegisterScan`. Content’s rejection (revoked, not ready, wrong target, archived) propagates. Engagement is not called.
4. `RegisterScan`. A second call with the same `scanId` returns the stored `promptFollow` and `resumePositionSeconds` and does not unlock again.
5. A retry uses the same order. `IssuePlaylist` runs once per request, then `RegisterScan`. Engagement dedupes the unlock. Do not add a created flag to `RegisterScanResponse`.
6. `audioUrl` is the short-lived Gateway playlist URL from `IPlaybackLink` and the expiry Content returned. The playlist text stays out of the scan JSON.

`IContentGateway.IssuePlaylistAsync` takes `Guid?`. The scan path still passes the decoded waveform id. A null id is omitted from the JSON, which is the page-list form in §5.3. `Guid.Empty` is sent and is not treated as the page-list form.

Steps:

1. Change `ScanWaveformUseCase` to the order above. Delete the branch that returns a scan with `audioUrl: null` for a voice that is not `Ready`.
2. Update `ScanWaveformTests` so a playlist rejection does not call `RegisterScan`, an archived page does not call Engagement, and a repeated `scanId` still issues a playlist without a second unlock.
3. `Shenok.Back.Gateway.Application.Tests` covers this order: a playlist rejection registers no scan, an archived page calls neither Engagement nor playback, and a repeated `scanId` issues another playlist while `RegisterScan` unlocks once.

Engagement's `RegisterScanResponse` still has no "already created" flag. The Gateway does not add one. It issues the playlist before `RegisterScan` on every attempt, and Engagement dedupes the unlock.

### 5.2 Identity proxy — done

`IdentityController` forwards the routes below through `IIdentityClient` on the existing Identity `HttpClient`. The mobile client does not call Identity’s port.

Open routes, and only these, skip `VerifiedCaller`:

| Gateway | Forwards to Identity |
| :--- | :--- |
| `POST /register` | `POST /register` |
| `POST /otp/request` | `POST /otp/request` |
| `POST /otp/confirm` | `POST /otp/confirm` |
| `POST /login` | `POST /login` |

`VerifiedCaller` routes:

| Gateway | Forwards to Identity |
| :--- | :--- |
| `POST /refresh` | `POST /refresh` |
| `POST /logout` | `POST /logout` |
| `GET /users/me` | `GET /users/me` |
| `PATCH /users/me` | `PATCH /users/me` |
| `POST /users/me/password` | `POST /users/me/password` |
| `GET /users/{username}` | `GET /users/{username}` |

Steps:

1. Add `IIdentityClient` under `Gateway.Application/Common/Interfaces` with one method per row. Methods take the body fields and a `CancellationToken`. They return the downstream status and body.
2. Implement it on the existing Identity `HttpClient`. `DownstreamHeadersHandler` already sets `X-Internal-Key`, `X-Correlation-Id`, and `X-User-Id` from the token when a caller exists. Do not put `userId` in the JSON.
3. Add thin controllers. Pass the body through. Do not hash passwords, store refresh tokens, or call Kavenegar.
4. `POST /refresh` and `POST /logout` require a still-valid access token. The refresh token travels in the body to Identity.
5. Do not proxy `POST /internal/users/{userId}/roles`.
6. API tests: the four open routes answer without a token and are forwarded; refresh without a token is 401; a token whose `verified` claim is not `true` is 403; a downstream problem status and body are preserved, including `traceId` `downstream`. `POST /internal/users/{userId}/roles` is not a Gateway route.

Identity problems are returned as the downstream status and body. They are not rewritten through the Gateway exception mapper. A transport failure is still HTTP 503.

### 5.3 Playback from the page list, and segment proxy — done

Two playback doors are written. The scan response is one. Page-list play is the other.

**Start playback.** `POST /voices/{voiceId}/playback` with `VerifiedCaller`. Load the voice and its page. Allow the call when `sub` equals `ownerId` or `CanPlay` is true. Then `IssuePlaylist(voiceId, waveformId: null)` and return `{ audioUrl, duration, expiresUnixSeconds }`. Anyone else is forbidden before `IssuePlaylist`. This is how a listener starts a voice from Flow E.

**Playlist URL without a waveform.** `IPlaybackLink` signs both forms. The scan form is `/audio/{voiceId}/playlist.m3u8?waveformId={id}&exp=&sig=`. The page-list form is `/audio/{voiceId}/playlist.m3u8?exp=&sig=`, the resource Content uses when there is no waveform. `OpenPlaylist` verifies the form that matches the query. A bad `sig` or an `exp` in the past is 403 and does not call Content. On success, call `IssuePlaylist` again so segment signatures inside the playlist are refreshed. Return `application/vnd.apple.mpegurl` and `Cache-Control: no-store`.

**Segments.** `GET /audio/{voiceId}/segments/{*path}` is anonymous. Verify `exp` and `sig` over the exact resource path Content built (`{pathPrefix}/audio/{voiceId}/segments/{escaped}`), using `PlaybackSignature.Matches` and the Gateway signing key. Then stream [§2.1](#21-stream-one-private-hls-segment). A bad signature does not call Content.

`HttpContentGateway.IssuePlaylistAsync` accepts `Guid?` and omits a null waveform from the JSON so Content treats it as a non-scan issue. `Guid.Empty` is still sent.

Steps:

1. Widen `IContentGateway.IssuePlaylistAsync` and `HttpContentGateway` to `Guid?`.
2. Add `StartPlaybackUseCase` and `POST /voices/{voiceId}/playback`.
3. Extend `IPlaybackLink` and `OpenPlaylistUseCase` for the waveform-less playlist URL. Keep the existing scan URL working.
4. Add `OpenSegment` on `IContentGateway` and `GET /audio/{voiceId}/segments/{*path}`.
5. Application tests: owner and unlocked listener can start playback; a stranger cannot, and `IssuePlaylist` is not called; follow and progress still never put `userId` on the body.
6. API tests: playlist and segment routes reject a bad `sig` and an expired `exp` without calling Content; a valid segment signature calls the segment port once.

The Gateway does not open Azurite and does not increment `SubscriberCount` or `PlayCount`. Admin is not a third door on `POST /voices/{voiceId}/playback`. The caller must be the page owner or `CanPlay` must be true.

Application tests cover the owner, an unlocked listener, and a stranger who does not get a playlist. API tests cover a bad signature and an expired `exp` on both the playlist and the segment, and one valid segment stream.

### 5.4 Creator proxy — done

`VerifiedCaller` on every route. Forward the body, including the upload stream, and return Content’s status. Do not re-check owner or creator. Content already does, using `X-User-Id` and `X-User-Roles`.

| Gateway | Content |
| :--- | :--- |
| `POST /pages` | `POST /pages` |
| `PUT /pages/{pageId}` | `PUT /pages/{pageId}` |
| `POST /pages/{pageId}/publish` | `POST /pages/{pageId}/publish` |
| `POST /pages/{pageId}/archive` | `POST /pages/{pageId}/archive` |
| `PUT /pages/{pageId}/voices/order` | `PUT /pages/{pageId}/voices/order` |
| `POST /pages/{pageId}/voices/{voiceId}` | `POST /pages/{pageId}/voices/{voiceId}` |
| `POST /pages/{pageId}/voices` | `POST /pages/{pageId}/voices` (multipart) |
| `PUT /voices/{voiceId}` | `PUT /voices/{voiceId}` |
| `POST /waveforms` | `POST /waveforms` |
| `POST /waveforms/{waveformId}/revoke` | `POST /waveforms/{waveformId}/revoke` |

Steps:

1. Add one `IContentGateway` method per row. The upload method takes a stream, content type, and declared length.
2. Set the request size limit to `100 MB + 64 KB`, the same ceiling as `AudioAsset.MaxSourceSizeBytes`. Stream the file. Do not buffer the source into a `byte[]`.
3. Pass the waveform register response through, including the bar layout.
4. API test: a declared body over the size limit is HTTP 413, the upload stream is not read, and Content is not called. A small multipart upload is streamed, and the waveform response keeps its body and a relative `Location`.

`RejectOversizedUpload` runs before the form value provider. Kestrel's own size failure would otherwise become a 400 validation problem from `[ApiController]`. `[RequestSizeLimit]` still raises the per-request ceiling to 100 MB + 64 KB so a legal upload is not cut by the 30 MB server default.

### 5.5 Gateway tests — done

`Shenok.Back.Gateway.Application.Tests` and `Shenok.Back.Gateway.Api.Tests` cover §5.1–§5.4. Fakes implement the ports. No Postgres, no Azurite, no Recognition process.

Verified with `dotnet test -warnaserror`: Application tests 29 passed, 0 warnings. API tests 94 passed, 0 warnings. The earlier host, decoder, scan, page, follow, progress, and playback-setting tests are in that count.

Also keep the checks that already exist: anonymous `POST /scans` is 401, `/health` is 200 without a token, neither Gateway assembly references Akka, and an unknown exception is 500 with detail `Server error`.

### 5.6 Gateway hosting inputs

- The Gateway project is the only public endpoint. Identity, Content, Engagement, and Recognition stay internal.
- `Jwt:SigningKey` matches Identity (32 characters or more). Issuer `shenok`, audience `shenok-mobile`.
- `InternalAuth:ApiKey` matches every internal service.
- `Playback:SigningKey` and `Playback:GatewayBaseUrl` match Content. `GatewayBaseUrl` is the public origin written into segment URLs.
- `Gateway:IdentityBaseUrl`, `Gateway:ContentBaseUrl`, `Gateway:EngagementBaseUrl`, and `Gateway:RecognitionBaseUrl` are absolute `http(s)` URLs with no credentials, query, or fragment.
- `Gateway:AllowFixtureDecoder=true` only in local Development, and only while Recognition is not running. A set `RecognitionBaseUrl` already wins and selects `HttpScanDecoder`.
- The Gateway image does not include FFmpeg.

---

## 6. Entire project

### 6.1 Aspire AppHost

There is no `src/AppHost` project, no Docker Compose file, and no container image for Content. Each API can start alone. Nothing starts them together with Postgres, Azurite, and RabbitMQ.

Create `src/AppHost/Shenok.Back.AppHost` and add it to `Shenok.Back.slnx`. The AppHost is the only project that references Aspire.Application.ServiceDefaults and Aspire hosting packages stay out of the five services. Map resources with `WithEnvironment` / `WithReference` into the configuration keys below. Do not call `AddServiceDiscovery` from a service.

Resources:

| Resource | Configuration it must emit |
| :--- | :--- |
| One Postgres server | Databases `identity`, `content`, `engagement`, `recognition`. Each API gets `ConnectionStrings__<name>`. |
| Azurite | `ConnectionStrings__blobs` on Content only. |
| RabbitMQ | `ConnectionStrings__rabbitmq` on Content and Recognition. `Messaging__Enabled=true` on both. |
| Identity | Connection string, `InternalAuth__ApiKey`, `Jwt__SigningKey`. Internal endpoint only. `Database__MigrateOnStartup=true`. |
| Content | Connection strings for database, blobs, and RabbitMQ. Playback signing key and Gateway base URL. Internal API key. Messaging enabled. FFmpeg in the image (`ffmpeg` and `ffprobe` on `PATH`). Internal endpoint only. |
| Engagement | `ConnectionStrings__engagement`, `ContentCounters__BaseUrl` = Content’s internal base URL, shared internal API key. Internal endpoint only. |
| Recognition | `ConnectionStrings__recognition`, RabbitMQ, messaging enabled, shared internal API key. Internal endpoint only. |
| Gateway | Public endpoint. The four base URLs, JWT signing key, internal API key, playback signing key, `Playback__GatewayBaseUrl` = the Gateway’s public base URL, `Gateway__RecognitionBaseUrl` set, `Gateway__AllowFixtureDecoder=false`. |

Steps:

1. Add the AppHost with `dotnet new aspire-apphost` (or the equivalent SDK template for the repo’s .NET 10 SDK) and reference the five API projects.
2. Add Postgres, Azurite, and RabbitMQ. Pass connection strings through under the names the infrastructure `Add*` methods already require (`identity`, `content`, `engagement`, `recognition`, `blobs`, `rabbitmq`). Missing `ConnectionStrings:content` or `ConnectionStrings:blobs` already throws at Content startup. Missing `ContentCounters:BaseUrl` already throws at Engagement startup. Missing `ConnectionStrings:rabbitmq` throws when messaging is enabled.
3. Generate one local `InternalAuth:ApiKey`, one `Jwt:SigningKey` of at least 32 characters, and one `Playback:SigningKey`. Inject the same values into every process that reads them. Do not commit real secrets. Development `appsettings` may keep empty keys; the AppHost supplies them as environment variables.
4. Give Content a Dockerfile (or a project publish image) that installs FFmpeg and copies the published API. Recognition and the Gateway do not install FFmpeg or OpenCV.
5. Bind the Gateway to the only external port. Do not publish host ports for the four service APIs in the default local profile.
6. Boot the AppHost. Confirm `/health` on the Gateway and on each internal service, then `/ready` on Identity, Content, Engagement, and Recognition. Content and Recognition `/ready` include the broker only because messaging is enabled.
7. Run the existing test suites. They must still pass with `Messaging:Enabled` false and without a broker, which is how the Content and Recognition test hosts are written. The AppHost flag does not change that default in `appsettings.json`.

### 6.2 End-to-end check after the AppHost boots

Run this once, against the AppHost, before calling the backend complete. Use a verified user. An unverified token is 403 on every Gateway route except register, OTP request, OTP confirm, and login.

1. **Flow A.** Register, confirm OTP, grant `ContentCreator` through Identity’s internal role route (not through the Gateway). Draft a page, upload a source under 100 MB, wait until packaging is `Ready`, reorder, publish. Register a waveform and confirm the response includes layout version 1 bar heights. Confirm a `WaveformRegistered` row is published and Recognition’s index has one active row for that code. Revoke. Confirm the index has no active hit and the row is a tombstone. Publish a second time is 409. Publish while a voice is `Pending` or `Failed` is rejected.
2. **Flow B.** `POST /scans` with a token, a `scanId`, and a JPEG or PNG of that card. The body is voice, page, `promptFollow: true`, `resumePositionSeconds`, and an `audioUrl`. Repeating the same `scanId` returns the same engagement snapshot and does not add a second unlock. No token is 401. A damaged image, an unknown code, and the revoked card are 404 `No waveform matched.` and do not unlock. An archived page is 403 and does not unlock.
3. **Playback.** `GET` the playlist URL with no bearer token. The body is `application/vnd.apple.mpegurl` and every segment URI is a Gateway URL with `exp` and `sig`. `GET` one segment and receive bytes. A bad `sig` or a past `exp` is 403 and Content is not asked to open the blob.
4. **Flow E.** `GET /pages/{pageId}` as the owner before any scan, and as the listener after the scan. The voice list has durations, completion, and position, and no `audioUrl`. `subscriberCount` is present. A stranger who is not the owner and has not unlocked the page is 403 and the voice titles are not in the response.
5. **Flow C.** `POST /pages/{pageId}/follow`, then the same call again. `subscriberCount` moves by one. `DELETE` follow moves it back by one. A second unfollow stays at zero and does not go negative.
6. **Flow F.** `POST /voices/{voiceId}/playback` as the unlocked listener, then `POST /voices/{voiceId}/progress` with a `playSessionId`. The first accepted report counts one play. A later tick of the same id does not. A smaller position without `isSeek` does not rewind. `completed: true` stays true after a later `completed: false`.
7. **Bus restart.** Restart Recognition and redeliver the same waveform event id. The index still has one row.

### 6.3 Plan documents to correct after the code lands

Update the status tables so the next change does not repeat finished work. Do this after the jobs above, not before.

- [scope.md](scope.md) §8: phases 3, 4, 5, and 6 are no longer “pending” once §5 and §6 of this file are done. Phase 0 stays open until the AppHost boots.
- [plan.md](plan.md): replace the “only Identity has real code” baseline. Mark phases 2, 3, 5, and 6 done when their exit checks pass, and leave phase 4 open until the Gateway proxy routes exist.
- [ContentPlan.md](ContentPlan.md): the counter routes are not 501, and the RabbitMQ publisher exists. §9 Aspire is still open until the AppHost lands. Add the segment route to the done list when §2.1 is merged.
- [EngagementPlan.md](EngagementPlan.md): `IContentCounters` is the HTTP publisher, not `NoOpContentCounters`, in production. §9 is still open.
- [GatewayPlan.md](GatewayPlan.md): check §3, §5, §6, and §7.1–§7.3, §7.5 to match the code, and leave §2.1, §4, §7.4, §7.6, §8, and §10 open until this file’s Gateway jobs are done.
- [RecognitionPlan.md](RecognitionPlan.md): §1.4 and §1.4c are done. §10 waits on the AppHost.

### 6.4 Explicitly not in this remaining list

Do not build these while finishing the jobs above:

- Consumers for `PageUnlocked`, `VoiceCompleted`, and `UserRegistered`
- Recommendations, notifications, and analytics
- A public catalog, browse, or search
- Turning `Engagement:AutoFollowOnScan` on
- Kubernetes, a service mesh, Kafka, MassTransit, OpenCV, or a separate read-model database
- A Gateway database, a Gateway outbox, or a Gateway copy of the scan
- Akka actors in Engagement, Recognition, or the Gateway. Content’s local packaging graph stays as it is.
- Sharing one EF context or one database across services

---

## 7. Exit check for the whole backend

The backend is complete for the MVP sequence when all of the following are true:

- A phone can register, confirm OTP, and log in only through the Gateway.
- A creator can upload, publish, and register a waveform only through the Gateway.
- A rendered layout version 1 card scans to that voice. A card that fails correction does not unlock.
- The same `scanId` does not unlock twice. Archive and revoke do not unlock.
- The playlist and its segments play through short-lived Gateway URLs. The blob container stays private.
- Follow and the first progress report move `SubscriberCount` and `PlayCount` once. Redelivery does not move them again. Unfollow cannot push the subscriber count below zero.
- `dotnet test` on the solution is green, and the AppHost path in §6.2 has been walked once.
