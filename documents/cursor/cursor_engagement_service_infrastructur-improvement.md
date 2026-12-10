# Engagement service infrastructure
_Exported on 11/8/2026 at 23:54:16 GMT+3:30 from Cursor (3.27.22)_

---

**User**

Check the infrastructure layer of the engagement service and verify whether the necessary tests have been performed. Based on the results of these tests, propose improvements to enhance the code, system performance, safety, cleanliness, readability, maintainability, etc. use most compitable akka-net sub-skills for best suggestions.

---

**Cursor**

I'll review the engagement service infrastructure, check which tests actually cover it, and then use the Akka.NET practices that match this layer to suggest concrete improvements.

The infrastructure layer is persistence, not actors. I'll map how it is wired, then run the existing tests and compare them with the Akka and EF Core practices that actually apply.

Content already has an outbox and broader infrastructure tests. I'll compare that with Engagement and run the Engagement infrastructure tests.

The persistence tests are the check that matters here. I'll run them against PostgreSQL and use that result to judge the gaps.

The Engagement infrastructure tests passed: **7 tests, 0 warnings, about 4 seconds**. They cover the conflict paths the use cases retry on. They do not cover the rest of this layer, and the gap that matters is durable delivery of follow and play side effects.

## What ran

`Shenok.Back.EngagementService.Infrastructure.Tests` against real PostgreSQL (Testcontainers when Docker is up, otherwise a throwaway local database):

| Test | What it locks in |
|---|---|
| `MigrateOnStartup` default and `false` | Startup migration is on unless configuration turns it off, and `false` leaves `scan_receipts` uncreated |
| `Synchronous_save_throws` | `SaveChanges()` cannot bypass the async path |
| Same scan id | One receipt, one unlock timestamp, one `PageUnlockedDomainEvent` |
| Lost scan insert | Unique violation becomes `EngagementInsertConflictException`, the failed attempt is detached, and the winning row reloads |
| Lost `xmin` update | A stale relationship update becomes `EngagementConcurrencyException`, and the next get is the committed row |

The generated migration SQL does **not** create an `xmin` column. Npgsql keeps that as PostgreSQL’s system column, and the relationship test shows optimistic concurrency works.

## What those tests leave open

The other three primary keys (`user_page_relationships`, `listening_records`, `play_sessions`) are mapped in `TryMapName` and untested. `xmin` is also configured on listening records and play sessions, and only the relationship update is tested. A broken play-session token would let two requests both see `AcceptFirstReport()` return true and both count a play.

These behaviors exist in code and have no infrastructure test:

- `PageFollowed`, `PageUnfollowed`, `VoicePlayed`, and `VoiceCompleted` are raised and then dispatched only in memory after commit. Production registers no `IDomainEventHandler<T>`.
- A handler that throws fails the request **after** the row is committed. `ClearDomainEvents()` does not run. The scope then ends, and the domain method will not raise that event again.
- A failed save is not asserted to skip dispatch.
- Repository null checks, an empty voice-id list, and the no-tracking reads are untested.
- Nothing asserts that `IContentCounters` is `NoOpContentCounters`.
- Nothing asserts the four tables, primary-key names, or that `xmin` stayed a system column.
- The database accepts a negative `position` or `resume_position`. The domain rejects those values; the table does not.

## What is already in good shape

`EngagementDbContext` defaults to no tracking, and the write repositories opt in with `AsTracking()`. Reads that must not be saved, such as scan receipts and listening lists, stay `AsNoTracking()`. `ListAsync` is one query, and `GetListeningState` already caps it at 500 voices. The primary keys match the lookups. Repositories are specific, not a generic repository. The fixture reuses one container, creates databases with a checked `eit` + hex name, and refuses to drop anything else.

Akka does not belong inside these repositories. Engagement state is rows, not in-memory actor state. The Content packaging coordinator already states the rule this service should follow: Postgres is the queue, and cluster sharding, routers, and `EventStream` are the wrong tools. `EventStream` would also stay on one process.

## Improvements, in the order I would do them

**1. Add the missing persistence tests before changing behavior.**

One test per insert target, plus an `xmin` conflict for `ListeningRecord` and `PlaySession`. Add the Content-style cases: the handler runs only after another connection can see the row, a failed save does not dispatch, and a handler failure leaves the committed row in place. Assert the schema from `information_schema` and `pg_attribute`: four tables, the primary-key names, and `xmin` with `attnum < 0`. Assert `IContentCounters` resolves to `NoOpContentCounters` and that both methods complete. That locks the phase-3 contract in `IContentCounters`: the port cannot fail, and the use case calls it only after a domain method returned true.

**2. When counters must be able to fail, write the command in the same transaction.**

`IContentCounters` already says phase 6 has to do this before the port can fail. Follow the Content outbox, not an in-process dispatcher. In `SavingChanges`, insert an outbox row for the follow delta or the play. Commit it with the relationship or play session. A later worker claims unpublished rows.

Use the Akka work-distribution pattern that matches this code: `FOR UPDATE SKIP LOCKED`, a small batch, then mark sent or failed. Two API nodes can then run the worker without counting one play twice. If that worker is an actor, copy `VoicePackagingCoordinator`: one local actor, `Context.GetLogger()`, a scope and a new `DbContext` per poll, `SelectAsync` with a small parallelism, and a `CancellationTokenSource` cancelled in `PostStop`. Test that actor with `Akka.Hosting.TestKit` and this same PostgreSQL fixture. Keep the current Testcontainers tests; an in-memory database would not show unique violations or `xmin`.

**3. Until that outbox exists, treat in-process dispatch as best-effort.**

The Engagement dispatcher lets a handler exception escape `SavedChangesAsync`. Content logs that failure and keeps going, because the row is already committed. With no outbox, a thrown handler returns a failure to the client and drops `PageUnlocked` or `VoicePlayed` on the floor. Log the handler name and the event id, then complete the save. Add the test that proves the row remains and the exception does not surface as a database failure.

**4. Add check constraints for values the domain already forbids.**

`position >= 0` and `resume_position >= 0`, in a new migration, with a test that a direct `INSERT` of `-1` raises `23514`. That is the same boundary Content uses for negative play counts.

**5. Leave these alone.**

Query splitting is unused because nothing `Include`s a collection. Extra indexes would not change the current lookups. A dedicated migration process can wait; `MigrateAsync` already takes PostgreSQL’s migration lock, and the startup switch is tested. `EnableRetryOnFailure` is only worth adding around the single `SaveChanges` call. The use case already retries conflicts itself, and a retry strategy must not run the counter port twice once that port can fail.

I did not change any code. I can add the missing tests next, or stop at the schema and concurrency cases if you want that slice first.

---

**User**

apply improvements and do best. after that, update @EngagementPlan.md file and tell me can I go ahead for starting API layer?

---

**Cursor**

The tests passed, so I’ll apply the infrastructure improvements that are safe for this phase: best-effort event dispatch, database checks, and the missing persistence tests. The counter outbox stays for the later phase, because counters still cannot fail.

The plan keeps counters as a no-op and forbids an outbox in this phase. I’ll add the check constraints, make a failed handler leave the committed row in place, and cover the persistence paths the current tests skip.

The Engagement infrastructure slice is in place, and you can start the API layer.

The infrastructure tests are green: **23 passed, 0 warnings**. `EngagementPlan.md` now marks §6 done and names §7 as the next slice.

## What changed

A handler that throws after commit is logged with the handler type and event id, and the save still succeeds. A cancelled request still throws. Events are cleared after that attempt because this phase has no outbox to retry them. A failed save still does not dispatch.

`position` and `resume_position` now have database checks (`position >= 0`, `resume_position >= 0`) in migration `PlaybackPositionNonNegative`. A direct insert of `-1` is rejected. `xmin` stays PostgreSQL’s system column.

The new tests cover the four insert races, `xmin` on listening records and play sessions, all five domain events, handler timing and failure, the schema, `NoOpContentCounters`, and the repository argument checks.

Counters stay `NoOpContentCounters`. There is still no outbox and no Akka in this service. Phase 6 is when a counter command has to be written in the same transaction, before that port is allowed to fail.

## Can you start the API?

Yes. Domain, application, and infrastructure are done. `Program.cs` is still the WeatherForecast template, which is what §7 expects you to replace.

Start §7 with:

- Project references to Application, Infrastructure, and `Shenok.Back.Api.Shared`
- `AddEngagementApplication`, `AddEngagementInfrastructure`, `AddShenokApi`, and `UseShenokApi`
- The six `/internal` routes, `X-User-Id`, and `[InternalService]`
- `Shenok.Back.EngagementService.Api.Tests` with `WebApplicationFactory` and in-memory stores, no Postgres

§9 (Aspire) can wait.

