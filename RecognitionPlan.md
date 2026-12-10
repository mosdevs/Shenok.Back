# RecognitionService — Implementation Plan

This plan implements **Phase 5 — Recognition bus** from [plan.md](plan.md), aligned with [scope.md](scope.md) §3.3, “Waveform graphic”, Flow A step 4–5, Flow B step 3, and §5. The shape matches [ContentPlan.md](ContentPlan.md), [EngagementPlan.md](EngagementPlan.md), and [GatewayPlan.md](GatewayPlan.md).

Recognition decodes a camera image into an exact waveform code, then looks that code up. It does not know users, playback, page titles, or unlock. Content remains the source of truth for the mapping. Recognition holds the index only.

The phase also added the Content publisher that [ContentPlan.md](ContentPlan.md) left for this phase. Register and revoke write `outbox_messages` in the same transaction as the mapping. `RabbitMqWaveformEventPublisher` sets `PublishedOn` after the broker confirms. It does not change `WaveformMapping`, the outbox JSON, or `DomainEventDispatcherInterceptor`.

**Phase 5 exit criteria:**

- A rendered layout version 1 card decodes to the same `WaveformCode` the codec encoded.
- An image that fails correction, or that has no readable anchor, is no match.
- Register then revoke leaves no **active** index hit.
- Delivering the same event id again does not insert a second row.

**Gateway contract already frozen by [GatewayPlan.md](GatewayPlan.md) §3.4 and §5.1.** This plan is the server behind that URL. It does not change `ScanWaveformUseCase`. A miss is `NotFoundException` with detail `No waveform matched.`

---

## Current state (baseline)

| Area | Status |
| :--- | :--- |
| `Shenok.Back.RecognitionService.Domain` | Done. No `Class1.cs`. The empty `Services/` folder is removed. The index types live under `Aggregates/WaveformIndex`. |
| `Shenok.Back.RecognitionService.Application` | Done. Decode and index apply use cases. No scaffold `Class1.cs`. |
| `Shenok.Back.RecognitionService.Infrastructure` | Done. `Imaging/` replaces `Matching/`. Inbox, publisher consumer, and EF persistence are in the tree. |
| `Shenok.Back.RecognitionService.Api` | Done. `POST /internal/decode`. WeatherForecast is gone. |
| Solution | The four projects and the four test projects are in [Shenok.Back.slnx](Shenok.Back/Shenok.Back.slnx). |
| `Shenok.Back.WaveformCodec` | Done. `Encode(ulong)` and `TryDecode(ReadOnlySpan<byte>, out ulong)`. Layout version 1: 24 bars, heights `0..7`, positive code of at most 40 bits. No image IO. Content’s `RegisterWaveformUseCase` returns bars from `Encode`. |
| Content outbox | Done. `OutboxMessage.From` writes `WaveformRegistered` and `WaveformRevoked` during `SavingChanges`, in the same transaction as the mapping. `RabbitMqWaveformEventPublisher` sets `PublishedOn` after a broker confirm when messaging is enabled. |
| RabbitMQ | `RabbitMQ.Client` is on Content and Recognition Infrastructure. The AppHost supplies the broker. Test hosts keep `Messaging:Enabled` false. |
| Gateway | `HttpScanDecoder` posts to this service when `Gateway:RecognitionBaseUrl` is set. |
| AppHost | Wired. §10 is done. |

```mermaid
flowchart TD
  content[Content register or revoke]
  outbox[outbox_messages same transaction]
  publisher[Content publisher]
  queue[shenok.waveforms]
  inbox[Recognition inbox]
  index[waveform_index]
  scan[POST /internal/decode]
  decoder[IWaveformDecoder plus WaveformCodec]
  content --> outbox --> publisher --> queue --> inbox --> index
  scan --> decoder
  decoder -->|code| index
  decoder -->|failure| miss[404 No waveform matched]
  index -->|active row| hit[200 waveformId targetType targetId]
  index -->|missing or revoked| miss
```

---

## Akka

**Akka stays out of Recognition, and the new Content publisher is not an actor.**

Content uses Akka.Streams for one local FFmpeg packaging graph. That work is long-running and has no in-memory entity. A waveform fact is one outbox row. `EventStream` is local to a single process, so a second Content instance would not see it. `DistributedPubSub` needs a cluster, and this product does not add one. An actor per code, or a `GenericChildPerEntityParent` standing in for cluster sharding, would serialize writers only inside one process. The second API instance would still race, and the actor would keep state the index row already stores.

The durable queue is the pattern that fits: the outbox table is the work list, `FOR UPDATE SKIP LOCKED` claims a batch, and RabbitMQ carries the claimed payload to Recognition. That loop is a `BackgroundService`. Expected failures are not supervision restarts. A decode miss is HTTP 404. A duplicate event id is an ack. A database timeout is a nack and a requeue.

Decode is one stateless HTTP request. The next request is independent. Two Recognition processes are safe because `waveform_code` and `event_id` are primary keys.

Consequence: no Akka package, no `ActorSystem`, no actor test kit, on either new project surface. §9 asserts that neither Recognition assembly references Akka. Content’s existing packaging actor stays. This plan does not add another one.

---

## Working assumptions locked here

- Four Recognition projects stay. Domain references `Shenok.Back.SharedKernel` only. Application references Domain, `Shenok.Back.Application.Abstractions`, and `Shenok.Back.WaveformCodec`. Infrastructure references Application and Domain. Api references Application, Infrastructure, and `Shenok.Back.Api.Shared`. Recognition does not reference Content, Identity, Engagement, or the Gateway. The bus contract is the JSON document below, copied on each side. There is no shared contracts project.
- `WaveformIndexEntry` is a projection. It does not inherit `AggregateRoot<TId>` and it raises no domain events. Content owns the mapping. The kernel spelling `OccuredOn` stays as it is. The outbox JSON already stores that instant as `occurredOn`. This plan does not rename the kernel property.
- Identifiers are local Recognition records in the Content `PageId` shape: private constructor, `From`, `ToString`, and a private parameterless constructor so EF can materialize them. They are not Content’s `WaveformId` or `WaveformCode` types.
- Revoke keeps a tombstone. Lookup returns a row only when `status = Active`. A revoke that arrives before its register still inserts `Revoked`. An event with an older `occurredOn` does not overwrite a newer one, so a late register cannot resurrect a revoked code. The exit line “then none” means no active hit. The physical row count for that code stays one.
- Codes are not reused. Content’s `CodeExistsAsync` counts revoked mappings. A second `WaveformRegistered` for a code that already has a row, with a different `waveformId` or target, is logged and ignored. The inbox still records the event id so the consumer does not retry it forever.
- When two events share the same `occurredOn`, revoke wins over register. A miss is safer than an unlock of a code Content has revoked.
- The HTTP body is the raw image. `Content-Type` is `image/jpeg` or `image/png`. Length is 1 byte through 8 MB, the same ceiling [GatewayPlan.md](GatewayPlan.md) uses before it forwards. `X-User-Id` is ignored. Recognition has no caller-id check beyond `X-Internal-Key`.
- Decode failure, an unknown code, and a revoked code are the same 404 detail `No waveform matched.` The JSON body does not say which of the three it was. Logs may, at Information, with the correlation id and a reason word (`decode_failed`, `unknown_code`, `revoked`). A decoder failure may also include one of `anchor_not_found`, `codec_failed`, `image_unreadable`, `dimensions`. Any other decoder string is omitted. Image bytes and the numeric code are never logged.
- `IWaveformDecoder` returns a code or a failure. `WaveformCodec.TryDecode` is the only bit decoder. Perspective, threshold, and sampling stay in Infrastructure. There is no nearest-code result. A height that is far from a level still contributes the nearest of the eight levels. Reed-Solomon either returns the same code or fails.
- Image IO is `SixLabors.ImageSharp` 3.x, pinned in the Infrastructure csproj when added. No OpenCV. The test renderer and the decoder share one geometry type.
- EF Core `10.0.14` and `Npgsql.EntityFrameworkCore.PostgreSQL` `10.0.3`, the versions Content and Engagement already pin. `RecognitionDbContext` sets `QueryTrackingBehavior.NoTracking`. The lookup stays no-tracking. The apply path loads with `AsTracking()`. Migrations come from `dotnet ef` and are not hand-edited. `Database:MigrateOnStartup` defaults to true. A second replica sets it to false. Connection string name `recognition`.
- Do not enable EF’s execution-strategy retry. A retry wrapped around an explicit transaction fights the consumer’s own nack. The queue is the retry.
- `Messaging:Enabled` defaults to **false** on both Content and Recognition. Today’s Content tests and a local API have no broker. When the flag is true, a missing `ConnectionStrings:rabbitmq` fails startup. The AppHost sets the flag true. Decode of a code already stored still answers when the broker is down.
- Broker client is `RabbitMQ.Client` 7.x, pinned in each Infrastructure csproj. No MassTransit, no Kafka. One durable direct exchange `shenok.waveforms`, one durable queue `shenok.waveforms`, dead-letter exchange `shenok.waveforms.dlx` and queue `shenok.waveforms.dlq`.
- JSON is `System.Text.Json` with `JsonSerializerDefaults.Web` (camelCase). The publisher forwards the stored payload string. It does not re-serialize it. No Newtonsoft, no type-name discriminator, no Protobuf conversion of rows that are already jsonb.
- DI follows the other services: `AddRecognitionApplication` and `AddRecognitionInfrastructure`. `RecognitionHost` composes the process the way `EngagementHost` does. `Program.cs` only calls the host. A blank `InternalAuth:ApiKey` fails startup before the process listens.
- Value objects stay class records with a private parameterless constructor, matching `PageId`, so EF can materialize them. A `readonly record struct` would avoid a heap allocation and would not match the mapping style already used for every other id in this solution.

---

## 1. Foundation — projects and shared dependencies

Mirror Engagement’s layering ([scope.md](scope.md) §6). The four service projects already exist.

- [x] **1.1** `Shenok.Back.RecognitionService.Domain` references `Shenok.Back.SharedKernel` only. No EF Core, no ASP.NET, no ImageSharp, no RabbitMQ, no Akka.
- [x] **1.2** Application references Domain, `Shenok.Back.Application.Abstractions`, and `Shenok.Back.WaveformCodec`. Packages: `FluentValidation` `12.1.1`, `Microsoft.Extensions.DependencyInjection.Abstractions` `10.0.11`, matching Content Application.
- [x] **1.2b** Infrastructure references Application and Domain. Packages: EF Core `10.0.14`, Npgsql provider `10.0.3`, `RabbitMQ.Client` 7.x, `SixLabors.ImageSharp` 3.x. `InternalsVisibleTo` the infrastructure test project.
- [x] **1.2c** Api references Application, Infrastructure, and `Shenok.Back.Api.Shared`.
- [x] **1.3** Leave the four projects in `Shenok.Back.slnx`. Add the four test projects from §1.6 under `/tests/Recognition/` with `dotnet sln add`.
- [x] **1.4** Domain `Class1.cs` is deleted. The empty `Services/` folder is removed. This phase has no domain service. Code assignment stays in Content.
- [x] **1.4b** Delete Application `Class1.cs`. Delete the scaffold folders `AddIndexEntry`, `RemoveIndesEntry`, and `RecognizeWaveform`. §3 names the real use-case folders.
- [x] **1.4c** Infrastructure `Class1.cs` is deleted. The empty `Matching/` folder is removed. The decoder lives under `Imaging/` (§4).
- [x] **1.4d** Delete Api `WeatherForecastController` and `WeatherForecast`. The host is the internal API.
- [x] **1.5** Domain folders:

```text
Shenok.Back.RecognitionService.Domain/
├── Aggregates/
│   └── WaveformIndex/
├── Repositories/
└── Exceptions/
```

- [x] **1.6** Test projects, all `net10.0`, xUnit `2.9.3`, `Microsoft.NET.Test.Sdk` `17.14.1`, `xunit.runner.visualstudio` `3.1.4`, `IsPackable` false, `<Using Include="Xunit" />`:
  - `tests/Recognition/Shenok.Back.RecognitionService.Domain.Tests` — Domain only.
  - `tests/Recognition/Shenok.Back.RecognitionService.Application.Tests` — Application. No Postgres, no ImageSharp.
  - `tests/Recognition/Shenok.Back.RecognitionService.Infrastructure.Tests` — Infrastructure, `Testcontainers.PostgreSql` `4.16.0`, `Testcontainers.RabbitMq` `4.16.0`, ImageSharp.
  - `tests/Recognition/Shenok.Back.RecognitionService.Api.Tests` — Api. `FrameworkReference` `Microsoft.AspNetCore.App`, the same shape as [EngagementApiFixture](Shenok.Back/tests/Engagement/Shenok.Back.EngagementService.Api.Tests/EngagementApiFixture.cs). No `Microsoft.AspNetCore.Mvc.Testing` package. The test builds a `WebApplication` and calls `RecognitionHost.AddServices(..., includeInfrastructure: false)`.

**Shared projects used by Recognition (by layer):**

| Shared project | Used where | Purpose |
| :--- | :--- | :--- |
| `Shenok.Back.SharedKernel` | Domain | `DomainException` only. The index is not an `AggregateRoot`. |
| `Shenok.Back.WaveformCodec` | Application is not required to call it. Infrastructure decoder calls `TryDecode`. | Bit decode of 24 heights. No EF, no image IO. |
| `Shenok.Back.Application.Abstractions` | Application | `IUseCase<,>`, `IUseCase<>`, `NotFoundException`. |
| `Shenok.Back.Api.Shared` | Api | `AddShenokApi` / `UseShenokApi`, `InternalServiceAttribute`, correlation id, problem details, validation filter, `X-Internal-Key`. |

Application may reference the codec so a test can build heights without ImageSharp. The use case itself calls `IWaveformDecoder`, not `WaveformCodec`.

---

## 2. Domain — the index projection

Implemented in `Shenok.Back.RecognitionService.Domain`, with the domain tests under `tests/Recognition/`. State changes go through methods. No public setters. Timestamps on the entry are the event’s `occurredOn`, not `DateTime.UtcNow` inside the method. Recognition must not invent a newer clock reading than the publisher stored.

### 2.1 Identifiers and small types

- [x] **2.1** `WaveformCode` — wraps `long`. `From` rejects `<= 0` and `> (1L << 40) - 1` with `InvalidWaveformCodeException`. Same numeric window as Content’s `WaveformCode.MaxValue`. This is a Recognition type.
- [x] **2.2** `WaveformId` — wraps `Guid`. `From` rejects `Guid.Empty` with `ArgumentException`, matching Content `PageId`. `New()` exists for tests.
- [x] **2.3** `WaveformTargetType` — `Page`, `Voice`. A `switch` lists those two members. A corrupt cast still throws `InvalidWaveformTargetException`. A new member has to be added to that switch before it can be stored.
- [x] **2.4** `WaveformIndexStatus` — `Active`, `Revoked`.
- [x] **2.5** `LayoutVersion` — `int` on the entry. `From` rejects `< 1` with `InvalidLayoutVersionException`. Version 1 is the only version the decoder emits. The index still stores a later version so a future layout is not dropped on the floor. An applied register copies the incoming layout onto the row. A revoke, a stale fact, and a conflict leave the stored layout alone.

`From(Guid.Empty)` stays `ArgumentException`. The apply path treats that as a poison message (§7), not as HTTP 400. `ExceptionHandlingMiddleware` maps `ArgumentException` to HTTP 500, and these use cases are not on the public edge.

### 2.2 Domain exceptions

One file, `Exceptions/RecognitionExceptions.cs`. Each type is a `sealed class` deriving from `DomainException`.

- [x] **2.6** `InvalidWaveformCodeException`
- [x] **2.7** `InvalidLayoutVersionException`
- [x] **2.8** `InvalidWaveformTargetException` — target type is not a defined enum value, or target id is `Guid.Empty`.

A stale event, a duplicate event, and a conflicting second register do not throw. They return a result (§2.3). Throwing would nack a message that can never succeed.

### 2.3 `WaveformIndexEntry`

Not an aggregate. No `DomainEvents`.

**State:** `WaveformCode Code` (identity), `WaveformId`, `WaveformTargetType TargetType`, `Guid TargetId`, `int LayoutVersion`, `WaveformIndexStatus Status`, `DateTime SourceOccurredOn`, `Guid SourceEventId`.

**Not on this type:** user id, page title, voice title, bar heights, image bytes.

- [x] **2.9** **Factory** `Register(WaveformFact fact)` → `Active`.
- [x] **2.10** **Factory** `RevokeFirst(WaveformFact fact)` → `Revoked`. Used when the revoke is the first fact for that code. Same validation as `Register`.
- [x] **2.11** **`ApplyRegistered(WaveformFact fact)`** → `IndexApplyResult`.
- [x] **2.12** **`ApplyRevoked(WaveformFact fact)`** → `IndexApplyResult`.
- [x] **2.13** **`IsActive`** → `Status == Active`.

`WaveformFact` is a sealed class record in the same folder. `Create` is the only constructor. It rejects a null code, a null waveform id, a target that is not `Page` or `Voice`, an empty target id, a layout below 1, a timestamp whose kind is not UTC, and an empty event id. The factories and both apply methods take this one value so the target id and the event id cannot be swapped. It is a class because a struct default would skip `Create` and look like an empty code.

`IndexApplyResult` is a readonly record struct in the same folder: `Applied`, `Unchanged`, `IgnoredStale`, `IgnoredConflict`. It is not an entity. `IndexApplyOutcome` starts at 1, so `default(IndexApplyResult)` is not `Applied`.

Rules inside both methods. Compare `occurredOn` only after `WaveformFact.Create` has rejected a non-UTC value. The use case still normalizes `Unspecified` and `Local` to UTC before `Create`. Checks run in this order:

| Incoming fact | Stored row | Result |
| :--- | :--- | :--- |
| Register, no row | — | caller uses `Register`. The method is not used. |
| Register, `occurredOn` older than `SourceOccurredOn` | any | `IgnoredStale`. State unchanged, including when the event id matches. |
| Register, same `eventId`, timestamp equal or newer | any | `Unchanged`. A replay does not move the clock, the layout, or the target. |
| Register, `occurredOn` newer or equal, stored `Revoked` | tombstone | `IgnoredConflict`. A later register does not clear `Revoked`. |
| Register, newer or equal, stored `Active`, different waveform id or target | active | `IgnoredConflict`. State unchanged. |
| Register, same `occurredOn`, different `eventId`, same waveform id and same target | active | `Unchanged`. |
| Register, newer, stored `Active`, same waveform id and same target | active | `Applied`. Refresh `SourceOccurredOn`, `SourceEventId`, and `LayoutVersion`. Do not replace `WaveformId` or `TargetId`. |
| Revoke, no row | — | caller uses `RevokeFirst`. |
| Revoke, `occurredOn` older than `SourceOccurredOn` | any | `IgnoredStale`. |
| Revoke, same `eventId`, timestamp equal or newer | any | `Unchanged`. |
| Revoke, `occurredOn` newer, or equal with a different event id | `Active` or `Revoked` | `Applied`. Set `Revoked`. Update `SourceOccurredOn` and `SourceEventId`. Do not replace `WaveformId`, `TargetId`, or `LayoutVersion`. |

Equal timestamps: revoke wins. That is the row “newer **or equal**” in the revoke row, against “older” only for a register that is strictly older. A register whose event id is already on the row does not win just because its timestamp is newer.

### 2.4 Repository ports (domain)

All methods take `CancellationToken`.

- [x] **2.14** `IWaveformIndexRepository`
  - `GetActiveAsync(WaveformCode code)` — `null` when the row is missing **or** `Revoked`. No-tracking. Callers that only want an active hit.
  - `FindAsync(WaveformCode code)` — the row in either status, or `null`. No-tracking. Decode uses this one read.
  - `GetAsync(WaveformCode code)` — the row in either status, or `null`. The apply use case loads this one for update.
  - `AddAsync(WaveformIndexEntry entry)`.
- [x] **2.15** `IInbox`
  - `ExistsAsync(Guid eventId)`.
  - `AddAsync(Guid eventId, WaveformMessageType messageType, DateTime receivedOn)`.

`FindAsync` is the decode path. One read decides the hit, the `revoked` log word, and the `unknown_code` log word. `GetAsync` is the apply path and is tracking, so decode does not call it. `GetActiveAsync` stays the active-only read. The inbox stores `event_id`, `message_type`, and `received_on`. It does not store the payload. `WaveformMessageType` is `WaveformRegistered` or `WaveformRevoked`. The enum name is the column value, which is what `ck_inbox_messages_type` allows. There is no free-string message type on the port.

---

## 3. Application layer

Use cases under `{Feature}/UseCases/{Name}/`, implementing `IUseCase<,>` or `IUseCase<>` from `Shenok.Back.Application.Abstractions`. `DependencyInjection.AddRecognitionApplication` calls `AddUseCasesFrom` on this assembly. Validators are registered by `AddShenokApi`, the same split Content uses.

Requests use primitives. The use case maps them with `From`, normalizes `OccurredOn` to UTC, then builds one `WaveformFact`.

### 3.1 Ports

- [x] **3.1** `IUnitOfWork` — `SaveChangesAsync(CancellationToken)` only. `RecognitionDbContext` implements it. Synchronous `SaveChanges` throws, matching Content.
- [x] **3.2** `IWaveformDecoder` in `Application/Common/Interfaces`:

```csharp
public interface IWaveformDecoder
{
    ValueTask<WaveformDecodeResult> DecodeAsync(ReadOnlyMemory<byte> image, CancellationToken cancellationToken);
}

public abstract record WaveformDecodeResult
{
    private WaveformDecodeResult() { }
    public sealed record Success(long Code) : WaveformDecodeResult;
    public sealed record Failure(string Reason) : WaveformDecodeResult;
}
```

`Reason` is a short stable word for logs (`anchor_not_found`, `codec_failed`, `image_unreadable`, `dimensions`). It is not a response field. The use case logs that word only when it is one of those four. Any other string is omitted, and the log says `decode_failed`.

- [x] **3.3** `InboxAlreadyProcessedException` and `IndexConcurrencyException` in Application. They do not derive from `DomainException`. The apply use case catches them. They are not HTTP results.

### 3.2 `DecodeWaveform`

Folder: `Recognition/UseCases/DecodeWaveform/`.

- [x] **3.4** `DecodeWaveformRequest(string ContentType, byte[] Image)`.
- [x] **3.5** `DecodeWaveformResponse(Guid WaveformId, string TargetType, Guid TargetId)`. `TargetType` is `Page` or `Voice`.
- [x] **3.6** `DecodeWaveformValidator`
  - Content type, compared ordinal-ignore-case, is `image/jpeg` or `image/png`. A parameter suffix such as `image/jpeg; charset=binary` is rejected.
  - `Image` is not null. Length is `>= 1` and `<= 8 * 1024 * 1024`.
- [x] **3.7** `DecodeWaveformUseCase`
  1. Call `IWaveformDecoder`. `Failure` → log `decode_failed`. When `Reason` is one of the four words in §3.2, log it as the detail. Any other reason is dropped. Throw `NotFoundException("No waveform matched.")`.
  2. `WaveformCode.From` on the code. An out-of-range code is the same not-found and logs `decode_failed` with no detail. The numeric code is not logged. The codec already rejects `0` and values past 40 bits; this is a second guard.
  3. `FindAsync`. An active row returns the response. A revoked row logs `revoked`. Null logs `unknown_code`. Both misses throw the same `NotFoundException`. Do not call `GetAsync`.
  4. The response does not include the code, the layout version, or the status.

The use case does not open an inbox row and does not write the index. A scan is not an event.

`ExceptionHandlingMiddleware` maps `NotFoundException` to HTTP 404 and copies `exception.Message` into the problem `detail`. That detail is the sentence the Gateway already maps to `RecognitionMiss`.

### 3.3 Apply use cases

Folders: `Index/UseCases/ApplyWaveformRegistered/` and `Index/UseCases/ApplyWaveformRevoked/`.

- [x] **3.8** `ApplyWaveformRegisteredRequest` and `ApplyWaveformRevokedRequest`. Same fields: `Guid EventId`, `DateTime OccurredOn`, `Guid WaveformId`, `long WaveformCode`, `int LayoutVersion`, `string TargetType`, `Guid TargetId`.
- [x] **3.9** Both validators call one shared rule method: `EventId` not empty, `WaveformId` not empty, `TargetId` not empty, `WaveformCode` in `1 .. (1L << 40) - 1`, `LayoutVersion >= 1`, `TargetType` is exactly `Page` or `Voice`, `OccurredOn` is not default. A numeric string such as `0` is rejected. The apply path parses the target with that same check, so a message that skips the validator still cannot store `0` as `Page`. The consumer runs these validators itself. The MVC validation filter does not see bus messages. A failed validator is poison (§7), not a retry.
- [x] **3.10** `ApplyWaveformRegisteredUseCase` implements `IUseCase<ApplyWaveformRegisteredRequest>` (no result).
- [x] **3.11** `ApplyWaveformRevokedUseCase` implements `IUseCase<ApplyWaveformRevokedRequest>`.

Shared sequence, one `SaveChangesAsync` at the end:

1. `IInbox.ExistsAsync(eventId)`. When true, return. Do not touch the index.
2. Load `GetAsync(code)` through the tracking query.
3. Normalize `OccurredOn` to UTC, parse `TargetType` as exactly `Page` or `Voice`, then `WaveformFact.Create` once. Missing row: `AddAsync(Register(fact))` or `AddAsync(RevokeFirst(fact))`.
4. Existing row: call `ApplyRegistered(fact)` or `ApplyRevoked(fact)`. `IgnoredStale` and `IgnoredConflict` leave the entity unchanged. `Unchanged` does too, including a newer timestamp that repeats the stored event id. Log the conflict with code and both waveform ids.
5. `IInbox.AddAsync(eventId, WaveformMessageType, DateTime.UtcNow)` even when the index result is `IgnoredStale`, `IgnoredConflict`, or `Unchanged`. The event is consumed. It must not return to the queue. The message type is `WaveformRegistered` or `WaveformRevoked`.
6. `SaveChangesAsync`.

Retry: on `IndexConcurrencyException`, detach and repeat from step 2, at most 3 attempts. The third failure propagates `IndexConcurrencyException` unchanged. The use case does not substitute another exception. The consumer nacks and requeues. On `InboxAlreadyProcessedException`, return. The other consumer committed the inbox row.

`OccurredOn` of kind `Unspecified` or `Local` is converted to UTC before it reaches the domain, the same way `OutboxMessage` already normalizes the outbound value.

The two use cases do not call each other and do not call `DecodeWaveformUseCase`.

---

## 4. Decoder and layout version 1 geometry

`IWaveformDecoder` is the port in §3.2. The implementation is `ImageSharpWaveformDecoder` in `Infrastructure/Imaging/`. `LayoutV1Geometry` in that folder is the only description of the card. The renderer used by tests calls the same type. A second copy of the module numbers is a bug.

The codec stays a pure library. This section does not add a reference from `Shenok.Back.WaveformCodec` to ImageSharp.

### 4.1 Card

Origin is the top-left. `x` grows right. `y` grows down. Bars grow **up** from a baseline. One module is the unit. The renderer multiplies by an integer pixel scale (tests use 8).

| Constant | Value |
| :--- | :--- |
| Quiet zone | 4 modules on every side |
| Anchor origin | `(4, 4)` |
| Anchor size | 24 × 24 |
| Gap after the anchor | 4 |
| Bar lane left | 32 |
| Bar width | 2 |
| Bar gap | 1 |
| Bar pitch | 3 |
| Bar count | 24, and it must equal `WaveformCodec.BarCount` |
| Bar lane height | 32 |
| Baseline `y` | 36 |
| Card width | 107 |
| Card height | 40 |

Bar `i` (0-based) has its center at `x = 32 + 3i + 1`. Height `h` in `0..7` is `(h + 1) * 4` modules, so the levels are 4, 8, 12, 16, 20, 24, 28, and 32. Level 0 is ink. The bar is bottom-aligned on `y = 36`. The renderer draws a rounded rectangle with radius 1 module. The centerline still sees the full height, because the cap is centered on the bar.

Ink is grayscale 0. Background is 255. A pixel is ink when luminance is **below 64**. Decorative audio, when a test draws it, is grayscale 180 and sits behind the bars. The threshold ignores it.

Anchor mask, local coordinates `0..23`, implemented only as `LayoutV1Geometry.IsAnchorInk`:

- `ring = min(x, y, 23 - x, 23 - y)`.
- `ring <= 2` → black (outer frame, 3 modules).
- `ring <= 5` → white, except the pip.
- otherwise → black (inner block).
- Pip: local `(16, 18)` through `(17, 19)` is black. Those cells sit in the white ring. The 180° opposite cells stay white, so a rotated card does not match the template.

`LayoutV1Geometry.BarHeight(int level)` and `IsBarInk(int x, int y, ReadOnlySpan<byte> levels)` are the bar counterparts. `levels` is the 24-byte array from `WaveformCodec.Encode`.

### 4.2 Finding the anchor and reading bars

- [x] **4.1** `LayoutV1Card.Render(ReadOnlySpan<byte> levels, int pixelsPerModule, bool drawDecorativeAudio)` → PNG bytes. Used by tests. Lives in Infrastructure, `internal` is enough because of `InternalsVisibleTo`.
- [x] **4.2** `ImageSharpWaveformDecoder.DecodeAsync`:
  1. Read the header with `Image.Identify` before any pixel buffer exists. `DecoderOptions.MaxFrames` is 1. A throw, or a format other than JPEG or PNG, is `Failure("image_unreadable")`. An 8 MB body can name a bitmap far past the limit below; that bitmap is not allocated.
  2. Reject when either side of that header is outside **64..4096** px → `Failure("dimensions")`. Do not call `Image.Load` for that image. After a legal header, load with the same options and apply this size check to the loaded frame as well.
  3. Luminance is `0.299 R + 0.587 G + 0.114 B` on a working copy whose long side is at most 1200 px. Keep the scale so corners map back to the original image.
  4. Threshold at 64. Multi-scale binary template match of the 24×24 anchor mask. Accept the best score only when it is **≥ 0.75**. Otherwise `Failure("anchor_not_found")`.
  5. The matched square’s four corners, mapped back to the original image, and the canonical anchor corners `(4,4)`, `(28,4)`, `(28,28)`, `(4,28)` fix a homography. Solve the eight unknowns with Gaussian elimination in a private solver in this folder. No extra package.
  6. For each bar, walk the canonical centerline from the baseline upward in steps of 0.25 module, across the full lane of 32. Map each sample through the homography and read the original image. Count samples whose luminance is below 64. Convert the count to modules.
  7. A centerline that falls outside the image for more than a quarter of its samples fails the whole decode (`anchor_not_found`). Do not invent that bar.
  8. Quantize the measured length to the nearest of 4, 8, …, 32. `h = quantized / 4 - 1`. A length far from a level still uses the nearest level.
  9. `WaveformCodec.TryDecode`. False → `Failure("codec_failed")`. True → `Success((long)code)`.

Rounded caps and mid-gray decoration must not change step 9 for an otherwise clean card. The single-symbol case (one bar one level off) still returns the code, because the codec already corrects that. Damage past the codec budget returns `codec_failed`.

- [x] **4.3** The decoder does not allocate a second full-card warp bitmap. It samples the 24 centerlines only.
- [x] **4.4** Cancellation: `DecodeAsync` checks the token before the template scan and before each bar. ImageSharp’s load is the only IO.

---

## 5. Persistence

`RecognitionDbContext` implements `IUnitOfWork`. Constructor sets `QueryTrackingBehavior.NoTracking`. `SaveChanges()` throws `InvalidOperationException`. `OnModelCreating` applies configurations from the assembly. `AddRecognitionInfrastructure` reads `ConnectionStrings:recognition` and throws when it is missing.

Generate the initial migration with the CLI from the Infrastructure project, startup project Api. Do not edit the generated migration. One migration creates both tables.

### 5.1 `waveform_index`

- [x] **5.1** Table `waveform_index`. Primary key `waveform_code` (`bigint`), named `pk_waveform_index`.
- [x] **5.2** Columns: `waveform_id uuid`, `target_type text`, `target_id uuid`, `layout_version int`, `status text`, `source_occurred_on timestamptz`, `source_event_id uuid`. All required.
- [x] **5.3** Check `ck_waveform_index_status`: `status IN ('Active', 'Revoked')`.
- [x] **5.4** Check `ck_waveform_index_target`: `target_type IN ('Page', 'Voice')`.
- [x] **5.5** Check `ck_waveform_index_code`: `waveform_code > 0 AND waveform_code <= 1099511627775`.
- [x] **5.6** `xmin` concurrency token, the Engagement shape:

```csharp
builder.Property<uint>("xmin")
    .IsConcurrencyToken()
    .ValueGeneratedOnAddOrUpdate()
    .HasColumnType("xid")
    .HasColumnName("xmin");
```

- [x] **5.7** Conversions: `WaveformCode` ↔ `long`, `WaveformId` ↔ `Guid`, enums ↔ strings of the enum names. `HasColumnName` for every column. `HasColumnType` is only for `xmin` and for types Npgsql would otherwise guess wrong. It is not a column name.
- [x] **5.8** `GetAsync` is `.AsTracking()`. `GetActiveAsync` adds `.Where(row => row.Status == WaveformIndexStatus.Active)` and stays no-tracking. `FindAsync` is `.AsNoTracking()` with no status filter. Decode uses `FindAsync` only, so a revoked scan does not attach the row.

The primary key is the uniqueness rule. A second insert of the same code cannot create a second row.

### 5.2 `inbox_messages`

- [x] **5.9** Table `inbox_messages`. Primary key `event_id uuid`, named `pk_inbox_messages`, `ValueGeneratedNever`.
- [x] **5.10** `message_type varchar(64)` required. Check `ck_inbox_messages_type`: `message_type IN ('WaveformRegistered', 'WaveformRevoked')`. Persist `WaveformMessageType` with its enum name. Those two strings are the check and the enum.
- [x] **5.11** `received_on timestamptz` required.

### 5.3 Save behavior

- [x] **5.12** Unique violation (`23505`) whose constraint name is `pk_inbox_messages`: detach Added and Modified entries, throw `InboxAlreadyProcessedException`. When the driver omits the constraint name, the `inbox_messages` table name is enough. Any other unique index on that table is not this exception. Modified rows are detached too: the transaction rolled the index update back with the inbox insert, and a later save on the same context must not write it.
- [x] **5.13** `DbUpdateConcurrencyException` from `xmin`: detach Modified and Added entries, throw `IndexConcurrencyException`. The apply use case retries on that same context. `GetAsync` would otherwise return the tracked instance and keep the stale `xmin`.
- [x] **5.14** Any other unique violation: detach Added and Modified entries, throw `ConflictException` with a fixed sentence. Apply does not expect it. Decode does not write. The queue requeues it. A second delivery loads the winning row.

`Database:MigrateOnStartup` defaults to true, read the way `EngagementDatabase.MigrateAsync` reads it. `/ready` does not migrate.

---

## 6. Content publisher

New types in Content Infrastructure only.

- [x] **6.1** `OutboxMessage.MarkPublished(DateTime publishedOn)`. Sets `PublishedOn`. Rejects a value that is not UTC, and rejects a second call. This is the only change to `OutboxMessage`. `From`, `WaveformOutboxPayload`, and the interceptor stay as they are.
- [x] **6.2** `IWaveformEventPublisher` with `Task PublishAsync(Guid eventId, string messageType, string payload, CancellationToken ct)`.
- [x] **6.3** `RabbitMqWaveformEventPublisher`. Declares the exchange, queue, dead-letter exchange, and bindings on start. Bindings: routing keys `WaveformRegistered` and `WaveformRevoked` on exchange `shenok.waveforms`, both into queue `shenok.waveforms`.
- [x] **6.4** Each publish sets persistent delivery, content type `application/json`, AMQP `Type` and routing key to the outbox `message_type`, and `MessageId` to the event id’s `D` format. The body is the stored payload UTF-8 bytes, forwarded, not parsed.
- [x] **6.5** Publisher confirms. `PublishAsync` completes after the confirm. A nack or a timeout throws. `MarkPublished` runs only after that confirm.
- [x] **6.6** `OutboxPublisher : BackgroundService`, registered only when `Messaging:Enabled` is true. Poll interval default **1 second**. Batch size default **20**. Both are `Messaging` options, validated `> 0` on start.
- [x] **6.7** Claim, inside a transaction:

```sql
SELECT id
FROM outbox_messages
WHERE published_on IS NULL
ORDER BY occurred_on, id
LIMIT @batch
FOR UPDATE SKIP LOCKED
```

  Load those rows, publish one by one, `MarkPublished(DateTime.UtcNow)`, then commit. A throw rolls the transaction back. `published_on` stays null. The broker may already have the message. Recognition’s inbox ignores the redelivery.

- [x] **6.8** Two Content instances may both run the publisher. `SKIP LOCKED` splits the rows. Delivery order across instances can interleave. §2 does not depend on order.
- [x] **6.9** `AddContentInfrastructure` registers the publisher only when `Messaging:Enabled` is true. Missing `ConnectionStrings:rabbitmq` in that case throws at startup. Enabled defaults to false so the current Content tests keep passing without a broker.
- [x] **6.10** The publisher does not select rows whose type is outside `WaveformRegistered` and `WaveformRevoked`. The table check already forbids other types.

A crash after confirm and before commit is the at-least-once case. A crash before confirm leaves the row unpublished and the broker without the message. Both are safe.

---

## 7. Recognition consumer

- [x] **7.1** `WaveformInboxConsumer : BackgroundService`, registered only when `Messaging:Enabled` is true. Same connection-string rule as §6.9. Default enabled **false**, so API tests do not open a socket.
- [x] **7.2** Consume queue `shenok.waveforms` with manual acks and prefetch **16**.
- [x] **7.3** Handle one delivery:
  1. Read `Type` (fallback: routing key). Unknown type, empty body, or JSON that does not match the payload → `BasicNack` with `requeue: false` so the dead-letter queue keeps it. Log the event id when one was present. Do not call a use case.
  2. When AMQP `MessageId` is present and it is not the payload `eventId`, dead-letter the same way.
  3. Build the apply request. Run the validator. A failure is poison: dead-letter, do not retry.
  4. `WaveformRegistered` → `ApplyWaveformRegisteredUseCase`. `WaveformRevoked` → `ApplyWaveformRevokedUseCase`.
  5. When the use case returns, `BasicAck`.
  6. `InboxAlreadyProcessedException` is also an ack. The use case already treats it as a return; the consumer acks if it surfaces.
  7. A database exception, `IndexConcurrencyException` after the third attempt, or a broker-side handler fault → `BasicNack` with `requeue: true`.
- [x] **7.4** The consumer creates a scope per message and resolves the use case from that scope. It does not resolve a repository from the root provider.
- [x] **7.5** Stopping the host cancels the consumer. In-flight `SaveChangesAsync` observes the token. A cancelled save is a nack-requeue, not an ack.
- [x] **7.6** Broker disconnected: the consumer retries the connection with backoff, capped at 30 seconds. `POST /internal/decode` does not wait on that loop. `/ready` includes a broker check only when `Messaging:Enabled` is true. When the flag is false, `/ready` is the database check alone.

Payload the consumer accepts, which is the document `OutboxMessage` already writes:

```json
{
  "eventId": "3f1c0c2e-7b1a-4e0a-9c2d-6a8b0d4e1f77",
  "occurredOn": "2026-11-09T10:15:30Z",
  "waveformId": "8a1d9b2c-4e5f-4a6b-8c7d-0e1f2a3b4c5d",
  "waveformCode": 42,
  "layoutVersion": 1,
  "targetType": "Page",
  "targetId": "11111111-1111-1111-1111-111111111111"
}
```

`targetType` `Voice` is the other legal value. Property names are camelCase because the producer used `JsonSerializerDefaults.Web`.

---

## 8. API

Follow `EngagementHost`. Recognition has no public route.

- [x] **8.1** `RecognitionHost.RequireApiKey`. A blank `InternalAuth:ApiKey` throws before listen.
- [x] **8.2** `RecognitionHost.AddServices(services, configuration, includeInfrastructure)`. Always `AddRecognitionApplication` and `AddShenokApi(applicationAssembly)` (the default `requireInternalApiKey: true`). Infrastructure, the db health check, and the consumer only when `includeInfrastructure` is true.
- [x] **8.3** `RecognitionHost.Map`. `UseShenokApi`, controllers, `/health` with the predicate that excludes the `ready` tag, `/ready` with that tag. `InternalApiKeyMiddleware` already skips `/health`, `/ready`, and `/swagger`. Do not add a second bypass.
- [x] **8.4** `Program.cs` calls `RequireApiKey`, `AddServices(..., includeInfrastructure: true)`, and `Map`. Nothing else.
- [x] **8.5** `DecodeController`, `[ApiController]`, `[InternalService]`, `[Route("/internal/decode")]`.
  - `[HttpPost]`
  - `[RequestSizeLimit(8 * 1024 * 1024)]`
  - Reads the raw body only when `Content-Type` is `image/jpeg` or `image/png`.
  - Builds `DecodeWaveformRequest` and calls `DecodeWaveformUseCase`.
  - `200` with the response record. The shared JSON options are camelCase, so the body is `waveformId`, `targetType`, `targetId`.
- [x] **8.6** Oversize body: the request-size limit answers **413**. Empty body and a wrong content type: the validation filter answers **400** with the shared problem shape. A miss: **404** detail `No waveform matched.`
- [x] **8.7** `appsettings.json`: `InternalAuth:ApiKey` empty in source, `Database:MigrateOnStartup` true, `Messaging:Enabled` false, `ConnectionStrings:recognition` and `ConnectionStrings:rabbitmq` empty. Development settings supply local values and are not committed with a real password. The key comes from configuration, never from a literal in the controller.
- [x] **8.8** No `X-User-Id` requirement. A header that is present is not read.

`[InternalService]` is `Shenok.Back.Api.Shared.Security.InternalServiceAttribute`. The path does not grant internal authority. The filter sets it after the API key is accepted.

---

## 9. Tests

### 9.1 Domain (no database)

`WaveformIndexEntry`:

- [x] **9.1** `Register` then `ApplyRevoked` with a later timestamp ends `Revoked` and `IsActive` is false. A second revoke with the same event id is `Unchanged`. The stored layout stays.
- [x] **9.2** `RevokeFirst`, then `ApplyRegistered` with an **older** timestamp, is `IgnoredStale` and stays `Revoked`. A later layout on that fact is not stored.
- [x] **9.3** `RevokeFirst`, then `ApplyRegistered` with a **newer** timestamp and a different waveform id, is `IgnoredConflict` and stays `Revoked`.
- [x] **9.4** `Register`, then `ApplyRegistered` with a newer timestamp and a different target, is `IgnoredConflict`. Code, target, status, and layout stay.
- [x] **9.5** `Register`, then `ApplyRegistered` with the same waveform id, the same target, and a newer timestamp, is `Applied` and moves `SourceEventId`. When that fact carries layout 2, the row stores layout 2.
- [x] **9.6** Equal `occurredOn`, register stored, revoke incoming with a different event id: status becomes `Revoked`. Waveform id, target, and layout stay.
- [x] **9.7** `WaveformCode.From(0)`, `From(-1)`, and `From((1L << 40))` throw `InvalidWaveformCodeException`. `From((1L << 40) - 1)` succeeds.
- [x] **9.8** `WaveformId.From(Guid.Empty)` throws `ArgumentException`.
- [x] **9.8a** A newer `ApplyRegistered` with the stored event id is `Unchanged`. `SourceOccurredOn` and `LayoutVersion` stay.
- [x] **9.8b** `WaveformMessageType` names are `WaveformRegistered` and `WaveformRevoked`.

### 9.2 Application (in-memory fakes)

- [x] **9.9** Decoder failure throws `NotFoundException` with detail `No waveform matched.` The index repository’s get method is not required to return a row. Assert it was not asked to add one.
- [x] **9.10** Decoder success and an active row return that `waveformId`, `targetType`, and `targetId`.
- [x] **9.11** Decoder success and a revoked row (`FindAsync` returns the tombstone) throw the same not-found. The tracking `GetAsync` is not called. A recording logger asserts the structured `Reason` (`revoked`, `unknown_code`, or `decode_failed`) and, for a decoder failure, the stable detail word. A reason outside those four words is absent from the log. The sentence around the words stays unchecked. There is no `IDecodeLog` port.
- [x] **9.12** Decoder success and no row throw the same not-found.
- [x] **9.13** Validator rejects a null image, a zero-length image, an image of `8 * 1024 * 1024 + 1` bytes, `image/gif`, and `image/jpeg; charset=binary`.
- [x] **9.14** Apply register on an empty index adds one active entry and one inbox row, and saves once.
- [x] **9.15** Apply the same event id twice. The second call does not call `AddAsync` on the index and does not save.
- [x] **9.16** Apply revoke after register. Active-get returns null. A second delivery of the revoke does not add a second entry.
- [x] **9.17** Apply revoke first, then an older register. The stored status stays `Revoked`.
- [x] **9.18** `InboxAlreadyProcessedException` from save is swallowed as a completed apply.
- [x] **9.19** `IndexConcurrencyException` is retried. The third failure propagates.

### 9.3 Infrastructure

Postgres fixture follows `InfrastructureFixture` in the Content infrastructure tests: Testcontainers when Docker is running, otherwise `RECOGNITION_TEST_POSTGRES` as an admin connection string. Skip with a clear message when neither is available. Do not point the tests at the development database.

- [x] **9.20** Two adds of the same code: the second save is a primary-key violation, and exactly one row exists.
- [x] **9.21** Two adds of the same event id: the second save throws `InboxAlreadyProcessedException`, and exactly one inbox row exists.
- [x] **9.22** `ApplyRegistered` then `ApplyRevoked` through the real use cases and the real context: `GetActiveAsync` returns null, and the table still has one row for that code.
- [x] **9.23** Replay the registered event id. Inbox count stays 1. Index count stays 1.
- [x] **9.24** `xmin`: two tracked loads, the first save wins, the second save throws `IndexConcurrencyException`. The same loss through `ApplyWaveformRevokedUseCase`, on the context that still tracks the stale row, reloads and commits the later revoke. One index row remains.

Image tests, no database:

- [x] **9.25** `WaveformCodec.Encode(42)`, render at 8 px/module, decode. The code is 42.
- [x] **9.26** The same card with decorative mid-gray strokes behind the bars. The code is still 42.
- [x] **9.27** Render, then paint one bar to a neighboring level. Decode still returns the code.
- [x] **9.28** Render, then paint every other bar white (12 bars). Decode is `Failure("codec_failed")`. This is the same budget the codec tests already refuse.
- [x] **9.29** A mild perspective: write the card into a larger bitmap by sampling `LayoutV1Geometry` through a fixed homography (a trapezoid, not the identity), then decode. The code matches. The warp matrix lives in the test, so the test is not calling the decoder to draw its own input.
- [x] **9.30** A blank white PNG is `anchor_not_found`. A 32×32 PNG is `dimensions`. A PNG header whose width is above 4096, with no pixel data, is `dimensions`.

RabbitMQ, when Docker is running (`Testcontainers.RabbitMq` `4.16.0`). When Docker is absent, this one test skips. The Postgres tests above still run.

- [x] **9.31** Publish one registered payload and one revoked payload for the same code through `RabbitMqWaveformEventPublisher` (or a tiny test host that runs `WaveformInboxConsumer` against the container). After both are acked, `GetActiveAsync` is null and one index row remains. Publish the registered payload again. The index count stays 1.

### 9.4 Content publisher tests

Add to the existing Content infrastructure test project. Fake `IWaveformEventPublisher`. No broker.

- [x] **9.32** Two unpublished waveform rows. One publisher pass publishes each payload once, in `occurred_on` order, and both `PublishedOn` values are set.
- [x] **9.33** A second pass publishes nothing.
- [x] **9.34** The fake throws on the first message. That row stays unpublished. The transaction does not mark it published.
- [x] **9.35** `Messaging:Enabled` false: `AddContentInfrastructure` does not register `OutboxPublisher`.

### 9.5 API

In-memory host, the same approach as `EngagementApiFixture`: `WebApplication.CreateBuilder`, then `RecognitionHost.AddServices(..., includeInfrastructure: false)`, a fake decoder, and an in-memory index. No Postgres and no RabbitMQ.

- [x] **9.36** Missing `X-Internal-Key` is 401. `/health` without the key is 200.
- [x] **9.37** JPEG bytes and an active fake row: 200 and the three camelCase fields. No `waveformCode` property.
- [x] **9.38** The fake decoder returns failure: 404 and detail `No waveform matched.`
- [x] **9.39** Active-get returns null: the same 404.
- [x] **9.40** `image/gif` is 400. A body of 8 MB + 1 is 413.
- [x] **9.41** Neither `Shenok.Back.RecognitionService.Api` nor `Shenok.Back.RecognitionService.Infrastructure` references an assembly whose name starts with `Akka`.

---

## 10. Aspire / hosting

Wired in [AppHost.cs](Shenok.Back/src/AppHost/Shenok.Back.AppHost/AppHost.cs). This service does not reference Aspire. The test hosts do not copy `Messaging__Enabled=true`.

- [x] A Postgres database named `recognition`. `ConnectionStrings:recognition` flows from the AppHost. `Database:MigrateOnStartup` true on the local process.
- [x] A RabbitMQ resource. `ConnectionStrings:rabbitmq` on Content and on Recognition. `Messaging:Enabled` true on both, set by the AppHost. `appsettings.json` stays false.
- [x] Content’s container image includes FFmpeg. Recognition’s process includes neither FFmpeg nor OpenCV. ImageSharp is a managed library.
- [x] The Gateway resource sets `Gateway:RecognitionBaseUrl` to this service and `Gateway:AllowFixtureDecoder` false. There is no `Recognition:Mode` key.

---

## 11. Suggested implementation sequence

1. §1 references, delete the template types, domain types, §9.1.
2. §3 use cases and fakes, §9.2. Decoder is a fake here.
3. §5 schema, repositories, migration, §9.20–§9.24.
4. §4 geometry, renderer, decoder, §9.25–§9.30.
5. §6 publisher and §9.32–§9.35. Content’s existing suite stays green with `Messaging:Enabled` false.
6. §7 consumer and §9.31.
7. §8 host and §9.36–§9.41.
8. §10 is wired in the AppHost. Do not add a second host.

Domain rules are locked before ImageSharp work so a camera bug cannot hide an index bug.

---

## 12. Out of scope for this plan

- Playback, unlock, follow, `promptFollow`, play count, and subscriber count. Content’s counter routes apply the ledger. This service does not call them.
- Page metadata, voice titles, and resolving a Page target to the first voice. The Gateway does that after a hit.
- Any change to `ScanWaveformUseCase` or the public scan JSON. The AppHost points the Gateway at this service with `Gateway:RecognitionBaseUrl`.
- A fuzzy match, a “closest waveform”, or a confidence score.
- Rewriting `Shenok.Back.WaveformCodec`, including its Reed-Solomon, its bar count, or its public method names.
- Renaming `DomainEvent.OccuredOn`.
- MassTransit, Kafka, OpenCV, a shared messaging project, and a second read-model database.
- Akka actors, cluster sharding, `EventStream`, and `DistributedPubSub` for this flow. Content’s packaging actor stays.
- Auto-follow, a public catalog, recommendations, notifications, and Kubernetes.
- Storing the scan image, or logging it.

---

## 13. Quick reference

```text
Shenok.Back.RecognitionService.Api
  POST /internal/decode
  X-Internal-Key, raw image/jpeg or image/png, 1 byte .. 8 MB
  └── Shenok.Back.RecognitionService.Application
        DecodeWaveformUseCase
        ApplyWaveformRegisteredUseCase
        ApplyWaveformRevokedUseCase
        IWaveformDecoder
        └── Shenok.Back.RecognitionService.Domain
              WaveformIndexEntry   status Active | Revoked, keyed by WaveformCode
              WaveformFact         one validated bus fact; the only argument to register and apply
              IWaveformIndexRepository
              IInbox               WaveformMessageType, not a free string
        └── Shenok.Back.RecognitionService.Infrastructure
              ImageSharpWaveformDecoder + LayoutV1Geometry
              WaveformCodec.TryDecode
              waveform_index + inbox_messages
              WaveformInboxConsumer

Content Infrastructure
  outbox_messages          written with the mapping
  RabbitMqWaveformEventPublisher  sets PublishedOn after a broker confirm
  RabbitMQ shenok.waveforms

Gateway
  HttpScanDecoder          posts the image, maps a miss to null
  ScanWaveformUseCase      unchanged
```

| Call | Result |
| :--- | :--- |
| `POST /internal/decode` hit | `200` `{ waveformId, targetType, targetId }` |
| Decode failure, unknown code, or revoked code | `404` detail `No waveform matched.` |
| Bad content type or empty body | `400` problem details |
| Body over 8 MB | `413` |
| Missing `X-Internal-Key` | `401` |

The next plan after this one is phase 6: idempotent `SubscriberCount` and `PlayCount` on the Content counter rows. That work does not read the waveform index.
