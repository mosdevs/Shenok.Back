# Application layer implementation
_Exported on 11/8/2026 at 14:39:41 GMT+3:30 from Cursor (3.29.9)_

---

**User**

read @EngagementPlan.md . I want to implement the application layer for this service. Go ahead and do that. Follow @corerules.mdc @doingphases.mdc . please provide me with a report on the work you’ve carried out. I intend to use this report as a document for those who will be maintaining and developing the code in the future.

---

**Cursor**

I'll start by reading the engagement plan and the existing service structure so the application layer matches the architecture already in the codebase.

The domain slice is already done. Next I’ll match Content’s application patterns and the Engagement aggregates so the new use cases sit on the same boundaries.

The domain already encodes the rules. I’ll add the application use cases on that model, including the scan and play-session conflict paths, and cover them with in-memory tests.

The unfollow use case was removed with the old scaffold folder, because Windows treats those two folder names as the same path. I’ll put that file back.

The tests passed. Empty `catch` blocks are only there to retry a lost save, so I’ll make that retry explicit before the final check.

The Engagement application layer is in place, and the domain behavior is unchanged. Twenty-five application tests and the existing thirty domain tests passed with no warnings.

Akka is not part of this service. Each write is one short request, and Postgres is the single writer: primary keys stop a second scan or play session, and `xmin` covers updates. An in-process actor would not stop two API instances from racing.

## What this layer owns

Use cases sit in `Shenok.Back.EngagementService.Application` and implement `IUseCase<,>` from `Shenok.Back.Application.Abstractions`. Requests carry `Guid` and `string`. The use case maps them with `From`. FluentValidation validators sit beside each request. `AddShenokApi` scans those validators later. `AddEngagementApplication` does not scan them, and the use cases do not validate a second time.

`AddEngagementApplication(IConfiguration)` binds the `Engagement` section and registers each use case once. A second call does not register a duplicate. The host in the API slice must call this overload. A missing section leaves `AutoFollowOnScan` false.

| Use case | Request | Result |
| :--- | :--- | :--- |
| `RegisterScan` | `scanId`, `userId`, `waveformId`, `voiceId`, `pageId` | `unlocked`, `isFollowing`, `promptFollow`, `resumePositionSeconds` |
| `FollowPage` | `userId`, `pageId` | no body |
| `UnfollowPage` | `userId`, `pageId` | no body |
| `ReportProgress` | `userId`, `voiceId`, `playSessionId`, `positionSeconds`, `completed`, `isSeek` | no body |
| `GetListeningState` | `userId`, `pageId`, `voiceIds` | `isFollowing`, `unlocked`, and one voice entry per requested id |
| `CanPlay` | `userId`, `pageId` | `CanPlayResponse(bool CanPlay)` |

`FollowPage`, `UnfollowPage`, and `ReportProgress` return `Task`. The API can answer 204. `CanPlay` returns a one-field record so the HTTP body is an object. The controller fills `userId` from `X-User-Id`. Bodies do not contain it.

Scaffold folders that did not match this list are gone, including `Class1.cs`.

## Behavior worth keeping

**Register scan.** A stored receipt that `BelongsTo` the caller is returned as-is. The use case does not load the relationship, does not call `Unlock` or `Follow`, and does not call the subscriber port. A later follow changes the relationship and leaves that frozen snapshot alone. A receipt stored for someone else throws `ConflictException` with the message in `EngagementConflict.ScanBelongsToAnotherUser`. That message has none of the stored flags or the resume position.

A new scan loads or starts the relationship, calls `Unlock`, and reads the listening row only to copy its position. No listening row means resume `0`. The scan does not insert a listening row. `promptFollow` is `!isFollowing` after the optional follow. `unlocked` is `UnlockedAt.HasValue`. One `SaveChangesAsync` stores the relationship change and the receipt.

`Engagement:AutoFollowOnScan` defaults to false, so the default path leaves `isFollowing` false and does not call `IContentCounters`. When the flag is true and `Follow()` returns true, the use case saves and then calls `ApplySubscriberDeltaAsync` with `+1`. A second follow of that pair does not call the port again. The flag stays off until someone deliberately turns it on.

**Follow and unfollow.** `Follow()` returning true saves, then applies `+1`. Returning false skips the port. A missing relationship on unfollow is success: no insert and no port. `Unfollow()` returning true saves, then applies `-1`, and leaves `UnlockedAt` set. A second unfollow does not call the port.

**Progress.** `PlaybackPosition.From` maps `positionSeconds`. The listening record is started only when `ReportProgress` returns `Accepted`. An ignored tick (position `0` with `completed: false`, or a smaller position with `isSeek: false`) does not insert a row, does not open a session, and does not call `ApplyPlayAsync`. A smaller position with `isSeek: true` is stored and can count. Completion at position `0` is accepted, leaves the position at `0`, and counts.

The play port runs only when `AcceptFirstReport()` returns true. A later tick of the same `playSessionId` updates the listening row and does not call the port. `ReportProgress` does not check unlock. `CanPlay` is a separate read: true only when the relationship exists and `UnlockedAt` has a value. A follow alone stays false. Owner playback stays a Gateway decision.

**Reads.** A missing relationship is not following and not unlocked. Each requested voice id is returned in request order, including duplicates. A voice with no row is position `0` and not completed. An empty voice list returns the two flags only.

## Two conflict paths for a play session

These paths are different, and both are tested.

A session row that already exists and fails `BelongsTo(userId, voiceId)` throws `ConflictException` before any save. No listening row is added, `AcceptFirstReport` is not called, and `ApplyPlayAsync` is not called. `Counted` stays false.

A `play_session_id` insert that loses the race is different. The listening save has already committed. The use case reloads the winner. When that winner fails `BelongsTo`, the result is still `ConflictException` and the play port is not called. The listening update remains. When the winner belongs to this user and voice and is already counted, `AcceptFirstReport` returns false, so the port runs once, on the request that counted it.

An ignored tick does not load the session, so a foreign `playSessionId` on a rejected report does not become a 409.

## What infrastructure must implement

The use cases catch two application exceptions. Both live in `Common/EngagementPersistence.cs`. They are not HTTP statuses. `ExceptionHandlingMiddleware` does not map them, so one that escapes the use case becomes HTTP 500.

`EngagementInsertConflictException` carries `EngagementInsertTarget`: `ScanReceipt`, `UserPageRelationship`, `ListeningRecord`, or `PlaySession`. Throw it from the unique-violation path after detaching every `Added` entry, the same detach Content uses so the context can save the next row. Map the Postgres constraint to that target. Do not throw `ConflictException` for these keys. Content does that for a generic unique violation. Here the use case reloads and decides.

`EngagementConcurrencyException` is the `xmin` failure on relationship, listening record, and play session. Detach `Added` entries, and detach the conflicted row. The next `Get` must return the committed winner. The use case mutates the instance it loaded. Returning that same instance makes `Follow`, `Unlock`, or `AcceptFirstReport` a no-op on the retry.

Each use case tries the save twice (`EngagementPersistence.MaxAttempts`). The second attempt reloads and applies the same domain method. `Unlock`, `Follow`, `Unfollow`, `ReportProgress`, and `AcceptFirstReport` are safe to call again.

| Lost race | What the use case does |
| :--- | :--- |
| `scan_id` | Reload the receipt. Same user: return that snapshot, and do not call the subscriber port. Other user: `ConflictException`. |
| relationship insert | Reload, call `Unlock` again, and call `Follow` only when auto-follow is on and `Follow()` still returns true. Then save the receipt. |
| relationship / listening / session update (`xmin`) | Reload and apply the same method. Call the port only when that second call returns true. |
| `play_session_id` | Reload. Other user or voice: `ConflictException`, no play port. Same user and voice, already counted: no port. |

`IUnitOfWork` is `SaveChangesAsync` only, the same shape as Content's. The synchronous `DbContext.SaveChanges` throws in the infrastructure slice. `IContentCounters` is the phase 6 port. `ApplySubscriberDeltaAsync` takes `+1` or `-1` and is idempotent on `(userId, pageId)`. `ApplyPlayAsync` is idempotent on `playSessionId`. Call either port only after a successful save, and only when the domain method returned true. This phase's implementation is a no-op registered in infrastructure (`NoOpContentCounters`). The use cases already contain the call sites, so phase 6 should not rewrite them. The port cannot fail in this phase.

Domain events stay on the aggregates. Nothing in this layer dispatches them. The infrastructure interceptor snapshots them in `SavingChangesAsync` and dispatches after a successful commit. A failed save must not dispatch. There is no outbox table in this phase.

## How errors become HTTP later

The API slice is not built. When it is, the existing middleware maps:

| Exception | Status |
| :--- | :--- |
| Validator failure (`Guid.Empty`, blank or 65-character client id, negative position) | 400 from `ValidationFilter` |
| `InvalidScanIdException`, `InvalidPlaySessionIdException`, `NegativePlaybackPositionException` | 400, because they are `DomainException` |
| `ConflictException` (someone else's scan or play session) | 409, and the problem detail is the message, which carries no snapshot |
| `ArgumentException` from `UserId.From(Guid.Empty)` and the other Guid `From` methods | 500 |

The validators exist so an empty Guid becomes 400 before `From` throws. A test still calls `CanPlay` with `Guid.Empty` and expects `ArgumentException`, so a missing validator stays visible.

## Tests

`tests/Engagement/Shenok.Back.EngagementService.Application.Tests` is in `Shenok.Back.slnx`. The fakes commit on `SaveChangesAsync`. A forced failure discards staged inserts, then `BeforeConflict` seeds the winner as a different instance. That matches the reload contract above.

```text
dotnet test tests/Engagement/Shenok.Back.EngagementService.Application.Tests
```

Result: 25 passed, 0 warnings. Domain tests were run as a regression check: 30 passed, 0 warnings. Slopwatch is not installed on this machine. The new code has no skipped tests, warning suppressions, empty catches, or delays.

## Left for the next slices

- Infrastructure: `EngagementDbContext`, the four repositories, `xmin`, the two exceptions above, `NoOpContentCounters`, the domain-event interceptor, and migration `InitialEngagement`.
- One Postgres test: two scans with the same `scanId` leave one receipt, one relationship, and one `UnlockedAt`.
- API: delete WeatherForecast, call `AddEngagementApplication` and `AddShenokApi`, and add the six internal routes. Controllers depend on use cases, not repositories.
- Phase 6 replaces the no-op counter port. The use cases stay as they are.

`PageUnlocked` and `VoiceCompleted` still have no consumers. `SubscriberCount` and `PlayCount` stay on Content.

