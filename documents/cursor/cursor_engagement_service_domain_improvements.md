# Engagement service domain review
_Exported on 11/8/2026 at 14:06:41 GMT+3:30 from Cursor (3.29.9)_

---

**User**

Review the current state of the `engagement` service's domain layer, as well as the tests for this layer. If it is complete, please suggest potential improvements—focusing on code quality, performance, clean code, security, readability, maintainability, and so on. use graphify to reduce token usage and akka-net skill for best checking.

---

**Cursor**

I'll review the engagement service domain layer and its tests, starting with Graphify for structure and the Akka.NET skill so the review stays aligned with the project's practices.

The plan defines four aggregates and a specific test list. I'll pull those types and their tests from the graph, then check the source against that contract.

The domain types match the plan. I'll run the domain test project so the review includes an actual result, not just a reading of the tests.

The engagement domain slice is complete, and the domain tests pass: **25 tests, 0 warnings**. It matches `EngagementPlan.md` sections 1.1, 1.5, 1.6, and 2 through 4. Application, infrastructure, and API are still the later sections, as the plan says.

## What is in place

The domain project references only `Shenok.Back.SharedKernel`. There is no EF Core, ASP.NET, or Akka package. All four aggregates inherit `AggregateRoot<TId>`, keep state changes on methods, and use private setters.

| Plan rule | In the code |
| :--- | :--- |
| Same `scanId` does not unlock twice | `Unlock()` returns `false` and keeps the original `UnlockedAt` |
| `IsCompleted` stays true | `ReportProgress` sets completion only on the false-to-true transition |
| A smaller position does not rewind unless the report is a seek | Non-seek backward reports leave `Position` unchanged; `completed: true` still applies |
| Idempotent follow, unfollow, unlock, seek, and first play | They return `bool` or `ProgressReport`. They do not throw |
| Invalid client ids and negative positions | `InvalidScanIdException`, `InvalidPlaySessionIdException`, `NegativePlaybackPositionException` |
| Five in-process domain events | Raised once, on the real transition |
| Four repository interfaces | `CancellationToken` on every method. Scan receipts have no update method |

`UserId`, `PageId`, `VoiceId`, and `WaveformId` follow Content’s `PageId`: private constructors, `From`, `New`, `ToString`. `ProgressReport` is a `readonly record struct`, so the hot progress path does not allocate that result.

The tests cover every case in section 4, plus a few extras: follow after unfollow, composite id rebuilt from columns, same-position reports rejected, trim-to-64, and `Guid.Empty` rejected.

## Akka check

Leaving actors out of this service is the right call.

These writes are short HTTP requests with no in-memory entity that must stay alive. An entity actor (`GenericChildPerEntityParent` or cluster sharding) would serialize writers only inside one process. A second API instance would still race. The single writer is Postgres: primary keys on `(user_id, page_id)`, `(user_id, voice_id)`, `scan_id`, and `play_session_id`, with `xmin` on the rows that update after insert. `Unlock`, `Follow`, `Unfollow`, and `AcceptFirstReport` are safe to run again after a concurrency reload.

`EventStream` is local to one process, so it would drop follow and play events on any other node. `DistributedPubSub` would require a cluster this service does not have. Follow and play counts are the later `IContentCounters` calls. Waveform traffic already belongs to Content’s outbox. The domain events here are an in-memory list on the aggregate, dispatched after commit. With no handlers, that dispatch is a no-op.

Expected failures stay domain exceptions (`DomainException` maps to HTTP 400 in `ExceptionHandlingMiddleware`). A second unlock or an ignored tick returns a result instead of throwing, so nothing here depends on supervision, restarts, `Props`, or `DependencyResolver`. Repository methods already take `CancellationToken`, which is what a use case should pass through.

## Improvements worth considering

These are optional. None of them block moving on to the application layer.

**1. Bind a receipt and a play session to the caller before trusting them.** `IScanReceiptRepository.GetAsync` and `IPlaySessionRepository.GetAsync` look up by a client-chosen id, and that id is the global primary key. The receipt stores another user’s `UserId`, page, voice, follow flag, and resume position. `AcceptFirstReport` will happily count whichever session was loaded. The plan’s retry rule is “if this id exists, return the stored snapshot.” That is only safe when the row belongs to the caller. Add a domain predicate such as `BelongsTo(UserId userId)` on `ScanReceipt`, and `BelongsTo(UserId userId, VoiceId voiceId)` on `PlaySession`, and have the use case refuse a mismatch. Do that in the application slice so a guessed `scanId` cannot return someone else’s snapshot.

**2. Empty Guids become 500s if validation is skipped.** `ScanId` and `PlaybackPosition` throw `DomainException`, which the API maps to 400. `UserId.From(Guid.Empty)` throws `ArgumentException`, matching Content’s `PageId`, and the middleware maps that to 500. The plan already puts field checks in FluentValidation. When you add those validators, reject `Guid.Empty` there. Keep `From` as the backstop. I would not change `From` to a new domain exception unless you also change Content; the two services should keep the same id shape.

**3. The scan-receipt “no mutators” test misses public setters.** `InstanceMutators` skips special-name methods, and property setters are special-name methods. A public `set` on `Unlocked` or `ResumePosition` would still pass. Assert that every public property on `ScanReceipt` has a non-public setter.

**4. A few progress paths are untested.** The implementation handles them; the tests do not pin them:

- First report at position `0` with `completed: true` is accepted, raises `VoiceCompletedDomainEvent` once, and does not move the position.
- A later `completed: true` on an already completed record does not raise a second event.
- A seek with `completed: false` does not clear `IsCompleted`.

**5. Client ids accept any non-whitespace character up to 64.** That matches the plan. If these ids are opaque tokens, a tighter allowlist (for example printable ASCII without control characters) keeps them out of logs and URLs. Leave this until the client contract says what a `scanId` actually is.

I would leave the rest as it is. `DateTime.UtcNow` inside the aggregate matches `Page.CreateDraft`, and the sentinel timestamps in `AggregateAccess` are the right way to prove a second call did not overwrite `UnlockedAt`. A `TimeProvider` would only pay off if you want to delete that helper. The four Guid records are duplicated on purpose so Engagement does not reference Identity or Content. `PlaybackPosition` as a reference type costs one small allocation per report; that is noise next to a database round-trip. Making it a `readonly record struct` is reasonable later only if EF maps the column as a plain `int` through `From`.

---

**User**

apply the improvements correcty using akka-net skill to writing best code and cleanly, give me the result and update the @EngagementPlan.md . tell me if I can go ahaed and complete application layer

---

**Cursor**

The domain slice is already in place, so I’ll add the ownership checks and the missing tests, keep actors out of this service, and record those decisions in the plan.

`ScanReceipt` and `PlaySession` are only used by the domain and its tests, so ownership checks can live on those aggregates. A mismatch stays a `false` result: expected, and not an exception that would look like a crash.

The domain slice is ready. You can start the application layer (§5 in `EngagementPlan.md`). Infrastructure and the API stay later, as that plan says.

`BelongsTo` is a plain `bool`. A scan id or play-session id is chosen by the client and is the global primary key, so a loaded row can belong to someone else. That mismatch is an expected case, so the aggregate returns `false` and does not throw. The use case, not the domain, turns that into `ConflictException` (HTTP 409). No actor, `EventStream`, or `DistributedPubSub` was added. A second API instance would still race inside one process, and Postgres remains the single writer.

## What changed

`ScanReceipt.BelongsTo(UserId)` is true only for the user stored on the receipt. `PlaySession.BelongsTo(UserId, VoiceId)` is true only when both the user and the voice match. Neither method changes state or raises an event. `null` still throws `ArgumentNullException`, which is a caller bug.

Tests now cover those two predicates, completion at position `0`, a second `completed: true` (one `VoiceCompletedDomainEvent`), and a seek that must not clear `IsCompleted`. The scan-receipt test also asserts that `BelongsTo` is the only new public method and that every public property has a non-public setter.

Two review items stayed as they were, and the plan now says so:

- `UserId.From(Guid.Empty)` still throws `ArgumentException`, matching Content’s `PageId`. The application validators must reject an empty Guid, because the middleware maps `ArgumentException` to HTTP 500.
- Client ids stay “trim, then length 1–64”. A tighter character allowlist waits until the client contract defines the token alphabet.

## Plan

`EngagementPlan.md` marks §2–§4 done. §5.1 and §5.3 now require `BelongsTo` before a snapshot is returned or a play is counted. The owner’s retry of the same id is still HTTP 200. Another user’s id is HTTP 409, and the response must not include the stored snapshot. The listening-record save for that progress call is not committed.

## Verification

Domain tests: **30 passed, 0 warnings**. Slopwatch is not installed on this machine. The edited files have no skipped tests, warning suppressions, or empty catch blocks.

| File | Change |
| :--- | :--- |
| `ScanReceipt.cs` | `BelongsTo` |
| `PlaySession.cs` | `BelongsTo` |
| `ScanReceiptTests.cs` | Ownership and setter checks |
| `PlaySessionTests.cs` | Ownership check |
| `ListeningRecordTests.cs` | Three completion cases |
| `EngagementPlan.md` | Domain marked done; §5 ownership rules added |

