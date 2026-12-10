# Domain layer implementation steps
_Exported on 11/9/2026 at 14:56:42 GMT+3:30 from Cursor (3.29.9)_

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

---

**User**

Based on the tests you’ve run, are there any improvements that could help make the code cleaner, better, more secure, more reliable, and more extensible? you can choose compitable .net sub-skills for doing best. 

---

**Cursor**

I’ll review the domain types and tests against the coding standards that apply here, and only call out changes that would actually make this projection safer or easier to extend.

The 18 passing tests lock the rules they name. They do not lock three behaviors that will matter as soon as the apply use case starts calling this type. Those are the changes worth making. The rest of the domain is already in good shape for this slice.

I checked this against the nullable, API-design, and type-design skills, and against the plan’s own constraints.

## 1. A repeated event id can still move the row

`ApplyRevoked` treats the same event id as `Unchanged` once the timestamp is not older. `ApplyRegistered` does that only when the timestamp is also equal. A newer timestamp with the same event id falls through and overwrites `SourceOccurredOn`.

```112:130:Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Domain/Aggregates/WaveformIndex/WaveformIndexEntry.cs
        if (occurredOn < SourceOccurredOn)
            return IndexApplyResult.IgnoredStale;

        if (occurredOn == SourceOccurredOn && eventId == SourceEventId)
            return IndexApplyResult.Unchanged;

        if (Status == WaveformIndexStatus.Revoked)
            return IndexApplyResult.IgnoredConflict;

        if (!SameIdentity(waveformId, targetType, targetId))
            return IndexApplyResult.IgnoredConflict;

        // Equal timestamps do not refresh the row. Only a strictly newer register of the same identity does.
        if (occurredOn == SourceOccurredOn)
            return IndexApplyResult.Unchanged;

        SourceOccurredOn = occurredOn;
        SourceEventId = eventId;
        return IndexApplyResult.Applied;
```

The inbox is supposed to stop a second delivery before `ApplyRegistered` runs. That protection does not exist yet, and the domain method is public. One timestamp normalization difference on a replay would move the clock that every later stale check uses.

Make the register path match the revoke path: after the “strictly older” check, the same event id returns `Unchanged`. Add a test that passes a later timestamp and the stored event id, and asserts the source timestamp stays put.

## 2. An applied register drops a newer layout version

`Register` stores layout 2, and that test passes. Nothing calls `ApplyRegistered` with a different layout on an otherwise legal update. On `Applied`, only the source timestamp and event id change. `LayoutVersion` stays at whatever the first fact wrote.

The plan’s reason for accepting versions above 1 is that a future layout must still be stored. A later register of the same waveform and target, with layout 2, currently keeps layout 1. When that decoder exists, the index will describe the old card.

On the `Applied` branch of `ApplyRegistered`, also assign `LayoutVersion` from the incoming fact. Leave it untouched for `IgnoredStale`, `IgnoredConflict`, and `Unchanged`, and leave it untouched in `ApplyRevoked` (that method already promises not to replace the stored target). Add one test: active row at layout 1, newer register, same waveform and target, layout 2, result `Applied`, stored layout 2.

## 3. Seven look-alike parameters will get swapped

`Register`, `RevokeFirst`, `ApplyRegistered`, and `ApplyRevoked` all take the same seven arguments. Two of them are `Guid` (`targetId`, `eventId`) and two are `int`-sized values sitting next to other scalars. The tests always pass them in the right order, so a swap still compiles and still passes.

This assembly is not published yet. The API-design rule is to get the signature right before anything is compiled against it. A private readonly record, something like `WaveformFact`, with one `EnsureValid()` method, gives every factory and apply method a single argument. Named construction at the use-case boundary makes a swapped guid a compile error. It also removes the `LayoutRevision` alias: the fact can call `LayoutVersion.From` outside the entry class, where the `int` property hides that type.

Keep the entry’s public state as it is, including `int LayoutVersion`, so the EF mapping planned for the next slice stays a plain integer column.

## Smaller cleanups

`IndexApplyOutcome` has two `<summary>` blocks. Documentation tools keep the first and drop the note that zero is unused so `default(IndexApplyResult)` is not `Applied`. Merge them into one summary.

`EnsureFact` calls `LayoutRevision.From` and discards it, then `Create` calls it again. One call is enough once the fact object owns validation.

`Enum.IsDefined` is the right check for `(WaveformTargetType)99`, and that case is tested. A `switch` that lists `Page` and `Voice` does the same job without the reflection lookup, and adding a third target becomes a compiler error at this guard.

`IInbox.AddAsync` takes a free `string messageType`. The database check will only allow `WaveformRegistered` and `WaveformRevoked`. An enum with those two names, whose `ToString()` is the column value, moves that constraint to the compiler. Do this before the consumer is written. Adding an enum member later is a deliberate wire change, which is what you want for a bus contract.

`Code` and `WaveformId` use `null!` because the private parameterless constructor exists for EF and does not assign them. The nullable skill treats `!` as an escape hatch. This one matches `WaveformMapping` and is a real ORM invariant, so leave it. Initialize those two properties inside that private constructor only if you want the compiler to drop the `!`; do not give them fake empty values, or a broken materialization will look like a valid row.

## What the tests already cover well

Stale versus conflict, revoke winning on an equal timestamp, a tombstone surviving a newer register, a second revoke with the same event id, the 40-bit code window, empty waveform ids, non-UTC timestamps, and a fact applied to the wrong code are all pinned. The UTC guard is the right reliability control: `DateTime` compares ticks and ignores `Kind`. Keep `DateTime` here. The outbox and Npgsql `timestamptz` already use it; `DateTimeOffset` would be a different wire type.

## Leave these alone

Value objects stay class records with a private parameterless constructor. A `readonly record struct` is the better shape in the type-design skill, and it is the wrong shape for this solution because EF already materializes every other id the way `PageId` is written.

Do not make the entry an `AggregateRoot`, do not throw on stale or conflict results, and do not move `WaveformCode` into the shared kernel. This layer has no auth and no image bytes. The security boundary is the next slices: the internal API key, the 8 MB body limit, and never logging the image.

---

**User**

apply the improvements and tell me what changed. after that, update @RecognitionPlan.md 

---

**Cursor**

The tests left three holes: a repeated event id can still move a register, an applied register keeps the old layout, and the seven-parameter methods are easy to transpose. I’ll close those, then record the new rules in the plan.

The public methods will take one validated fact, a repeated event id will no longer move a register, and an applied register will keep the layout that arrived with that fact.

The domain tests passed, including the new layout and replay cases. I’ll record those rules in the plan so the later slices follow the same contract.

The domain rules that the tests left open are now enforced, and `RecognitionPlan.md` matches the code. The domain test project builds with warnings as errors: **21 passed**, 0 failed.

## What changed

**One fact, one argument.** `Register`, `RevokeFirst`, `ApplyRegistered`, and `ApplyRevoked` now take a `WaveformFact`. `WaveformFact.Create` is the only constructor. It rejects a null code, a null waveform id, a target other than `Page` or `Voice`, an empty target id, a layout below 1, a non-UTC timestamp, and an empty event id. The target check is a `switch`, so it no longer uses `Enum.IsDefined`. The type is a class: a struct’s default value would skip `Create` and look like an empty code. The target id and the event id can no longer be swapped at the call site.

**A repeated event id does not move a register.** After the “strictly older” check, the same event id returns `Unchanged` on both apply methods. A newer timestamp with the stored event id leaves `SourceOccurredOn` and `LayoutVersion` where they are. An older timestamp with that event id is still `IgnoredStale`.

**An applied register keeps the layout that arrived with it.** On `Applied`, `ApplyRegistered` now writes `SourceOccurredOn`, `SourceEventId`, and `LayoutVersion`. Waveform id and target stay. `ApplyRevoked`, `IgnoredStale`, `IgnoredConflict`, and `Unchanged` do not change the stored layout.

**The inbox port no longer takes a free string.** `IInbox.AddAsync` takes `WaveformMessageType`, whose names are `WaveformRegistered` and `WaveformRevoked`. Those are the values the future `ck_inbox_messages_type` check allows. Content’s publisher still forwards the outbox string; Recognition maps it onto this enum at the use case.

**Docs.** The two `<summary>` blocks on `IndexApplyOutcome` are one summary. Zero stays unused, so `default(IndexApplyResult)` is not `Applied`.

## Plan

Section 2 is marked done and now describes `WaveformFact`, the check order, the layout refresh, and `WaveformMessageType`. The apply use-case sequence builds one fact after UTC normalization and passes that enum into the inbox. Domain tests 9.1–9.8 record the layout and replay behavior, with 9.8a and 9.8b for the new cases. The persistence check in §5.10 stores the enum name.

