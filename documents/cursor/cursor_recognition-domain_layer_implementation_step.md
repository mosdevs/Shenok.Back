# Domain layer implementation steps
_Exported on 11/9/2026 at 14:39:55 GMT+3:30 from Cursor (3.29.9)_

---

**User**

read @RecognitionPlan.md . I want to implement steps from 0 to end of the domain layer for this service. You will likely also need to work on the 'shared' project—making some changes and adding files. Go ahead and do that. Follow @corerules.mdc @doingphases.mdc Once you’re done, please provide me with a report on the work you’ve carried out. I intend to use this report as a document for those who will be maintaining and developing the code in the future.
NOTE: you can use .net-skills for better coding

---

**Cursor**

I'll start by reading the recognition plan and the project rules, then map the domain-layer work before changing any code.

The plan stops at the domain layer: foundation, index types, and domain tests. I’ll match the existing identifier and exception style in SharedKernel and Content before writing anything.

The domain layer is a projection, not an aggregate: Content owns the mapping, and Recognition only stores the index. SharedKernel already has `DomainException`, so I’ll add the Recognition types and domain tests in that shape and leave the kernel as it is.

The layout-version lookup in the factory was qualified against the wrong namespace. I’ll point it at the type in this folder.

The entry’s `LayoutVersion` property hides the value-object type. A file alias keeps the call sites readable.

The Recognition domain layer is in place. It is the waveform index projection only: identifiers, the entry and its apply rules, the two repository ports, and the domain tests. `Shenok.Back.SharedKernel` is referenced and was left unchanged.

## What this slice is

Recognition remembers which waveform code is currently active, and what it points at. Content still owns the mapping. A scan later asks this index; it does not ask Content. The entry raises no domain events and does not use `AggregateRoot<TId>`. `DomainException` is the only kernel type it needs.

The bus, the decoder, EF, and `POST /internal/decode` are the next slices. Those projects still have their templates.

## Shared kernel

I read `Shenok.Back.SharedKernel` before adding files. It already contains `DomainException`, `AggregateRoot<TId>`, and `DomainEvent`. This projection uses `DomainException` only.

No new shared types were added. The plan keeps Recognition’s `WaveformCode` and `WaveformId` as local records, in the same shape as Content’s `PageId`: private constructor, `From`, `ToString`, and a private parameterless constructor so EF can materialize them later. A shared contracts project would couple the two services, and the plan forbids that. The kernel spelling `OccuredOn` is untouched. The outbox JSON already stores that instant as `occurredOn`.

The domain project now references `Shenok.Back.SharedKernel` and nothing else. No EF, ASP.NET, ImageSharp, RabbitMQ, or Akka.

## Types

All of these live under `Shenok.Back.RecognitionService.Domain`.

| Type | Role |
| :--- | :--- |
| `WaveformCode` | `long` in `1 .. (1L << 40) - 1`. `From` throws `InvalidWaveformCodeException` outside that window. `MaxValue` is `1099511627775`, the same window as Content and the future `ck_waveform_index_code` check. |
| `WaveformId` | `Guid`. `From(Guid.Empty)` throws `ArgumentException`. `New()` is for tests. |
| `WaveformTargetType` | `Page`, `Voice`. |
| `WaveformIndexStatus` | `Active`, `Revoked`. A revoked row is a tombstone. |
| `LayoutVersion` | `From` rejects `< 1` with `InvalidLayoutVersionException`. Version 1 is what the decoder will emit. Version 2 and later are legal index values, so a future layout is kept. Content’s `LayoutVersion` still allows only version 1. These are different types on purpose. |
| `WaveformIndexEntry` | One row per code. Mutable class, private setters, factories and apply methods. |
| `IndexApplyResult` | Readonly record struct: `Applied`, `Unchanged`, `IgnoredStale`, `IgnoredConflict`. |
| `IWaveformIndexRepository` | `GetActiveAsync` (missing or revoked → null), `GetAsync` (either status, for update), `AddAsync`. |
| `IInbox` | `ExistsAsync`, `AddAsync(eventId, messageType, receivedOn)`. The inbox does not store the payload. |

`IndexApplyOutcome` starts at 1. `default(IndexApplyResult)` is therefore not `Applied`.

The entry’s state is `Code`, `WaveformId`, `TargetType`, `TargetId`, `LayoutVersion` (plain `int`), `Status`, `SourceOccurredOn`, `SourceEventId`. There is no user id, title, bar height, or image. `IsActive` is `Status == Active`.

`LayoutVersion` is both the value-object type and the `int` property. Inside the entry, the property hides the type, so the file calls the type through the alias `LayoutRevision`.

`Code` and `WaveformId` use `= null!` because the private parameterless constructor exists for EF and does not assign them. That matches `WaveformMapping`. Application code uses `Register` and `RevokeFirst`.

## How a fact is accepted

The row’s clock is the event’s `occurredOn`. The methods do not call `DateTime.UtcNow`. `DateTime` compares ticks and ignores `Kind`, so a local value can compare equal to a UTC value that is a different instant. Any timestamp whose kind is not UTC is rejected with `ArgumentException` before the comparison. The apply use case must convert `Unspecified` and `Local` to UTC first, the same way `OutboxMessage` already normalizes the outbound value.

Invalid facts throw. A stale event, a duplicate event, and a conflicting register do not. Those three have to be recorded in the inbox; throwing would nack a message that can never succeed.

`Register` creates an active row. `RevokeFirst` creates a revoked row when the revoke arrives before its register. Both reject an empty event id, an undefined target type, an empty target id, and a layout version below 1.

`ApplyRegistered` and `ApplyRevoked` are for a row that already exists. They also reject a fact whose code is not this row’s code.

`ApplyRegistered`, after validation:

1. `occurredOn` strictly older than `SourceOccurredOn` → `IgnoredStale`.
2. Same instant and same event id → `Unchanged`.
3. Stored status `Revoked` → `IgnoredConflict`. A later or equal register does not clear a tombstone.
4. Different waveform id or different target → `IgnoredConflict`.
5. Same waveform id and same target, same instant, different event id → `Unchanged`. The row already describes that registration. The source event id stays. The inbox still records the other event id.
6. Same identity and a strictly newer instant → `Applied`. Only `SourceOccurredOn` and `SourceEventId` change.

`ApplyRevoked`:

1. Strictly older → `IgnoredStale`, including when the event id matches.
2. Same event id → `Unchanged`.
3. Otherwise → `Applied`. Status becomes `Revoked`. `SourceOccurredOn` and `SourceEventId` move. `WaveformId`, target, and layout version stay. This includes a newer revoke of a row that is already revoked, and an equal timestamp with a different event id. Equal timestamps: revoke wins.

## What the next layers must keep

- A scan calls `GetActiveAsync`. A missing row and a revoked row are the same miss. `GetAsync` is the apply path and is the one that will be tracked.
- The apply use case adds the inbox row even when the result is `IgnoredStale` or `IgnoredConflict`, then calls `SaveChangesAsync` once.
- `InvalidWaveformCodeException`, `InvalidLayoutVersionException`, `InvalidWaveformTargetException`, and `ArgumentException` from an empty id are poison. They are not retry signals. The consumer’s validator is the first guard; the domain is the second.
- The inbox message type strings are `WaveformRegistered` and `WaveformRevoked`. They are not domain constants yet. Put them next to the consumer so the check constraint and the publisher share one spelling.
- `xmin` stays a shadow property in the EF configuration, as Engagement does. It does not belong on this type.
- Recognition must not reference Content. Copy the JSON field names; do not share the CLR types.

## Files

**Created**

- `src/Services/Recognition/Shenok.Back.RecognitionService.Domain/Aggregates/WaveformIndex/` — `WaveformCode`, `WaveformId`, `WaveformTargetType`, `WaveformIndexStatus`, `LayoutVersion`, `IndexApplyResult`, `WaveformIndexEntry`
- `.../Exceptions/RecognitionExceptions.cs`
- `.../Repositories/IWaveformIndexRepository.cs`
- `.../Repositories/IInbox.cs`
- `tests/Recognition/Shenok.Back.RecognitionService.Domain.Tests/` — project plus `WaveformIndexEntryTests` and `WaveformIndexValueTests`

**Modified**

- `Shenok.Back.RecognitionService.Domain.csproj` — reference to `Shenok.Back.SharedKernel`. The empty `Services` folder is gone; this phase has no domain service.
- `Shenok.Back.slnx` — domain test project under `/tests/Recognition/`.

**Deleted**

- `Shenok.Back.RecognitionService.Domain/Class1.cs`

## Verification

`dotnet test` on `Shenok.Back.RecognitionService.Domain.Tests`, with warnings treated as errors:

- Build succeeded, 0 warnings, 0 errors.
- 18 tests passed, 0 failed, 0 skipped.

That covers plan items 9.1–9.8, plus the equal-timestamp tombstone, a second newer revoke, layout versions above 1, a fact applied to the wrong code, a non-UTC timestamp, and `default(IndexApplyResult)`.

Slopwatch is not installed in this repo (no `dotnet-tools.json`, not on `PATH`), so that scan did not run. The diff has no skipped tests, warning suppressions, empty catches, or delays. Test package versions are the ones the plan and the Content domain tests already use; this solution has no central package management.

## Left for the next slice

Application use cases (`DecodeWaveform`, `ApplyWaveformRegistered`, `ApplyWaveformRevoked`), then persistence, the decoder, the Content publisher, the consumer, and the API. Application, Infrastructure, and Api still have their templates. Removing `WeatherForecast` before `RecognitionHost` exists would break the Api project, so that deletion stays with the API slice.

