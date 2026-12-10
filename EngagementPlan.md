# EngagementService — Implementation Plan

This plan implements **Phase 3 — Engagement** from [plan.md](plan.md), aligned with [scope.md](scope.md) §3.4, Flow B–F, and §6. The shape matches [ContentPlan.md](ContentPlan.md). The domain, application, infrastructure, API, and §9 AppHost slices are done. Production calls Content through `HttpContentCounters`. The Gateway is the public caller of this API.

**Phase 3 exit criteria:**

- The same `scanId` does not create a second unlock.
- `IsCompleted` stays true.
- A smaller position does not rewind playback unless the report is an explicit seek.

**Working assumptions locked here:**

- `AggregateRoot<TId>`, `DomainEvent`, and `DomainException` already live in `Shenok.Back.SharedKernel`. Engagement references that project. It does not declare a second aggregate base, and Engagement types do not move into the kernel.
- Cross-service ids (`UserId`, `PageId`, `VoiceId`, `WaveformId`) are local `Guid` records inside Engagement, the same idea as Content `OwnerId`. The Domain project does not reference Identity or Content.
- `IContentCounters` is called after a real follow, unfollow, or first counted play. Production registers `HttpContentCounters`, which posts to Content's counter routes. `NoOpContentCounters` remains for a host that does not call Content. Content's counter routes apply the ledger. This service does not add RabbitMQ or an outbox table.
- `Engagement:AutoFollowOnScan` defaults to false. `promptFollow` is `!isFollowing` at the moment the receipt is stored.

---

## Current state (baseline)

| Area | Status |
| :--- | :--- |
| `Shenok.Back.EngagementService.Domain` | Done. SharedKernel reference only. Four aggregates, five domain events, four repository interfaces, three domain exceptions. `ScanReceipt.BelongsTo` and `PlaySession.BelongsTo` are in place. |
| `Shenok.Back.EngagementService.Application` | Done. Six use cases, validators, `EngagementOptions`, `IUnitOfWork`, `IContentCounters`, and `EngagementLimits`. References Domain and `Shenok.Back.Application.Abstractions`. |
| `Shenok.Back.EngagementService.Infrastructure` | Done. References Application and Domain. EF Core 10 and Npgsql. Four repositories, `xmin` on the three mutable rows, unique-violation detach, in-process domain events, `HttpContentCounters`, and `Database:MigrateOnStartup`. `NoOpContentCounters` is not the production registration. Check constraints reject a negative playback position. No Akka package and no outbox table. |
| `Shenok.Back.EngagementService.Api` | Done. References Application, Infrastructure, and `Shenok.Back.Api.Shared`. The scaffold `WeatherForecast` types are deleted. Six internal routes. `EngagementHost` composes the process: API key gate, optional infrastructure, `/health` with no database, `/ready` with the database check, and `Database:MigrateOnStartup`. |
| Solution | [Shenok.Back.slnx](Shenok.Back/Shenok.Back.slnx) already lists the four Engagement projects. |
| Shared kernel | `AggregateRoot<TId>`, `IDomainEvent`, `DomainEvent` (`EventId`, `OccuredOn`), `RaiseDomainEvent`, `ClearDomainEvents`, `DomainException`. Use these. Do not copy them. |
| Content counters | `POST /internal/pages/{pageId}/subscribers` and `POST /internal/voices/{voiceId}/plays` apply one guarded update. `HttpContentCounters` calls them after the Engagement save. |
| Tests | Domain tests, `Shenok.Back.EngagementService.Application.Tests` (33 facts, in-memory, no Postgres), `Shenok.Back.EngagementService.Infrastructure.Tests` (23 facts, Postgres, last run green), and `Shenok.Back.EngagementService.Api.Tests` (42 facts, in-memory HTTP host, no Postgres, last run green). Content API tests were re-run after the shared problem-details change and stayed green (39 facts). |

**Akka stays out of this service.** Content uses Akka.Streams for one local FFmpeg packaging graph, because that work is long-running and has no in-memory entity state. Engagement writes are short HTTP requests. An entity actor (`GenericChildPerEntityParent` or cluster sharding) serializes writers only inside one process. A second API instance would still race, and this product does not add a cluster, routers, or distributed pub/sub for MVP. Expected failures (empty client id, negative position) are domain exceptions, which map to HTTP 400. They are not supervision restarts. The single writer is Postgres:

- primary key `(user_id, page_id)` on the relationship
- primary key `(user_id, voice_id)` on the listening record
- primary key `scan_id`
- primary key `play_session_id`
- `xmin` concurrency token on the three rows that update after insert (relationship, listening record, play session)

A duplicate `scanId` insert is reloaded. Return that snapshot only when `ScanReceipt.BelongsTo(caller)` is true. A false result is an expected mismatch: the use case throws `ConflictException` (HTTP 409) and does not copy the other user's snapshot into the response. The same rule applies to `PlaySession.BelongsTo` before `AcceptFirstReport`. Neither mismatch is a domain exception, and neither is a supervision restart. Counters stay the synchronous `IContentCounters` port. `EventStream` and `DistributedPubSub` are the wrong bus: waveform traffic is already the Content outbox, and follow/play counts are phase 6 commands.

```mermaid
flowchart TD
  registerScan[RegisterScan]
  receipt[ScanReceipt]
  relationship[UserPageRelationship]
  listening[ListeningRecord]
  progress[ReportProgress]
  session[PlaySession]
  counters[IContentCounters_noop]
  registerScan --> receipt
  registerScan --> relationship
  registerScan --> listening
  progress --> listening
  progress --> session
  session -->|"first accepted report"| counters
  relationship -->|"follow or unfollow"| counters
```

---

## 1. Foundation — projects and shared dependencies

Mirror Content's layering ([scope.md](scope.md) §6). The four service projects already exist.

- [x] **1.1** Add `ProjectReference` from `Shenok.Back.EngagementService.Domain` → `Shenok.Back.SharedKernel`. Domain references nothing else. No EF Core, no ASP.NET, no Akka package.
- [x] **1.2** Application references Domain and `Shenok.Back.Application.Abstractions` (`IUseCase<,>`, `NotFoundException`, `ConflictException`, `ForbiddenException`).
- [x] **1.2b** Infrastructure references Application and Domain.
- [x] **1.2c** Api references Application, Infrastructure, and `Shenok.Back.Api.Shared`.
- [x] **1.3** Leave the four projects in `Shenok.Back.slnx`. Add the test project from §1.6 to the solution when it is created.
- [x] **1.4** Delete Domain `Class1.cs` when the first aggregate file exists.
- [x] **1.4b** Delete Application `Class1.cs` when §5 adds the first use case. Delete the scaffold folders that do not match §5 (`GetFollowStatus`, `GetListeningStateForPage`, `GetListeningStateForVoice`, `GetPageUnlockState`, `RecordPlaybackProgress`, `RegisterScanAndUnlock`, `UnFollowPage`).
- [x] **1.4c** Infrastructure `Class1.cs` is gone. The DbContext replaced it.
- [x] **1.4d** Api WeatherForecast types are gone. The host is the real internal API. The template `Controllers/WeatherForecastController.cs` and `WeatherForecast.cs` were still compiled after this item was first checked. Both files are deleted, so `GET /WeatherForecast` is not a route. The surface test rejects any type whose name contains `WeatherForecast` and requires `[InternalService]` on every controller.
- [x] **1.5** Domain folders (Identity-shaped). `ListeningRecords` and `UserPageRelationships` already exist. Add the two missing aggregate folders:

```text
Shenok.Back.EngagementService.Domain/
├── Aggregates/
│   ├── UserPageRelationships/
│   ├── ListeningRecords/
│   ├── ScanReceipts/
│   └── PlaySessions/
├── Repositories/
├── DomainEvents/
└── Exceptions/
```

There is no `Services/` folder in this phase. Counter calls are an application port, not a domain service. Engagement does not own `SubscriberCount` or `PlayCount`.

- [x] **1.6** Add `tests/Engagement/Shenok.Back.EngagementService.Domain.Tests` (xUnit, `net10.0`, Domain only, no database) and include it in the solution.

**Shared projects used by Engagement (by layer):**

| Shared project | Used where | Purpose |
| :--- | :--- | :--- |
| `Shenok.Back.SharedKernel` | Domain | `AggregateRoot<TId>`, `IDomainEvent`, `DomainEvent`, `RaiseDomainEvent`, `DomainException` |
| `Shenok.Back.Application.Abstractions` | Application | `IUseCase<,>`, `IUseCase<>`, `NotFoundException`, `ConflictException`, `ForbiddenException`, `UnauthorizedException`, `UnavailableException` |
| `Shenok.Back.Api.Shared` | Api | `AddShenokApi` / `UseShenokApi`: correlation id, `ApiProblems`, validation filter, internal API key, `X-User-Id`. `/health` and `/ready` are exempt from the key. |

`Shenok.Back.WaveformCodec` is not a reference. Engagement never decodes a waveform.

---

## 2. Domain — strongly typed ids and small types

All four aggregates inherit `AggregateRoot<TId>`. State changes go through methods. No public setters for invariants. Follow the Content `PageId` shape: private constructor, `From`, `ToString`, and a private parameterless constructor so EF can materialize the record.

Timestamps use `DateTime.UtcNow` inside the aggregate method that changes state, the same way `Page.CreateDraft` does.

### 2.1 Identifiers

- [x] `UserId` — wraps `Guid`. `From` rejects `Guid.Empty` with `ArgumentException`, matching Content `PageId`. This is an Engagement type. It is not Identity's `UserId` class.
- [x] `PageId` — same `Guid` rule. Not Content's `PageId`.
- [x] `VoiceId`
- [x] `WaveformId`
- [x] `UserPageRelationshipId` — record of `(UserId UserId, PageId PageId)`. This is the aggregate id. Equality is the pair.
- [x] `ListeningRecordId` — record of `(UserId UserId, VoiceId VoiceId)`.
- [x] `ScanId` — client string. Trim. Length 1–64 after trim. Empty, whitespace, or longer throws `InvalidScanIdException`. The server does not generate this id.
- [x] `PlaySessionId` — same string rule. Throws `InvalidPlaySessionIdException`.

`New()` exists only for the `Guid` ids, for tests that need a fresh id. `ScanId` and `PlaySessionId` have `From(string)` only.

`From(Guid.Empty)` stays `ArgumentException`. Do not introduce an Engagement-only domain exception for it. §5 validators reject an empty Guid before `From`. `ExceptionHandlingMiddleware` maps `ArgumentException` to HTTP 500, and the response detail is the fixed text `Server error`. The exception message stays in the log.

`ScanId` and `PlaySessionId` stay "trim, then length 1–64". No extra character allowlist until the client contract defines the token alphabet.

### 2.2 Value object

- [x] `PlaybackPosition` — `int` seconds, `>= 0`. `From(int)` throws `NegativePlaybackPositionException` when the value is negative. No upper bound: Engagement does not know the voice duration.

### 2.3 Domain exceptions

One file, `Exceptions/EngagementExceptions.cs`, each type a `sealed class` deriving from `DomainException` (same file style as Content `ContentExceptions.cs`).

- [x] `InvalidScanIdException`
- [x] `InvalidPlaySessionIdException`
- [x] `NegativePlaybackPositionException`

Idempotent unlock, a second follow, a second unfollow, and an ignored seek do not throw.

---

## 3. Domain — aggregate roots and behavior

### 3.1 Aggregate: `UserPageRelationship` (`AggregateRoot<UserPageRelationshipId>`)

**State:** `UserId`, `PageId`, `IsFollowing`, `FollowedAt` (nullable), `UnlockedAt` (nullable).

**Not on this aggregate:** subscriber count. Follow and unlock are independent.

- [x] **Factory** `Start(UserId userId, PageId pageId)` → both flags clear, both timestamps null, no domain event. `Id` is `new UserPageRelationshipId(userId, pageId)`.
- [x] **`Unlock()`** → `bool`. When `UnlockedAt` is already set, return `false` and leave the timestamp. Otherwise set `UnlockedAt` to `DateTime.UtcNow`, raise `PageUnlockedDomainEvent` once, return `true`.
- [x] **`Follow()`** → `bool`. When `IsFollowing` is already true, return `false`. Otherwise set `IsFollowing`, set `FollowedAt` to `DateTime.UtcNow`, raise `PageFollowedDomainEvent`, return `true`. Does not read or write `UnlockedAt`.
- [x] **`Unfollow()`** → `bool`. When `IsFollowing` is already false, return `false`. Otherwise clear `IsFollowing`, set `FollowedAt` to null, raise `PageUnfollowedDomainEvent`, return `true`. Does not clear `UnlockedAt`.

A missing pair is not a method on this type. The use case decides whether to call `Start` (§5).

### 3.2 Aggregate: `ListeningRecord` (`AggregateRoot<ListeningRecordId>`)

**State:** `UserId`, `VoiceId`, `PlaybackPosition Position`, `IsCompleted`, `LastPlayedAt` (nullable).

- [x] **Factory** `Start(UserId userId, VoiceId voiceId)` → position `0`, `IsCompleted` false, `LastPlayedAt` null, no domain event. Scan does not call this factory. The first **accepted** progress report does.
- [x] **`ReportProgress(PlaybackPosition position, bool completed, bool isSeek)`** → `ProgressReport` (`Accepted`, `NewlyCompleted`).

Rules inside that method:

- A position smaller than the current one is left unchanged when `isSeek` is false.
- When `isSeek` is true, the stored position becomes the reported position, including a smaller one.
- `completed: true` sets `IsCompleted`. A later `completed: false` leaves it true. The false-to-true transition raises `VoiceCompletedDomainEvent` once (`NewlyCompleted` is true only on that transition).
- A backward report with `isSeek` false still applies `completed: true`. Position stays where it was, and the report is accepted because completion changed.
- `LastPlayedAt` moves to `DateTime.UtcNow` only when the report is accepted.
- A report that changes neither position nor completion returns `Accepted: false` and does not move `LastPlayedAt`.

`ProgressReport` is a readonly record in the ListeningRecords folder. It is not an aggregate.

### 3.3 Aggregate: `ScanReceipt` (`AggregateRoot<ScanId>`)

**State:** `ScanId` (the `Id`), `UserId`, `WaveformId`, `VoiceId`, `PageId`, `CreatedAt`, plus the frozen response `Unlocked`, `IsFollowing`, `PromptFollow`, `ResumePositionSeconds`.

The spec's field list is the identity of the scan. The four response fields are stored as well, because a later follow or seek must not change what a retried `scanId` returns.

- [x] **Factory** `Record(ScanId scanId, UserId userId, WaveformId waveformId, VoiceId voiceId, PageId pageId, bool unlocked, bool isFollowing, bool promptFollow, PlaybackPosition resumePosition)` → sets `CreatedAt` to `DateTime.UtcNow`. No domain event. No mutator methods. A second call with the same id is refused by the database, not by a method on this type.
- [x] **`BelongsTo(UserId userId)`** → `bool`. True only when the stored user is `userId`. Returns `false` for a different user. Does not throw for that mismatch, does not raise an event, and does not change the snapshot. `null` is `ArgumentNullException`.

### 3.4 Aggregate: `PlaySession` (`AggregateRoot<PlaySessionId>`)

**State:** `PlaySessionId` (the `Id`), `UserId`, `VoiceId`, `Counted`.

- [x] **Factory** `Open(PlaySessionId id, UserId userId, VoiceId voiceId)` → `Counted` false. No domain event.
- [x] **`AcceptFirstReport()`** → `bool`. When `Counted` is already true, return `false`. Otherwise set `Counted`, raise `VoicePlayedDomainEvent`, return `true`.
- [x] **`BelongsTo(UserId userId, VoiceId voiceId)`** → `bool`. True only when both the stored user and the stored voice match. A different user or a different voice returns `false` and leaves `Counted` false. Does not throw for that mismatch. `null` is `ArgumentNullException`.

The use case calls `AcceptFirstReport` only after `ReportProgress` returned `Accepted: true` and `BelongsTo(userId, voiceId)` returned true. An ignored tick does not open a session and does not count a play. Later accepted ticks of the same id update the listening record only. A session that fails `BelongsTo` is not counted.

### 3.5 Domain events (in-process)

Each event is a `sealed class` deriving from `DomainEvent` in `DomainEvents/`. No handlers in this phase. An empty handler list is a no-op. These are not outbox rows.

- [x] `PageUnlockedDomainEvent` — `UserId`, `PageId`. Raised only on the null-to-set transition. Post-MVP analytics. Raised so the fact exists; nothing consumes it.
- [x] `PageFollowedDomainEvent` — `UserId`, `PageId`. The pair is the phase 6 idempotency key.
- [x] `PageUnfollowedDomainEvent` — `UserId`, `PageId`.
- [x] `VoicePlayedDomainEvent` — `PlaySessionId`, `UserId`, `VoiceId`. `PlaySessionId` is the phase 6 idempotency key.
- [x] `VoiceCompletedDomainEvent` — `UserId`, `VoiceId`. Post-MVP. Raised once; nothing consumes it.

`PageFollowed` / `VoicePlayed` integration with Content is the `IContentCounters` call in §5, not a handler that reflects over these events inside `SaveChanges`.

### 3.6 Repository interfaces (domain)

- [x] `IUserPageRelationshipRepository` — `GetAsync(UserId, PageId)`, `AddAsync`, `UpdateAsync`.
- [x] `IListeningRecordRepository` — `GetAsync(UserId, VoiceId)`, `ListAsync(UserId, IReadOnlyCollection<VoiceId>)`, `AddAsync`, `UpdateAsync`.
- [x] `IScanReceiptRepository` — `GetAsync(ScanId)`, `AddAsync`. No update method.
- [x] `IPlaySessionRepository` — `GetAsync(PlaySessionId)`, `AddAsync`, `UpdateAsync`.

All methods take `CancellationToken`.

---

## 4. Domain tests (no database)

Project from §1.6. One test class per aggregate. No EF package, no WebApplicationFactory.

`UserPageRelationship`:

- [x] `Unlock` twice keeps the original `UnlockedAt` and raises `PageUnlockedDomainEvent` once.
- [x] `Follow` then `Unfollow` leaves `UnlockedAt` set.
- [x] `Follow` on a relationship that was only unlocked sets `IsFollowing` and keeps `UnlockedAt`.
- [x] `Unlock` on a relationship that was only followed sets `UnlockedAt` and keeps `IsFollowing`.
- [x] `Follow` twice raises `PageFollowedDomainEvent` once.
- [x] `Unfollow` when not following returns false and adds no event.
- [x] `Unfollow` clears `IsFollowing` and `FollowedAt`.

`ListeningRecord`:

- [x] A greater position updates `Position` and `LastPlayedAt`, and the result is accepted.
- [x] A smaller position with `isSeek` false leaves `Position` and `LastPlayedAt` unchanged, and the result is not accepted.
- [x] A smaller position with `isSeek` true stores the smaller position and is accepted.
- [x] `completed: true` then a later report with `completed: false` stays completed, and `VoiceCompletedDomainEvent` is raised once.
- [x] A backward non-seek report with `completed: true` sets completion, does not rewind, and is accepted.
- [x] A first report at position `0` with `completed: true` is accepted, does not move the position, and raises `VoiceCompletedDomainEvent` once.
- [x] A later `completed: true` on an already completed record does not raise a second event.
- [x] A seek with `completed: false` stores the new position and leaves `IsCompleted` true.

`PlaySession`:

- [x] `AcceptFirstReport` returns true once, raises `VoicePlayedDomainEvent` once, then returns false.
- [x] `BelongsTo` is true only for the same user and voice. A mismatch leaves `Counted` false and raises no event.

`ScanReceipt` and ids:

- [x] `Record` keeps the snapshot values it was given. The only declared public instance method is `BelongsTo`. Every public property, including inherited `Id`, has a non-public setter.
- [x] `BelongsTo` is true only for the user stored on the receipt.
- [x] `ScanId.From` and `PlaySessionId.From` reject empty, whitespace, and a 65-character string.
- [x] `PlaybackPosition.From(-1)` throws `NegativePlaybackPositionException`.

The "ignored report does not count a play" rule is asserted by the play-session tests plus the listening-record "not accepted" test. The use case that refuses to call `AcceptFirstReport` when `Accepted` is false is an application test in §8, because that decision sits across two aggregates.

---

## 5. Application layer (done)

Use cases under `{Feature}/UseCases/{Name}/`, implementing `IUseCase<TRequest, TResult>` from `Shenok.Back.Application.Abstractions`. Requests use `Guid` and `string`. The use case maps them with `From`. A missing row on a read is a result object, not `ArgumentNullException` and not `NotFoundException`.

Replace the scaffold folders with:

```text
Scans/UseCases/RegisterScan/
Follows/UseCases/FollowPage/
Follows/UseCases/UnfollowPage/
Listening/UseCases/ReportProgress/
Listening/UseCases/GetListeningState/
Playback/UseCases/CanPlay/
Common/Interfaces/
```

Do not add `GetFollowStatus` or `GetPageUnlockState`. `GetListeningState` returns following and unlocked. `CanPlay` answers unlock only.

FluentValidation validators sit beside each request. Field errors come from `ValidationFilter`. Use cases do not run a second validation pass. The typed-id constructors still protect the domain when a test calls `From` directly.

Each request validator rejects `Guid.Empty` on `userId`, `pageId`, `voiceId`, and `waveformId`. That check is what returns HTTP 400. `UserId.From` and the other Guid `From` methods still throw `ArgumentException`. The middleware maps that to HTTP 500 with detail `Server error` when a validator is missing.

The controller fills `userId` from `X-User-Id`. Request bodies do not contain `userId`.

### 5.1 `RegisterScan`

Request: `scanId`, `userId`, `waveformId`, `voiceId`, `pageId`.

Result: `unlocked`, `isFollowing`, `promptFollow`, `resumePositionSeconds`.

- [x] Load the receipt by `ScanId`. When it exists and `BelongsTo(userId)` is true, return the stored snapshot. Do not call `Unlock`, `Follow`, or the counter port.
- [x] When it exists and `BelongsTo(userId)` is false, throw `ConflictException`. Do not return `unlocked`, `isFollowing`, `promptFollow`, `resumePositionSeconds`, or any other field from that row. Do not call `Unlock`, `Follow`, or the counter port.
- [x] Otherwise load the relationship. When it is missing, `Start` one.
- [x] Call `Unlock`.
- [x] When `Engagement:AutoFollowOnScan` is true, call `Follow`. The default is false, so the default path does not follow and does not call the subscriber port.
- [x] Load the listening record for `(userId, voiceId)`. Resume position is that record's position, or `0` when there is no row. Do not insert a listening record here.
- [x] `promptFollow` is `!isFollowing` after the optional follow. `unlocked` is `UnlockedAt.HasValue` (true after this path).
- [x] `ScanReceipt.Record(...)` with that snapshot, then `SaveChangesAsync` once.
- [x] When the `scan_id` insert loses a race, reload the winning receipt, including on the last attempt. When `BelongsTo(userId)` is true, return its snapshot. When it is false, throw `ConflictException` and do not return that snapshot.
- [x] When the relationship insert loses a race, reload the row and call `Unlock` again (a no-op when the winner already unlocked). Apply `Follow` only when the option is on and `Follow()` still returns true.
- [x] A second retryable failure (relationship insert or `xmin`) throws `UnavailableException` ("The scan could not be stored."). It does not leave a receipt or a relationship row. The HTTP status is 503. The detail is that sentence.

### 5.2 `FollowPage` and `UnfollowPage`

- [x] `FollowPage` — load or `Start` the relationship. When `Follow()` returns true, save, then `IContentCounters.ApplySubscriberDeltaAsync(userId, pageId, +1)`. When it returns false, do not call the port.
- [x] `UnfollowPage` — when the relationship is missing, return success and do not insert a row and do not call the port. When `Unfollow()` returns false, do not call the port. When it returns true, save, then `ApplySubscriberDeltaAsync(..., -1)`.
- [x] A second retryable failure throws `UnavailableException` and does not call the port.

The port runs after a successful save. A later retry of the same follow sees `Follow()` return false and does not call the port again. This phase's port cannot fail. Phase 6 must write the counter command in the same transaction as that save before the port can fail. §6 does not add an outbox table.

### 5.3 `ReportProgress`

Request: `userId`, `voiceId`, `playSessionId`, `positionSeconds`, `completed`, `isSeek`.

- [x] Map `positionSeconds` through `PlaybackPosition.From`.
- [x] Load or `Start` the listening record. Call `ReportProgress`.
- [x] When the result is not accepted: do not insert a new listening row, do not open a play session, do not call the play port. An existing row is left as it was.
- [x] When the loaded session already fails `BelongsTo(userId, voiceId)`: throw `ConflictException` before any save. Do not call `AcceptFirstReport`, do not call the play port, and do not commit the listening-record change.
- [x] When the report is accepted and the session is missing or belongs to this user and voice: stage the listening change and the play-session insert or update together, then `SaveChangesAsync` once. `AcceptFirstReport` runs on the session included in that save. The port runs only when that call returned true and the save committed.
- [x] A `play_session_id` insert race rolls the listening change back with the session insert, then reloads the winner, including on the last attempt. When the winner fails `BelongsTo`, save the listening row alone and then throw `ConflictException`. Do not call the port. When the winner belongs to this user and voice, retry against that row. `AcceptFirstReport` on an already counted session returns false, so the port runs once.
- [x] A failed combined save leaves nothing committed, so the same position is still accepted on the retry and the play can be counted. A second retryable `xmin` or listening-insert failure throws `UnavailableException` ("Listening progress could not be saved.").

`ReportProgress` does not check unlock. The Gateway calls `CanPlay`, or already knows the caller is the owner, before it asks for progress to be stored. The listening record has no `PageId`.

### 5.4 `GetListeningState`

Request: `userId`, `pageId`, `voiceIds`.

Result: `isFollowing`, `unlocked`, and one entry per requested voice id (`voiceId`, `isCompleted`, `positionSeconds`).

- [x] Missing relationship → `isFollowing` false, `unlocked` false.
- [x] A voice id with no listening record → position `0`, `isCompleted` false.
- [x] An empty voice-id list is valid and returns the two flags only.
- [x] Duplicate voice ids stay in the response in request order. `ListAsync` receives each id once.
- [x] The list is capped at `EngagementLimits.MaxVoicesPerRequest` (500, the same number as Content `AudioLimits.MaxVoicesPerPage`). Engagement does not reference Content. The validator rejects a longer list. A direct call throws `ArgumentOutOfRangeException`.

### 5.5 `CanPlay`

Request: `userId`, `pageId`. Result: `bool`.

- [x] True only when the relationship exists and `UnlockedAt` has a value. Engagement does not read roles. Owner playback is the Gateway's decision.

### 5.6 Ports and options

- [x] `IUnitOfWork` — `SaveChangesAsync` only, same as Content. The synchronous `DbContext.SaveChanges` throws.
- [x] `IContentCounters` in `Common/Interfaces`:
  - `ApplySubscriberDeltaAsync(Guid userId, Guid pageId, int delta, CancellationToken ct)` — `delta` is `+1` or `-1`. Idempotency key is the user and page pair. The use case does not send the same delta twice.
  - `ApplyPlayAsync(string playSessionId, Guid voiceId, CancellationToken ct)` — idempotency key is `playSessionId`. The use case does not send the same play twice.
- [x] `EngagementOptions` section `Engagement`, property `AutoFollowOnScan`, default `false`.
- [x] `DependencyInjection.cs` — `AddEngagementApplication` scans this assembly for `IUseCase` implementations. `AddShenokApi` scans validators. A second scan must not register the same use case twice (`AddUseCasesFrom` already ignores a duplicate).

A retryable failure is attempted twice (`EngagementPersistence.MaxAttempts`). The second failure throws `UnavailableException`, which the shared middleware maps to HTTP 503. The detail is the stable sentence from the use case. A lost `scan_id` or `play_session_id` insert is not that failure: the use case reloads the winner even on the last attempt. A winner that cannot be reloaded throws `InvalidOperationException`, which becomes HTTP 500 with detail `Server error`. `EngagementInsertConflictException` and `EngagementConcurrencyException` stay application exceptions. Infrastructure throws them after it detaches every `Added` entry and drops the instance this attempt mutated. The next get returns the committed winner. Do not translate either exception into `ConflictException`. Ownership is decided only by `BelongsTo`.

---

## 6. Infrastructure layer

Postgres database `engagement` (one database on the shared server). No blob storage, no FFmpeg, no Akka, no outbox table.

- [x] `EngagementDbContext` implements `IUnitOfWork`. `SaveChangesAsync` is the only save path.
- [x] EF configurations. Composite primary keys are the two scalar columns, not a serialized string:
  - relationship: key `(UserId, PageId)`. `Id` is ignored by EF and rebuilt from those columns. Columns `is_following`, `followed_at`, `unlocked_at`.
  - listening record: key `(UserId, VoiceId)`. `Position` stored as `int`. `is_completed`, `last_played_at`.
  - scan receipt: key `ScanId` (`varchar(64)`). Snapshot columns included.
  - play session: key `PlaySessionId` (`varchar(64)`). `counted`.
- [x] `xmin` concurrency token on relationship, listening record, and play session. Npgsql maps the PostgreSQL system column, so the migration does not create a user column named `xmin`. On a concurrency conflict the use case reloads and reapplies the method. `Unlock`, `Follow`, `Unfollow`, and `AcceptFirstReport` are safe to call again.
- [x] Check constraints `ck_listening_records_position_non_negative` (`position >= 0`) and `ck_scan_receipts_resume_position_non_negative` (`resume_position >= 0`), migration `PlaybackPositionNonNegative`. A direct insert of `-1` is SQLSTATE `23514`. The domain still rejects a negative `PlaybackPosition` before a normal save.
- [x] Unique-violation handling for inserts, matching Content's "detach every `Added` entry so the same context can save the next row". A `scan_id` or `play_session_id` violation reloads the winner (§5.1, §5.3). The owner's retry is HTTP 200. A winner that fails `BelongsTo` is HTTP 409. The unique violation itself is not the HTTP status. `ReportProgress` puts the listening change and the play session in one `SaveChangesAsync`, so a `play_session_id` violation aborts both. The use case then saves the listening row alone when the winner fails `BelongsTo`.
- [x] After a forced unique violation or `xmin` conflict, the next repository get returns the committed row, not the instance the failed attempt mutated. No `Added` entry from the failed transaction remains. The application fakes already do this. EF does it too, for all four primary keys and for `xmin` on the relationship, the listening record, and the play session.
- [x] Repositories implementing the four domain interfaces. Reads that must not be saved stay `AsNoTracking`. Writes opt in with `AsTracking` because the context defaults to no tracking.
- [x] `HttpContentCounters` is registered as `IContentCounters`. It posts the subscriber delta or the play increment after the save, with the same idempotency key. `NoOpContentCounters` stays in the tree for a host that does not call Content. It is not the production registration.
- [x] Domain-event interceptor, same timing as [DomainEventDispatcherInterceptor.cs](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Infrastructure/Persistence/Interceptors/DomainEventDispatcherInterceptor.cs): snapshot events in `SavingChangesAsync`, dispatch after a successful commit from a scope, `GetServices` for every `IDomainEventHandler<T>`. No handlers are registered in production, so dispatch is a no-op. Do not copy Content's `StageOutbox`. Engagement does not write `outbox_messages` in this phase.
- [x] A handler exception is logged with the handler type and `EventId` and does not fail the already-committed save. `OperationCanceledException` still propagates when the caller cancelled. Events are cleared after that attempt, because this phase has no outbox to retry them. A failed save does not dispatch.
- [x] Initial migration `InitialEngagement`, plus `PlaybackPositionNonNegative`.
- [x] `Database:MigrateOnStartup` defaults to true, with `false` skipping `MigrateAsync`, same as Content. `appsettings.json` sets it to true and keeps `Password=postgres` for the local database. A second replica sets the flag to false so only one process migrates.

---

## 7. API layer

Internal service. The Gateway is the only public ingress. The scaffold `WeatherForecastController` and `WeatherForecast` are deleted.

- [x] `Program.cs` calls `EngagementHost.AddServices` (application, infrastructure, `AddShenokApi`) and `EngagementHost.Map`, then `EngagementDatabase.MigrateAsync`. The route tests call the same methods with `includeInfrastructure: false` and the in-memory stores.
- [x] `EngagementHost` rejects a blank `InternalAuth:ApiKey` before any service is registered and before the process listens. Comparison stays the shared SHA-256 fixed-time check.
- [x] `/health` is a process check and stays exempt from the API key. `/ready` runs only the `EngagementDbContext` health check, tagged `ready`, and is also exempt so a probe can call it. The route-test host has no database check, so both paths are Healthy there. The production registration test asserts the ready check exists and that no actor system is registered.
- [x] Controllers depend on use cases, never repositories.
- [x] Caller id comes from `X-User-Id` through the shared caller accessor. A missing, empty, or non-GUID user id on these routes is 401. The body cannot supply a different user. Scans and progress both assert that.
- [x] `scanId` and `playSessionId` stay client-supplied primary keys. The Gateway mints unguessable values. A caller who stores an id first forces the other caller into 409. The application layer does not generate these ids. A token longer than 64 characters is validation 400, not a domain 400 and not a 500.
- [x] `[InternalService]` on every engagement endpoint. `InternalServiceScopeFilter` is what sets the internal flag. A path prefix is not authority. `/swagger` is not mounted. A request without the key gets 404, not an anonymous document.
- [x] Routes:
  - `POST /internal/scans`
  - `POST /internal/pages/{pageId:guid}/follow`
  - `DELETE /internal/pages/{pageId:guid}/follow`
  - `POST /internal/progress`
  - `POST /internal/listening-state`
  - `POST /internal/can-play`
- [x] `UseCaseHttp` composes the route id and the header user id into the use-case request and validates that composed request through `ApiProblems`. `ValidationFilter` validates an action argument that is itself a request, and it rejects invalid model state (malformed JSON) as the same validation problem before the action runs. An omitted scan body is an empty request and fails field validation.
- [x] `X-Correlation-Id` is copied onto `HttpContext.TraceIdentifier`, so the problem `traceId` and the response header are the same value.
- [x] `DomainException` (invalid scan id, negative position) is HTTP 400 through `ExceptionHandlingMiddleware`. A repeated `scanId` that `BelongsTo` the caller is HTTP 200 with the stored snapshot. A `scanId` or `playSessionId` that belongs to another user is HTTP 409 via `ConflictException`, with none of the stored snapshot in the body. `UnavailableException` is HTTP 503 with its stable detail. Any other exception is HTTP 500 with detail `Server error`. An empty Guid that reached `From` is that 500. The request validator must reject it first. 401, 400, and 409 responses use `application/problem+json`.

---

## 8. Tests beyond the domain

Add these when the matching layer exists.

- [x] `tests/Engagement/Shenok.Back.EngagementService.Application.Tests` — xUnit, in-memory fakes, no Postgres. 33 facts.
  - Second `RegisterScan` with the same `scanId` and the same user returns the first snapshot and does not call `Unlock` again.
  - `RegisterScan` with a `scanId` already stored for another user throws `ConflictException` and does not return that snapshot.
  - With `AutoFollowOnScan` false, a scan of a new pair unlocks, leaves `isFollowing` false, sets `promptFollow` true, and does not call `ApplySubscriberDeltaAsync`.
  - `FollowPage` calls the subscriber port once. A second follow does not. A lost `xmin` update reloads and still applies `+1` once.
  - `UnfollowPage` of a missing relationship does not call the port. A lost `xmin` update reloads and applies `-1` once.
  - A second retryable failure on scan, follow, unfollow, or progress throws `UnavailableException` and does not call a counter port.
  - A backward non-seek `ReportProgress` does not call `ApplyPlayAsync`.
  - The first accepted progress report calls `ApplyPlayAsync` once. A later tick of the same `playSessionId` does not. The listening row and the play session commit in one save.
  - A failed combined save leaves the listening row uncommitted, so the retry of the same position still counts the play.
  - `ReportProgress` whose `playSessionId` belongs to another user, or to another voice, throws `ConflictException`, does not call `ApplyPlayAsync`, and does not leave a new listening row committed.
  - A lost `play_session_id` insert whose winner is another user saves the listening row, throws `ConflictException`, and does not count the play. A winner for the same user and voice does not count a second play.
  - A lost listening-record `xmin` update reloads and stores the new position.
  - `CanPlay` is false when the page was never unlocked, and true after `Unlock`.
  - `GetListeningState` fills missing voices with position `0` and `isCompleted` false, keeps duplicate ids in the response, and queries each id once. More than 500 voice ids is rejected.
- [x] `tests/Engagement/Shenok.Back.EngagementService.Infrastructure.Tests` — 23 facts. Testcontainers when Docker is running, otherwise the local Postgres fallback Content uses. Last run green.
  - Two `RegisterScan` calls with the same `scanId` leave one receipt row and one relationship row, and `UnlockedAt` is set once. `PageUnlockedDomainEvent` is dispatched once.
  - A lost insert on each primary key detaches the failed attempt and reloads the winner. The same context can then save a different row.
  - A lost `xmin` update on the relationship, the listening record, and the play session reloads the committed row. The next get is not the instance the failed attempt mutated.
  - Each of the five domain events is dispatched once after commit and then cleared. The handler sees the follow only after another connection can read it. A throwing handler leaves the unlock committed. A failed save does not dispatch.
  - Migration creates the four tables and the four primary keys, does not create `outbox_messages` or a user column named `xmin`, and is idempotent. `xmin` stays a system column (`attnum < 0`). A negative `position` or `resume_position` is rejected.
  - `Database:MigrateOnStartup` defaults to true. `false` does not create `scan_receipts`. Synchronous `SaveChanges` throws.
  - `IContentCounters` resolves to `HttpContentCounters` when `ContentCounters:BaseUrl` is set. A missing `ConnectionStrings:engagement` throws. The infrastructure assembly does not reference the API project.
- [x] `tests/Engagement/Shenok.Back.EngagementService.Api.Tests` — 42 facts. In-memory stores behind `EngagementHost.Map`. No Postgres and no actor system. Last run green.
  - A blank `InternalAuth:ApiKey` is rejected before listen and before infrastructure registration. `Database:MigrateOnStartup` defaults to true and is false when set false. The production service list contains the ready `EngagementDbContext` check and no actor system. The route host registers neither Postgres nor Akka.
  - `/health` and `/ready` are open without the key. A missing or wrong `X-Internal-Key` on `/internal/scans` is 401 `application/problem+json`. A missing, empty, or non-GUID `X-User-Id` is 401. The supplied correlation id is the problem `traceId`. `/` is not a public entry. `/swagger` is 404.
  - Malformed JSON is validation 400. An omitted scan body is validation 400 for `ScanId` and `PageId`. A 65-character scan id is validation 400, not a domain problem and not a 500.
  - `POST /internal/scans` returns `unlocked`, `isFollowing` false, `promptFollow` true, and `resumePositionSeconds` 0. A repeated `scanId` for the same user returns that stored snapshot after a later follow and progress report. Another user's `scanId` is 409 and the body has none of the snapshot. A `userId` field in the scan JSON or the progress JSON does not replace the header.
  - An empty page id and a blank scan id are validation 400, not 500. A blank scan does not unlock the page.
  - Follow then a second follow is 200 and listening state is following. Unfollow clears following and keeps the unlock. Unfollow of a missing relationship is 200 and `canPlay` stays false.
  - A negative position is validation 400. A smaller position does not rewind unless `isSeek` is true. `completed: true` then `completed: false` stays completed. A `playSessionId` owned by another user is 409, does not store the new listening row, and leaves the owner's position.
  - `canPlay` is false before a scan and true after. Listening state fills missing voices with position 0, keeps duplicate ids in order, and an empty voice list returns the two flags. More than 500 voice ids is validation 400.
  - Every controller action is `[InternalService]`, takes a use case or the shared caller accessor, and each of the six request types has a validator in the host container. The API assembly does not reference Akka. `WeatherForecastController` and `WeatherForecast` are not in the assembly.
  - An unknown exception becomes HTTP 500 with detail `Server error` and does not copy the exception message. `UnavailableException` becomes HTTP 503 and keeps its stable detail. A cancelled validation token does not run the use case.

---

## 9. Aspire / hosting

Wired in [AppHost.cs](Shenok.Back/src/AppHost/Shenok.Back.AppHost/AppHost.cs). This service does not reference Aspire.

- [x] Postgres database `engagement`
- [x] Engagement API resource on the internal network
- [x] Connection string from the AppHost. `ContentCounters__BaseUrl` is Content's proxy URL.
- [x] No Azurite, no FFmpeg, no RabbitMQ for this service

---

## 10. Suggested implementation sequence

The domain slice is done: §1.1, §1.3, §1.4, §1.5, §1.6, §2, §3, and §4. The application slice is done: §1.2, §1.4b, §5, and the application tests in §8. The infrastructure slice is done: §1.2b, §6, and the infrastructure tests in §8. §6 did not add an outbox or Akka. Production calls Content through `HttpContentCounters`. The API slice is done: §1.2c, §1.4d, §7, and the API tests in §8. §9 is wired in the AppHost.

---

## 11. Out of scope for this plan

- Gateway scan saga, page view merge, and playback proxy (phase 4)
- Recognition decode and the waveform bus (phase 5)
- A second counter client. `HttpContentCounters` is the production publisher. Do not put the counter SQL in Engagement.
- Consumers for `PageUnlocked` and `VoiceCompleted`
- Turning `AutoFollowOnScan` on in any deployed environment. The branch exists; the default stays false.
- Public catalog, search, recommendations, notifications
- Akka actors, cluster sharding, `EventStream`, and `DistributedPubSub`

---

## 12. Quick reference — aggregates vs shared kernel

```text
Shenok.Back.SharedKernel
  └── AggregateRoot<TId>
        ├── UserPageRelationship : AggregateRoot<UserPageRelationshipId>
        ├── ListeningRecord      : AggregateRoot<ListeningRecordId>
        ├── ScanReceipt          : AggregateRoot<ScanId>
        └── PlaySession          : AggregateRoot<PlaySessionId>

SubscriberCount / PlayCount → Content counter rows, phase 6
IContentCounters            → no-op in Engagement Infrastructure until phase 6
```

The Engagement service implementation is complete for phase 3. Domain, application, infrastructure, and API meet the exit criteria: one `scanId` does not unlock twice, `IsCompleted` stays true, and a smaller position does not rewind unless the report is a seek. Akka stays out. The local database password stays `postgres`.

§9 is wired. The Gateway calls this HTTP API. Do not replace `HttpContentCounters` with a second client, and do not move the counter SQL into Engagement.
