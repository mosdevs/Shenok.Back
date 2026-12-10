# API layer implementation details
_Exported on 11/9/2026 at 00:12:11 GMT+3:30 from Cursor (3.27.22)_

---

**User**

 @EngagementPlan.md let's move on to the api layer of the engagement service. start implementing this layer with follow @.cursor/rules/doingphases.mdc @.cursor/rules/corerules.mdc exactly. use graphify for reduce token usage and choose compitable sub-skills of akka-net skill for coding clean, safe, readable, maintanable, and good. after doing your jobs, give me detailed info about what things you did.
NOTE : skip rtk. doesnt installed
write and do tests. give me result and detail of each test.

---

**Cursor**

I'll start by reading the engagement plan and the project rules, then use Graphify and the relevant Akka.NET skills before touching the API layer.

The plan puts the API layer next and keeps Akka out of Engagement. I'll pull the Content API shape from Graphify and read the coding skills that match this host.

Graphify points at Content's host as the pattern. I'll read that wiring and the Engagement use-case contracts next, then map the API slice onto them.

The API host should follow Content: shared middleware, use cases only, and Postgres as the single writer. Akka stays out because these writes are short requests and expected failures are HTTP 400 and 409. I'll add that host and the API tests next.

The Engagement API is now an internal host. Controllers call the six existing use cases, the shared pipeline supplies the caller and the HTTP errors, and the API test suite passed **28/28**.

Akka stays out of this service. These writes are short HTTP requests, and the failures we expect (a blank scan id, a negative position, a scan or play session that belongs to someone else) are already domain or application exceptions. The shared middleware turns those into HTTP 400 and 409. An actor would only serialize writers inside one process; a second API instance would still race, and this product does not add a cluster. Postgres remains the single writer through the primary keys and `xmin` tokens that the infrastructure slice already enforces.

## What the host does

`Program.cs` now follows the Content host shape:

1. `EngagementHost.RequireApiKey` refuses a blank `InternalAuth:ApiKey` before the process listens.
2. `AddEngagementApplication` registers the use cases and `Engagement:AutoFollowOnScan` (still default `false`).
3. `AddEngagementInfrastructure` registers Postgres, the repositories, and `NoOpContentCounters`.
4. `AddShenokApi` registers the correlation id, problem details, the validation filter, the internal API key check, and `X-User-Id`.
5. `/health` is mapped and stays exempt from the API key. The production health check includes the Engagement database.
6. `EngagementDatabase.MigrateAsync` runs on startup unless `Database:MigrateOnStartup` is `false`.

The checked-in API key is empty, same as Content. `dotnet run` will not listen until `InternalAuth:ApiKey` is set in the environment or user secrets.

Every engagement route is marked `[InternalService]`. The path prefix is not what makes a call internal; `InternalServiceScopeFilter` sets that flag. Controllers take use cases and `ICallerContextAccessor` only. The user id always comes from `X-User-Id`. Request bodies have no `userId` property, so a JSON field with that name is ignored.

`UseCaseHttp` copies the route id and the header user id into the use-case request, then runs that request's FluentValidation validator. The shared validation filter still validates an action argument when that argument is itself a request. These body records are not the use-case requests, so the helper is what validates the composed one.

| Route | Use case |
| :--- | :--- |
| `POST /internal/scans` | `RegisterScan` |
| `POST /internal/pages/{pageId}/follow` | `FollowPage` |
| `DELETE /internal/pages/{pageId}/follow` | `UnfollowPage` |
| `POST /internal/progress` | `ReportProgress` |
| `POST /internal/listening-state` | `GetListeningState` |
| `POST /internal/can-play` | `CanPlay` |

`scanId` and `playSessionId` stay client-supplied. The API does not mint them.

## Architectural decisions

- **No new business rules in the controllers.** Unlock, follow, rewind, and completion stay in the aggregates and use cases. The API only binds HTTP onto those requests.
- **No second caller type.** Content has `IContentCaller` because it also reads roles. Engagement only needs the user id, and `ICallerContextAccessor.GetRequired()` already returns 401 when `X-User-Id` is missing or `Guid.Empty`.
- **No Akka package, actor, EventStream, or distributed pub/sub.** Supervision restarts an actor after an unexpected failure. A validation error or an ownership mismatch is an expected result, and restarting would not change it.
- **API tests do not boot `Program.cs`.** That entry point migrates Postgres. The tests build the same pipeline (`AddEngagementApplication`, `AddShenokApi`, `UseShenokApi`) with in-memory repositories, which is how the Content API tests avoid a database. The test host asserts that no `EngagementDbContext`, Npgsql registration, or actor system is present.

## Files

**Created**

- `EngagementHost.cs`
- `Http/UseCaseHttp.cs`
- `Controllers/InternalScansController.cs`
- `Controllers/InternalFollowsController.cs`
- `Controllers/InternalProgressController.cs`
- `Controllers/InternalListeningController.cs`
- `Controllers/InternalCanPlayController.cs`
- `tests/Engagement/Shenok.Back.EngagementService.Api.Tests/` (project, in-memory stores, fixture, and the test classes below)

**Modified**

- `Program.cs`, the API `.csproj` (Application, Infrastructure, Api.Shared, EF health checks 10.0.11), `appsettings.json`, the `.http` file, `Shenok.Back.slnx`, and `EngagementPlan.md` (§1.2c, §1.4d, §7, and the API tests are marked done)

**Deleted**

- `WeatherForecast.cs` and `Controllers/WeatherForecastController.cs`

## Build and tests

`dotnet test` on `Shenok.Back.EngagementService.Api.Tests` built the API project and the test project with no reported warnings.

**Final run: 28 passed, 0 failed, 0 skipped, 614 ms.** No Postgres. The per-test times below are from the detailed run immediately before a test-helper rename; that helper change does not alter assertions, and the final run passed the same 28 facts.

### Host

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `A_blank_api_key_is_rejected_before_the_host_listens` | Passed, 4 ms | `null`, `""`, and `"   "` for `InternalAuth:ApiKey` each throw `InvalidOperationException` with `InternalAuth:ApiKey is required.` The host is not started. |
| `RequireApiKey_rejects_a_null_configuration` | Passed, < 1 ms | A null configuration throws `ArgumentNullException` on `configuration`. |

### Pipeline

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Health_is_open_without_the_internal_key` | Passed, 7 ms | `GET /health` with no key is 200 and the body contains `Healthy`. |
| `Missing_internal_key_on_scans_is_401` | Passed, 1 ms | `POST /internal/scans` without `X-Internal-Key` is 401, echoes `X-Correlation-Id`, and the problem type is `unauthorized`. The body has no `unlocked` field. |
| `Wrong_internal_key_is_401_and_health_stays_open` | Passed, 2 ms | A wrong key still leaves `/health` at 200. The same wrong key on `/internal/scans` is 401 with detail `The internal API key is missing.` The comparison is the shared SHA-256 fixed-time check. |
| `Missing_user_id_is_401` | Passed, 3 ms | A keyed scan with no `X-User-Id` is 401 and the detail is `The caller id is missing.` |
| `Empty_user_id_is_401` | Passed, 2 ms | `X-User-Id: 00000000-0000-0000-0000-000000000000` on `/internal/can-play` is 401 with the same missing-caller detail. |
| `Root_is_not_a_public_entry` | Passed, 21 ms | `GET /` without a key is 401. With a key and a user id it is 404. There is no public catalog route. |
| `Test_host_does_not_register_postgres_or_an_actor_system` | Passed, < 1 ms | The test service collection has no `EngagementDbContext`, no Npgsql registration, and no Akka actor system. |

### Scans

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Post_scan_returns_the_unlock_snapshot` | Passed, 3 ms | `POST /internal/scans` is 200 with `unlocked: true`, `isFollowing: false`, `promptFollow: true`, `resumePositionSeconds: 0`. Auto-follow stays off, so the subscriber port is not part of this path. |
| `Repeated_scan_id_returns_the_stored_snapshot` | Passed, 41 ms | After that scan, a progress report at 20 seconds and a follow, the same `scanId` still returns the original snapshot: not following, `promptFollow` true, resume 0. |
| `Scan_id_owned_by_another_user_is_409_without_the_snapshot` | Passed, 26 ms | The second user gets 409, type `conflict`, detail `This scan id is already stored for a different user.` The body has no `unlocked`, `isFollowing`, `promptFollow`, or `resumePositionSeconds`. |
| `Body_user_id_does_not_replace_the_header` | Passed, 7 ms | The JSON `userId` is a different Guid from `X-User-Id`. A later call as that JSON user is 409. A retry as the header user is 200 and still unlocked. The stored owner is the header. |
| `Empty_page_id_is_validation_400` | Passed, 13 ms | `pageId: 00000000-…` is 400, type `validation`, and the errors include `PageId`. It is not a 500 from `PageId.From`. |
| `Blank_scan_id_is_validation_400` | Passed, 176 ms | A whitespace `scanId` is 400 and the errors include `ScanId`. `canPlay` for that page stays false, so the use case did not unlock it. |

### Follow

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Follow_sets_following_and_a_second_follow_stays_successful` | Passed, 8 ms | After a scan, both follow calls are 200 with an empty body. Listening state then has `isFollowing` and `unlocked` true. |
| `Unfollow_clears_following_and_keeps_the_unlock` | Passed, 14 ms | Delete follow is 200. Listening state is not following and still unlocked. `canPlay` stays true. |
| `Unfollow_of_a_missing_relationship_is_200` | Passed, 2 ms | Delete follow for a page that was never scanned is 200. `canPlay` stays false, so no relationship row was inserted. |
| `Empty_page_id_on_follow_is_validation_400` | Passed, 1 ms | `POST /internal/pages/00000000-…/follow` is validation 400 and the errors include `PageId`. |

### Progress

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Negative_position_is_validation_400` | Passed, 4 ms | `positionSeconds: -1` is validation 400 with a `PositionSeconds` error. It is not a 500 from `PlaybackPosition.From`. |
| `A_smaller_position_does_not_rewind_unless_the_report_is_a_seek` | Passed, 5 ms | Position 40, then 10 with `isSeek: false`, stays 40. A later report of 5 with `isSeek: true` stores 5. |
| `Completion_stays_true` | Passed, 6 ms | `completed: true` at position 1, then `completed: false` at position 2, leaves `isCompleted` true and position 2. |
| `Play_session_owned_by_another_user_is_409_and_does_not_store_the_new_row` | Passed, 41 ms | The other user, same `playSessionId`, gets 409 with `This play session belongs to a different user or voice.` Their listening position stays 0 and not completed. The owner's position stays 8. |

### Listening and playback

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Can_play_is_false_before_a_scan_and_true_after` | Passed, 5 ms | `POST /internal/can-play` is false, then true after a scan of that page. |
| `Listening_state_fills_missing_voices_and_keeps_duplicate_order` | Passed, 7 ms | Request order `[missing, known, missing]` comes back in that order. The known voice is position 12 and completed. Both missing entries are position 0 and not completed. The page is unlocked and not followed. |
| `Empty_voice_list_returns_the_flags_only` | Passed, 3 ms | No relationship: `isFollowing` false, `unlocked` false, and `voices` is empty. |
| `More_than_500_voice_ids_is_validation_400` | Passed, 8 ms | 501 voice ids is validation 400 and the `VoiceIds` message is the 500-voice limit. |

### Surface

| Test | Result | What it checked |
| :--- | :--- | :--- |
| `Every_endpoint_is_internal_and_controllers_take_use_cases` | Passed, 18 ms | The six routes above are the only controller routes. Each controller is `[InternalService]`. Constructor parameters are a use case or `ICallerContextAccessor`. WeatherForecast is gone. The API assembly does not reference Akka. |

## Limits

- The tests never open a Postgres connection and never execute `Program.cs` migration. Migration behavior remains covered by the infrastructure tests. `EngagementHost.RequireApiKey` is covered directly.
- Invalid scan ids and negative positions are rejected by the request validators, so those HTTP calls are validation 400. The existing middleware would still map a `DomainException` to 400 if a validator were missing. An empty Guid that skipped validation and reached `From` would still be 500; these tests show the validator runs first.
- `IContentCounters` is still the no-op. Phase 6 replaces it.
- Aspire hosting in §9 is still waiting on the AppHost.
- Slopwatch is not installed here. I checked the new files for skipped tests, warning suppressions, and empty catches; none of those are present.

