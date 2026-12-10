---
name: Shenok Backend Completion
overview: "The six scope.md phases are in the tree: shared pipeline, Identity, Content, Engagement, the Gateway, the waveform bus, and idempotent counters. The AppHost walks still open are recorded in HostPlan.md."
todos:
  - id: phase-0-foundation
    content: Shared use-case and API pipeline, fix Identity mapping and dispatcher, rename Content domain, wire project references, Aspire AppHost with Postgres and Azurite
    status: completed
  - id: phase-1-identity
    content: Finish User, OtpChallenge, and RefreshToken; OTP, login, refresh, logout, and profile; Kavenegar and email sender ports; domain tests plus one Postgres 409 test
    status: completed
  - id: phase-2-content
    content: WaveformCodec, Page/Voice/WaveformMapping, blob upload, FFmpeg HLS packaging, publish/archive rules, signed playlist issuance
    status: completed
  - id: phase-3-engagement
    content: Unlock, follow, scan receipt, listening record, play session, and the four idempotency/progress invariants
    status: completed
  - id: phase-4-gateway
    content: Gateway scan saga, page view, follow, progress, playback proxy, and JWT boundary. Recognition is HTTP when Gateway:RecognitionBaseUrl is set.
    status: completed
  - id: phase-5-recognition
    content: Content outbox, Recognition inbox, image decoder, register/revoke index convergence
    status: completed
  - id: phase-6-counters
    content: Idempotent subscriber and play counter commands; unfollow floor at zero
    status: completed
isProject: false
---

# Complete the Shenok backend

The product contract is [scope.md](scope.md). The solution [Shenok.Back.slnx](Shenok.Back/Shenok.Back.slnx) has the four services, the Gateway, [Shenok.Back.SharedKernel](Shenok.Back/src/Shared/Shenok.Back.SharedKernel), [Shenok.Back.WaveformCodec](Shenok.Back/src/Shared/Shenok.Back.WaveformCodec), and the AppHost at [Shenok.Back.AppHost](Shenok.Back/src/AppHost/Shenok.Back.AppHost), all on `net10.0`. Identity, Content, Engagement, Recognition, and the Gateway have their use cases, persistence, and tests. The AppHost is the only project that references Aspire. `appsettings.json` keeps `Messaging:Enabled` false. The test hosts do not reference the AppHost and do not receive its environment.

Phases 0 through 6 below are the spec the code followed. Their exit checks are met in code and tests. The sections are not a second implementation list. HostPlan phases M, T, and U are the AppHost walks that are still unrecorded. Do not rebuild a service because an older sentence in this file described the scaffold.

Work in the spec’s phase order. Each phase ends with a client-visible behavior and tests. Later phases add the outbox publisher; they do not rewrite earlier aggregates.

```mermaid
flowchart LR
  phase0[Phase0_Foundation]
  phase1[Phase1_Identity]
  phase2[Phase2_Content_and_codec]
  phase3[Phase3_Engagement]
  phase4[Phase4_Gateway]
  phase5[Phase5_Recognition_bus]
  phase6[Phase6_Counters]
  phase0 --> phase1 --> phase2 --> phase3 --> phase4 --> phase5 --> phase6
```

## Assumptions

These are the working choices where the spec leaves room. Reject any of them when confirming the plan.

- **Upload limits** (the one item scope.md marks open): source file at most **100 MB**, probed duration at most **60 minutes**. Over either limit, upload is rejected before packaging.
- **Email verification** has no named provider. Phone OTP uses Kavenegar behind `ISmsSender`. Email OTP uses `IEmailSender`. Tests and local Development use an in-memory capture. Production fails to start if either sender is unconfigured. Plaintext codes are never logged.
- **Local host** is a .NET Aspire AppHost: one Postgres server (one database per service), Azurite, and RabbitMQ when the waveform bus lands. Services talk over the Aspire network. The Gateway is the only public ingress.
- **HLS** is produced by FFmpeg behind `IAudioPackager` (one audio variant, VOD playlist plus segments). Duration comes from ffprobe, never from the client.
- **Waveform bus** is a transactional outbox/inbox plus `RabbitMQ.Client`. No MediatR, MassTransit, Kafka, or a second read database.
- **Blob** is `Azure.Storage.Blobs` against Azurite. Object keys are random ids.
- **Codec timing:** scope.md lists `Shenok.Back.WaveformCodec` in phase 5, but phase 2 registration must return the bar layout. Build the pure codec in phase 2. Phase 5 adds camera decode and the bus.

## Current gaps to fix first

Identity is about a fifth of its spec:

- [User.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Domain\Aggregates\Users\User.cs) requires email and a password, has a single role, and has no phone, username, or `GrantRole`.
- [UserProfile.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Domain\Aggregates\Users\UserProfile.cs) has display name, avatar, and bio only.
- [UserConfiguration.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Infrastructure\Configurations\UserConfiguration.cs) maps `DisplayName` with `HasColumnType("DisplayName")` and has no unique indexes.
- [DomainEventDispatcher.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Infrastructure\Persistence\DomainEvents\DomainEventDispatcher.cs) calls `GetService` on the open handler type. [DomainEventDispatcherInterceptor.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Infrastructure\Persistence\Interceptors\DomainEventDispatcherInterceptor.cs) runs in `SavedChangesAsync`, after commit.
- [IdentityDbContext.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Infrastructure\Persistence\IdentityDbContext.cs) does not implement `IUnitOfWork`. There is no Npgsql package and no migration.
- [Program.cs](g:\Shenok\Shenok.Back\src\Services\Identity\Shenok.Back.IdentityService.Api\Program.cs) only maps controllers. The API project does not reference Application or Infrastructure.
- `OtpChallenge`, `RefreshToken`, JWT, SMS, and every auth use case are absent. `UpdateUserUseCase` has no execute method. `GetUserProfile` throws `ArgumentNullException` for a missing user and takes a domain `UserId` instead of a `Guid`.
- [Shenok.ContentService.Domain](g:\Shenok\Shenok.Back\src\Services\Content\Shenok.ContentService.Domain) must be renamed to `Shenok.Back.ContentService.Domain`.

## Shared shape used by every phase

Keep the kernel free of ASP.NET and EF: `AggregateRoot`, domain events, `DomainException` only.

Add two small shared projects so four APIs do not copy the pipeline:

- `src/Shared/Shenok.Back.Application.Abstractions` — `IUseCase<TRequest, TResult>`, `IUseCase<TRequest>`, `NotFoundException`, `ConflictException`, `ForbiddenException`.
- `src/Shared/Shenok.Back.Api.Shared` — correlation-id middleware (`X-Correlation-Id` on the log scope and outbound calls), exception-to-problem-details middleware, FluentValidation action filter, health checks, and an assembly scan that registers every `IUseCase` implementation.

Use-case requests take primitive ids. The use case maps them to strongly typed ids. A missing row is a not-found result. Controllers depend on use cases, never repositories. One problem-details body covers validation, conflict, not-found, forbidden, and domain errors. Field errors come from the validation filter; use cases do not re-validate.

Domain events: the interceptor snapshots events in `SavingChangesAsync`, handlers run after a successful commit from a scope (not the root provider), `GetServices` resolves every `IDomainEventHandler<T>`, and an empty handler list is a no-op. Events are cleared only after handlers succeed. Integration events are outbox rows in the same transaction, never published by reflecting over in-process handlers inside `SaveChanges`.

Internal calls carry `X-User-Id`, `X-User-Roles`, `X-Correlation-Id`, and a shared `X-Internal-Key`. The mobile client never sends `userId`.

Tests, added with the phase that creates the behavior:

- Domain tests with no database, xUnit.
- One Postgres Testcontainers test per service once its repository exists.
- Gateway WebApplicationFactory tests with fake downstream clients for the scan saga.

## Phase 0 — Foundation

Exit: Identity API starts under Aspire, duplicate email returns 409, an invalid body uses the shared problem-details shape.

- Rename the Content domain project and point Application, Infrastructure, and the solution at `Shenok.Back.ContentService.Domain`. Wire every service: Domain to SharedKernel, Application to Domain, Infrastructure to Application and Domain, Api to Application, Infrastructure, and Api.Shared.
- Add Npgsql to Identity Infrastructure. `IdentityDbContext` implements `IUnitOfWork`. Fix `DisplayName` to `HasColumnName`. Compare owned values by the stored scalar. Unique index on email (username index arrives with the profile change in phase 1).
- Fix the dispatcher and interceptor as described above.
- Delete WeatherForecast from Identity once `POST /users/register` and the error middleware exist. Leave the other three APIs on a health endpoint until their phase.
- AppHost at `src/AppHost/Shenok.Back.AppHost`: Postgres database `identity`, Azurite (present, unused until phase 2), and the Identity project. Connection string flows from the AppHost.

## Phase 1 — Identity

**Status: Done**

Exit: username and email collisions return 409. An unverified account cannot obtain an access token that the Gateway will accept for scan. Refresh rotation revokes the presented token.

Domain, then persistence, then use cases, then HTTP.

- `PhoneNumber` normalizes an Iranian mobile to E.164 (`+989…`). `Email` stays optional. `PasswordHash` is optional and its `ToString` does not return the hash. `UserProfile` gains a unique `Username`. `Roles` is a set; a creator is also a listener. `GrantRole` is the only way to add one. `Register` requires at least one of email or phone. A phone-only account may omit a password.
- `OtpChallenge`: hashed code, purpose (`Register` or `Login`), expiry, attempt count, consumed flag. `User.Verify()` runs only after a match. `RefreshToken`: hashed token, user id, expiry, revoked, replaced-by. Rotation revokes the presented token inside the same transaction as the new hash.
- Use cases under `Auth/UseCases` and `Users/UseCases`: register, request OTP, confirm OTP, login, refresh, logout, get my profile, update profile, change password, get public profile by username. Register sends a phone OTP and/or an email OTP and leaves the user `Unverified`. Confirm marks the challenge consumed and the user `Verified`, then issues tokens. Password login requires `Verified`.
- Infrastructure: PBKDF2 password hasher, SHA-256 token hashing, short-lived JWT (`sub`, `username`, `roles`, `verified`), Kavenegar `ISmsSender`, `IEmailSender`. API keys from configuration only. Unique indexes on username, email, and phone.
- Domain tests: missing both identifiers, Iranian phone normalization, verify-once, duplicate verify, password optional for phone accounts, hash not leaked from `ToString`. One Postgres test: two registers with the same email, the second is a unique-constraint conflict mapped to 409.

## Phase 2 — Content and the waveform codec

Exit: a page cannot publish while any voice is `Pending` or `Failed`. A revoked mapping is rejected for playback. An issued playlist contains only signed segment URLs.

**Codec** (`src/Shared/Shenok.Back.WaveformCodec`), referenced by Content now and Recognition in phase 5. No EF, ASP.NET, or image IO. Following the 2026-12-03 review and confirmation that no cards have been distributed, new registrations use layout version 2: 24 bars, 8 heights, 3 bits each, 72 bits raw. A shortened RS(12,8) code over GF(64) stores a version nibble, a positive 40-bit `WaveformCode`, four reserved zero bits, and four six-bit parity symbols. Correct up to two corrupted six-bit symbols (including any two bars); reject invalid payloads and uncorrectable inputs. Tests cover independent golden vectors, round-trip, every single-bar substitution, representative two-symbol errors, and corruption outside the correction budget. Arbitrary changes beyond the budget can produce another valid codeword, so rejection of every possible damaged input is not promised. Preserve historical version-1 database rows, but do not issue new version-1 cards.

**Domain**

- `Page`: title, description, cover, `OwnerId`, ordered `VoiceId` list (the only episode order), `Draft | Published | Archived`. Subscriber count is not a field on the aggregate.
- `Voice`: `PageId`, title, `DurationSeconds`, `AudioAsset` (`SourceStorageKey`, content type, size, playlist key, segment prefix, `Pending | Ready | Failed`), status. Play count is not a field.
- `WaveformMapping`: its own aggregate. `WaveformCode`, `Page | Voice` target, layout version, `Active | Revoked`. Many active mappings per target.
- `PageCounter` and `VoiceCounter` rows are updated by the phase 6 ledger. The page and voice aggregates still have no increment methods.

**Behavior**

- Draft, update, publish, archive. Publish requires at least one voice and every voice `Ready`. Only the owner or an admin mutates. Archive hides the page from new scans and does not delete mappings’ history; revoke is a separate action.
- Upload stores the source in blob under a random key and creates the voice as `Pending`. A hosted packager runs FFmpeg, writes the playlist and segments, sets duration, then `Ready` or `Failed`.
- Reorder replaces the page’s voice-id list.
- Register assigns a unique `WaveformCode`, stores the mapping, and returns the bar layout from the codec. Revoke sets `Revoked`. The outbox row is written in the same transaction. `RabbitMqWaveformEventPublisher` publishes it when messaging is enabled.
- Playback issuance checks `Ready` and that the mapping is `Active` when the call is scan-driven. It does not check unlock. The playlist body is rewritten so every segment URL is a Gateway URL with an HMAC expiry. Blob containers stay private.

**Tests:** publish rejected for `Pending` and `Failed`; archive does not invent a second order; codec round-trip; one Postgres test for unique `WaveformCode` and ordered voice ids.

## Phase 3 — Engagement

Exit: the same `scanId` does not create a second unlock. Completion stays true. A smaller position does not rewind unless the report is an explicit seek.

- `UserPageRelationship` identity `(UserId, PageId)`. `UnlockedAt` is set once. Follow is independent (`IsFollowing`, `FollowedAt`).
- `ListeningRecord` identity `(UserId, VoiceId)`. `ReportProgress` ignores a backward position without the seek flag. `IsCompleted` never returns to false.
- `ScanReceipt` unique on client `scanId`. A repeat returns the stored result and does not unlock or follow again.
- `PlaySession` unique on `playSessionId`. The first accepted progress report sets `Counted`. Later ticks of that id only move position.
- Use cases: `RegisterScan` (returns `unlocked`, `isFollowing`, `promptFollow`, `resumePositionSeconds`), follow, unfollow, `ReportProgress`, `GetListeningState`, `CanPlay`. `promptFollow` is true when the user is not following. Scan does not follow and does not change the subscriber count.
- Port `IContentCounters` calls Content after follow, unfollow, and the first counted play. Production registers `HttpContentCounters`. `NoOpContentCounters` remains for a host that does not call Content. The Gateway never increments counters.
- Domain tests cover the four exit rules plus follow/unfollow independence. One Postgres test covers the `scanId` unique constraint.

## Phase 4 — Gateway

Exit: one authenticated scan returns voice, page, `resumePositionSeconds`, and `promptFollow`. A call with no token is 401. Repeating `scanId` does not change Engagement. An unverified token is rejected.

Projects only: `src/Gateway/Shenok.Back.Gateway.Api` and `Shenok.Back.Gateway.Application`. No domain project.

Public routes, JWT at the Gateway, caller taken from `sub`:

- Open: register, OTP request, OTP confirm, login.
- Authenticated: refresh, logout, profile, `POST /scans`, `GET /pages/{pageId}`, `POST` and `DELETE /pages/{pageId}/follow`, `POST /voices/{voiceId}/progress`, playlist and segment routes, and the creator routes (draft, upload, reorder, publish, archive, register waveform, revoke).

`ScanWaveformUseCase` is the saga in [scope.md](g:\Shenok\scope.md) Flow B:

1. Recognition decode. No match stops the saga. Nothing is unlocked.
2. Content loads the voice. A page target resolves to the first voice on that page.
3. Engagement `RegisterScan`.
4. Content issues the signed playlist only when the voice is `Ready`.
5. Gateway returns the merged scan document. `audioUrl` is the short-lived Gateway playlist URL.

`GET /pages/{pageId}` merges Content metadata and counters with Engagement listening state. The Gateway rejects the view when the caller is not the owner and the page is not unlocked. The voice list has no playback URLs.

Recognition is stubbed for this phase: the Gateway client calls Recognition, and a Development decoder accepts a fixture code so the saga can be exercised. Phase 5 replaces that decoder without changing the Gateway contract.

AppHost adds Content, Engagement, Recognition, and the Gateway. Content’s resource image includes FFmpeg.

## Phase 5 — Recognition bus

Exit: a rendered layout decodes to the same `WaveformCode`. An image that fails correction is no match. Register then revoke converges the index. Restarting the consumer does not insert a second row.

- Content writes `WaveformRegistered` and `WaveformRevoked` to the outbox in the same transaction as the mapping change. A hosted publisher sends to RabbitMQ and marks the row published.
- Recognition inbox stores the event id and ignores duplicates. The handler upserts or removes `WaveformIndexEntry` keyed by `WaveformCode`.
- `IWaveformDecoder` in Recognition Infrastructure uses MIT-licensed SkiaSharp to read PNG/JPEG pixels, finds the anchor, corrects perspective, measures 24 bar heights, quantizes them to 8 levels, and calls the shared codec. Image dimensions are checked before allocating pixels. Decorative audio behind the bars is ignored. The application layer sees a code or a failure, then a supported-layout index hit or a miss. There is no nearest-match result.
- AppHost adds RabbitMQ.
- Tests: draw a layout with SkiaSharp, decode it; exercise the documented correction budget and representative uncorrectable damage; publish both events through the outbox and assert one index row, then none; redeliver the same event id and assert the row count stays stable.

## Phase 6 — Counters

Exit: redelivery does not change `PlayCount` or `SubscriberCount` a second time. Unfollow cannot push the count below zero.

- Content internal commands: apply subscriber delta and play increment. Each statement is one conditional update guarded by a unique idempotency row (`userId+pageId` for follow, `playSessionId` for play) in the same transaction. The page and voice aggregates are not loaded to add 1.
- Engagement’s `IContentCounters` calls those endpoints after follow, unfollow, and the first accepted progress report. A failed call is retried with the same idempotency id.
- Postgres test: apply the same id twice, observe the count move once; unfollow at zero stays zero.

## Left until after this sequence

Do not build these while completing the six phases: `PageUnlocked` and `VoiceCompleted` consumers, `UserRegistered` notifications, recommendations, auto-follow (the scan response already has `promptFollow`; the switch stays off), Kubernetes, a service mesh, and a separate read-model database.

Published pages are on Home: `GET /pages` returns id, title, and cover, and the same route searches by title. A verified listener can open and play a published page without a prior scan. That play includes `notice` and `storePath` until `UnlockedAt` is set. `GET /store/products/{pageId}` returns the title and `available: false`. Library, favorites, user playlists, and downloads are separate from follow and from the signed HLS playlist. Flow B (scan) and Flow C (follow) stay as they are.

## Suggested public and internal contract

Gateway paths match the spec. Internal services mirror the use cases and are not published on the public port.

- Identity: `POST /register`, `POST /otp/request`, `POST /otp/confirm`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /users/me`, `PATCH /users/me`, `GET /users/{username}`.
- Content: page draft/update/publish/archive, voice upload and reorder, waveform register/revoke, `GET` page and voice, `POST /internal/playback`, `POST /internal/counters/subscribers`, `POST /internal/counters/plays`.
- Engagement: `POST /internal/scans`, follow and unfollow, `POST /internal/progress`, `POST /internal/listening-state`, `POST /internal/can-play`.
- Recognition: `POST /internal/decode` returning `{ waveformId, targetType, targetId }` or no match.

Scan response and page view stay exactly the JSON shapes in scope.md Flows B and E.
