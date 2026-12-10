# Infrastructure layer implementation
_Exported on 11/8/2026 at 23:30:07 GMT+3:30 from Cursor (3.27.22)_

---

**User**

 let's move on to the infrastructure layer of the engagement service. start implementing this layer with follow @doingphases.mdc and @corerules.mdc exactly. use graphify and rtk for reduce token usage and choose compitable sub-skills of akka-net skill for coding clean, safe, readable, maintanable, and good. after doing your jobs, give me detailed info about what things you did.
NOTE: Use as few technologies as possible in this layer—without compromising the application's requirements—to keep it lightweight. I will be using PostgreSQL as the database; please configure the connection string to match the other services.
NOTE 2: skip rtk. doesnt installed

---

**Cursor**

I'll start by mapping the engagement service and how the other services set up infrastructure, then implement this layer to match that pattern. Skipping `rtk` as requested.

The plan marks infrastructure as the next slice. I’ll read that section and the application ports so the implementation matches what the use cases already expect.

Infrastructure is the open slice in the plan, and an `InitialEngagement` migration is already on disk. I’ll compare that migration with Content’s persistence setup and the engagement ports before writing anything.

The engagement plan keeps this service on PostgreSQL: primary keys and `xmin` are the single writer, and Akka stays out. An `InitialEngagement` migration is already present, so I’ll build the context, repositories, and conflict handling to match it, then verify the model does not drift.

The engagement infrastructure layer is in place. It persists the four aggregates in PostgreSQL, and the model matches the `InitialEngagement` migration that was already on disk.

Graphify rejected both queries with a classification error, so the structure came from the engagement plan and from the Content and Identity persistence code. `rtk` was not used.

## What this layer does

`AddEngagementInfrastructure` registers one Npgsql `EngagementDbContext`, the four repositories, a no-op `IContentCounters`, and an in-process domain-event dispatcher. The context is the unit of work. Synchronous `SaveChanges` throws. Callers use `SaveChangesAsync`.

The connection string matches Identity and Content, with the database name `engagement`:

`Host=localhost;Port=5432;Database=engagement;Username=postgres;Password=postgres`

It is `ConnectionStrings:engagement` in the Engagement API `appsettings.json`. `Database:MigrateOnStartup` defaults to **true**. `EngagementDatabase.MigrateAsync` skips `MigrateAsync` when that flag is false. The API host does not call this yet. That wiring is the API slice.

## Why it is shaped this way

Akka stays out of this service. I read the Akka best-practices skill for that decision. `EventStream` only reaches actors in one process, and `DistributedPubSub` needs a cluster this product does not have. A lost scan or a stale `xmin` is a database conflict the use case reloads. It is not a supervision restart. The single writer is Postgres: the primary keys plus `xmin` on the three rows that change after insert.

The other skills that apply here are EF Core, a narrow slice of the database-performance guidance, dependency-injection registration, and Testcontainers.

- Queries are `NoTracking` by default. Gets that lead to an update use `AsTracking`, because `xmin` is a shadow value and only the change tracker keeps the original token.
- There is no generic repository and no second read model. The domain already has four specific repository interfaces, and the reads are one row or one `IN` list capped at 500 by the application layer.
- Registration is one `AddEngagementInfrastructure` extension. Repositories are scoped. The no-op counter is a singleton because it holds nothing.
- Npgsql 10 no longer has `UseXminAsConcurrencyToken`. The provider now treats a `uint` concurrency token generated on add or update as the system column `xmin`. That is the shape already stored in `InitialEngagement`. `dotnet ef migrations has-pending-model-changes` reported no model drift, so no second migration was added.

I did not add an EF execution-strategy retry. The use cases already retry twice for a lost insert or a lost `xmin`. A provider retry would run inside `SaveChangesAsync` and hide the exception those use cases catch.

I also did not add a separate migration process. The EF skill prefers that for Aspire. This solution migrates from the host behind `Database:MigrateOnStartup`, and Aspire for Engagement is a later slice.

## Files

Created under `Shenok.Back.EngagementService.Infrastructure`:

| Area | Types |
|---|---|
| Composition | `DependencyInjection.AddEngagementInfrastructure` |
| Database | `EngagementDbContext`, `EngagementDbContextFactory`, `EngagementDatabase` |
| Mapping | One configuration per aggregate. Composite keys are `(user_id, page_id)` and `(user_id, voice_id)`. `Id` on those two is ignored and rebuilt from the columns. `scan_id` and `play_session_id` are `varchar(64)`. |
| Repositories | The four domain interfaces |
| Failures | Unique violations become `EngagementInsertConflictException` with the Postgres constraint name (`pk_scan_receipts`, `pk_user_page_relationships`, `pk_listening_records`, `pk_play_sessions`). An `xmin` miss becomes `EngagementConcurrencyException`. Neither is turned into `ConflictException`. |
| Events | `DomainEventDispatcherInterceptor` snapshots events before the save and dispatches after a successful commit from a new scope. `GetServices<IDomainEventHandler<T>>` runs each handler. Events are cleared only after the handlers return. A failed save drops the pending list and does not dispatch. There is no outbox. |
| Counters | `NoOpContentCounters` returns `Task.CompletedTask` |

The scaffold `Class1.cs` was already gone from disk. It stays gone now that the context exists.

Also changed: the infrastructure csproj (Application and Domain references, EF Core 10.0.14, Npgsql EF 10.0.3), `appsettings.json`, and `Shenok.Back.slnx` (the new test project).

## The two contracts the use cases depend on

A failed `SaveChangesAsync` detaches every `Added`, `Modified`, and `Deleted` entry before throwing. The next repository get materializes the committed row. If it returned the instance this attempt had already mutated, `Follow`, `Unlock`, `ReportProgress`, and `AcceptFirstReport` would return false and the retry would drop the write.

`PageUnlocked`, `PageFollowed`, `PageUnfollowed`, `VoicePlayed`, and `VoiceCompleted` are dispatched in process. No handlers are registered in production, so dispatch is a no-op and the events are then cleared. A handler that throws leaves the events on the aggregate and fails the call after the row has already committed.

## Verification

Infrastructure project: build succeeded, 0 warnings.

`dotnet ef migrations has-pending-model-changes`: no model changes since `InitialEngagement`.

`Shenok.Back.EngagementService.Infrastructure.Tests`: **7 passed, 0 failed**. They run on Testcontainers (`postgres:16-alpine`) when Docker is up, and otherwise on a throwaway database on the local server (`ENGAGEMENT_TEST_POSTGRES`, then `CONTENT_TEST_POSTGRES`, then `Host=127.0.0.1;Port=5432;Username=postgres;Password=postgres`).

The Postgres facts cover:

- Two `RegisterScan` calls with the same `scanId` leave one receipt and one relationship, and `UnlockedAt` does not move. `PageUnlockedDomainEvent` is delivered once.
- A lost `scan_id` insert reloads the winner and a later insert in that same context still commits.
- A lost `xmin` update reloads the committed row, and a follow-up `Unfollow` on that reloaded instance commits.
- `Database:MigrateOnStartup=false` does not create `scan_receipts`.
- Synchronous `SaveChanges` throws.

Slopwatch is not installed in this repo, so that check was not run. The diff has no skipped tests, empty catches, warning suppressions, or delays.

## Left for the API slice

`Program.cs` is still the controller template. It does not call `AddEngagementApplication`, `AddEngagementInfrastructure`, or `EngagementDatabase.MigrateAsync`. Until it does, the process will not open the `engagement` database.

