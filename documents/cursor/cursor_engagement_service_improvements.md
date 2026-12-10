# Engagement Service improvements
_Exported on 11/8/2026 at 15:16:27 GMT+3:30 from Cursor (3.29.9)_

---

**User**

according to test results and your knoledge of Engagement Service's application layer (use graphify to read the context) please suggest potential improvements—focusing on code quality, performance, clean code, security, readability, maintainability, and so on. use graphify to reduce token usage and akka-net skill for best checking.

---

**Cursor**

I'll review the Engagement Service application layer against the tests and the indexed architecture, starting with Graphify and the Akka.NET practices that apply to this code.

Graphify has the backend indexed. I'll pull the Engagement application use cases and the test coverage around them, then check those findings against the source.

The graph has the use cases, but `ReportProgress`, `CanPlay`, and the persistence retry helper were only partly indexed. I'll read those next and check them against the tests.

The application layer matches the Engagement plan, and the 25 facts lock the important rules: one scan snapshot, no second unlock, completion and seek behavior, a foreign `scanId` or play session returns 409 without the other row's data, and a lost race reloads the winner. Akka is correctly absent. The improvements below are the gaps those tests do not cover.

## Fix before the API slice

**A second persistence failure never becomes the exception the use case claims to throw.** Each retry loop catches an insert or `xmin` conflict only when `!isLast`, then `continue`s. On the last attempt the filter does not match, so `EngagementInsertConflictException` or `EngagementConcurrencyException` leaves the method. The `InvalidOperationException` after the loop does not run.

```96:107:g:\Shenok\Shenok.Back\src\Services\Engagement\Shenok.Back.EngagementService.Application\Listening\UseCases\ReportProgress\ReportProgress.cs
            catch (EngagementInsertConflictException exception)
                when (!isLast && existing is null && exception.Target == EngagementInsertTarget.ListeningRecord)
            {
                continue;
            }
            catch (EngagementConcurrencyException) when (!isLast && existing is not null)
            {
                continue;
            }
        }

        throw new InvalidOperationException("Listening progress could not be saved.");
```

The same shape is in `RegisterScan`, `FollowPage`, and `UnfollowPage`. `MaxAttempts` is 2, and every race test fails once and then succeeds, so this path is untested. Catch the expected exception on the last attempt as well, then throw one application exception the API can map. Add one fact that fails the save twice and asserts that type.

**A committed listening row plus a failed play count cannot be repaired by retrying the same tick.** `ReportProgress` saves the listening record, then saves the play session, then calls the counter. `Lost_play_session_insert_for_another_user_does_not_count_the_play` requires the position to stay at 15 when the session insert loses to someone else and the use case throws 409. That is the right outcome for a stolen session id.

It also means a crash, or a second `xmin` conflict, after the first commit leaves the position stored and the session uncounted. The domain accepts a report only when the position or completion changes, so the client's retry of position 15 is ignored and `CountPlayAsync` never runs. The play for that session is dropped until a later, different tick.

Commit the listening change and the new play session in one `SaveChangesAsync`. If that insert loses to another owner, save the listening row on its own and throw `ConflictException`. The existing fact still passes, and a crash before commit leaves the retry accepted.

## Phase 6, when the counter port can fail

`IContentCounters` is called only after a successful save, and only when `Follow()`, `Unfollow()`, or `AcceptFirstReport()` returned true. This phase's no-op cannot fail, which is what the follow and play facts assert.

Once the port performs a real call, a failure after commit is permanent. The HTTP client retries, the domain method returns false, and the use case does not call the port again. The interface comment says a retry of the same follow will not add a second subscriber. That is true only if the command is sent again and Content deduplicates it. The use case does not send it again.

Keep the post-commit call for the no-op. Before the port can fail, write the counter command in the same database transaction as the follow or the counted session (an outbox row). Do not add an actor, `EventStream`, or `DistributedPubSub` for this. `EventStream` is local to one process, and this service has no cluster. Expected failures stay exceptions the use case handles: `ConflictException`, `InvalidScanIdException`, `NegativePlaybackPositionException`. They are not supervision restarts. Unknown exceptions should keep propagating.

When that call becomes HTTP, pass the request `CancellationToken` and a short linked timeout so a hung Content call ends inside this request.

## Security and reads

Conflict handling already fails closed. The scan and play-session facts assert that a foreign row produces a fixed message and does not echo the stored position. Keep that. Those ids are client-chosen primary keys, so a guessable id can be claimed first and the real caller then gets 409. The Gateway should mint unguessable scan and play-session ids. The application layer should keep trusting `userId` only after the API overwrites it from `X-User-Id`.

`GetListeningStateValidator` allows any number of voice ids. Duplicates are intentional: the read-model fact expects the same voice twice in the response. Cap the list at the maximum voices on a page, and pass a distinct set to `ListAsync` so the query does not repeat ids.

`CanPlay` and `GetListeningState` correctly treat a missing relationship as not unlocked and not following. They do not consult roles. That stays the Gateway's decision.

## Tests worth adding with the infrastructure slice

The in-memory fakes match the contract written on `EngagementInsertConflictException`: clear staged inserts, and return a new instance from the next get. `Follow_reloads_when_the_update_loses_a_concurrency_race` and `Lost_relationship_insert_reloads_and_does_not_unlock_twice` depend on `BeforeConflict` replacing the instance. If EF returns the instance this attempt already mutated, `Follow()`, `Unlock()`, and `AcceptFirstReport()` return false and the retry does nothing. An infrastructure test has to prove detach plus reload. The application fakes cannot prove that.

Still untested in the application project:

- unfollow losing `xmin` and then applying `-1` once
- a listening-record update losing `xmin` and then storing the new position
- a lost play-session insert whose winner is the same user and voice, which must not count a second play

Leave the five retry loops written out. Their catch filters are the business rules. A shared retry helper would hide the scan-receipt case, which must reload and return even on the last attempt.

Scoped registration in `AddUseCasesFrom` is appropriate for use cases that will take a scoped `DbContext`. Resolving both the concrete class and `IUseCase<,>` builds two objects in one scope. The use cases hold no per-request fields, so behavior stays the same. Controllers should depend on the interface only.

---

**User**

fix problems and apply the improvements. after that, update @EngagementPlan.md file and tell me can I go to complete next layer (infrastructure layer)?

---

**Cursor**

The application-layer gaps are clear: the retry loops never throw the exception they claim to, progress and the play session commit separately, and the voice list is unbounded. I'll apply those fixes, lock them with tests, and then update the plan.

The retry loops hide the last failure, and progress commits the listening row before the play session exists. I'll fix both, cap the voice list, and lock the new behavior with tests.

Yes. The application layer is complete, and the infrastructure layer is the next slice.

`dotnet test` for `Shenok.Back.EngagementService.Application.Tests` passed **33** facts with **0** warnings. Infrastructure is still `Class1.cs`, and the API is still the WeatherForecast template, so §6 has a clean start.

## What changed

A second lost insert or `xmin` conflict now throws `InvalidOperationException`. The statement after the loop was previously unreachable, so the raw persistence exception escaped instead. A lost `scanId` or `playSessionId` still reloads the winner on the last attempt.

`ReportProgress` commits the listening row and the play session in one `SaveChangesAsync`. If that insert loses to another listener, the listening row is saved alone and the use case throws 409 without counting a play. If the save fails before commit, the same position is still accepted on retry, so the play can still be counted.

`GetListeningState` rejects more than 500 voice ids, the same cap Content uses for voices on a page. Duplicate ids stay in the response and are queried once.

The counter port is unchanged. It still runs only after the save that saw `Follow()`, `Unfollow()`, or `AcceptFirstReport()` return true. This phase's no-op cannot fail. Phase 6 has to write that command in the same transaction before the port can fail. §6 does not add an outbox.

`EngagementPlan.md` marks §5 and the application tests done, and records these rules for the infrastructure work.

## What §6 has to preserve

The application fakes already drop staged inserts and return a new instance after a conflict. EF has to do the same. If the next get returns the instance this attempt already mutated, `Follow()`, `Unlock()`, `ReportProgress()`, and `AcceptFirstReport()` return false and the retry writes nothing.

Also leave these out of §6: Akka, `EventStream`, `DistributedPubSub`, an outbox table, and a real call to Content. `NoOpContentCounters` is the port implementation for this phase.

---

**User**

Is application layer completed without errors or something that incorrect? can I start infra layer?

---

**Cursor**

I'll check the application project against the plan and look for stubs, unhandled failure paths, or anything that would block the infrastructure layer.

Yes. The Engagement application layer is complete, and you can start the infrastructure layer.

The last run of `Shenok.Back.EngagementService.Application.Tests` passed **33** facts with **0** warnings. The project has the six use cases from the plan (`RegisterScan`, `FollowPage`, `UnfollowPage`, `ReportProgress`, `GetListeningState`, `CanPlay`), their validators, and the ports. There are no `TODO`s, stubs, or `Class1` leftovers in that project. Every open checkbox in `EngagementPlan.md` belongs to §6 infrastructure, §7 API, or the AppHost.

Nothing left in the application code is incorrect for this phase. Two rules are easy to break while building infrastructure:

- After a unique-key or `xmin` failure, detach every `Added` entry and return the committed row from the next get. If EF hands back the instance the failed attempt already mutated, `Follow()`, `Unlock()`, `ReportProgress()`, and `AcceptFirstReport()` return false and the retry writes nothing.
- `ReportProgress` saves the listening row and the play session in one `SaveChangesAsync`. A lost `play_session_id` insert aborts both. The use case then saves the listening row alone only when the winner belongs to someone else.

Leave the counter port as `NoOpContentCounters`. It cannot fail in this phase. Do not add an outbox, Akka, or a real Content call in §6.

