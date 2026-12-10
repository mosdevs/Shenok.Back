# Api layer tests and improvements
_Exported on 11/8/2026 at 09:23:00 GMT+3:30 from Cursor (3.29.9)_

---

**User**

write tests for Api layer of content service @ContentPlan.md do tests and give me results also give mee full info about each tests you did. then, suggest me improvements accoarding to test results. use graphify and rtk to reduce usage and compitable sub-skill of akka-net skill for c# and .net codes. 

---

**Cursor**

I'll write API-layer tests for the content service from the plan, using Graphify for structure and the relevant .NET/Akka testing skills. First I'll read the plan, the matching skills, and the existing API surface.

The API project already has a small test project. I'll map controllers and existing tests through Graphify, then fill the gaps the plan calls for.

Existing tests only cover caller headers and validation mapping. I'll read the controllers and the Identity API test style so the new tests match the same HTTP contract.

The API tests that exist only check header reading and validation mapping. I'll add an in-memory HTTP host that exercises the real controllers and middleware, including the phase 2 publish, playback, and counter rules, without starting the packaging actor.

**35 tests passed, 0 failed, 0 warnings.** The Content API suite finished in about 1.8 seconds. The phase 2 HTTP rules hold: a page with a pending or failed voice cannot publish, a revoked waveform is rejected for scan playback, and an issued playlist contains only signed Gateway segment URLs.

The suite hosts the real controllers and the shared middleware (`X-Internal-Key`, correlation id, problem details, validation) with in-memory pages, voices, waveforms, and blobs. It does not open Postgres, Azurite, or FFmpeg, and it does not start `VoicePackagingCoordinator`. That matches the Akka guidance to keep the actor out of a test that is not testing the actor: the HTTP host uses the same application registration as `Program`, and one test locks that the actor system is absent.

The first run was 10 passed and 25 failed. The host refused to start because `PackageVoiceUseCase` is registered even though no controller calls it, and nothing had supplied `IAudioPackager`. Registering a packager that records the call and returns a failure fixed that. The second run is the one below.

## Pipeline

These tests share one host. `GET /health` and `GET /swagger` skip the internal key. Every other route requires it.

| Test | What it checked | Result |
|---|---|---|
| `Health_is_open_without_the_internal_key` | `GET /health` with no key returns 200 and a healthy body. | Passed, 88 ms |
| `Missing_internal_key_is_401_and_echoes_the_correlation_id` | `POST /pages` without the key is 401 `unauthorized`, and `X-Correlation-Id: corr-missing-key` is copied onto the response. | Passed, 27 ms |
| `Wrong_internal_key_is_rejected` | A wrong key is ignored on `/health` and rejected on a page route with detail "The internal API key is missing." | Passed, 2 ms |
| `Swagger_document_is_open_and_lists_creator_and_internal_routes` | `GET /swagger/v1/swagger.json` needs no key. The document is titled Shenok Content and lists playback, subscriber, and publish routes plus `X-Internal-Key`, `X-User-Id`, and `X-User-Roles`. | Passed, 93 ms |
| `Development_root_redirect_still_requires_the_internal_key` | Anonymous `GET /` is 401. With the key it is 302 to `/swagger`. | Passed, 6 ms |
| `Http_host_does_not_register_the_packaging_actor` | The service list contains no `VoicePackagingCoordinator`, `ActorSystem`, or `AkkaHostedService`. | Passed |

## Creator routes

The caller comes from `X-User-Id` and `X-User-Roles`. The body never supplies the owner. Role match is ordinal: `Listener` is not a creator, and the existing caller test already locks that `admin` is not `Admin`.

| Test | What it checked | Result |
|---|---|---|
| `Create_draft_returns_201_and_the_caller_becomes_the_owner` | `POST /pages` returns 201, `Location: /pages/{id}`, status `Draft`, the caller as `ownerId`, and an empty voice list. | Passed, 10 ms |
| `Missing_caller_cannot_create_a_page` | Key present, no user id: 401 `unauthorized`, and the page store count stays the same. | Passed, 2 ms |
| `A_role_that_is_not_creator_or_admin_is_forbidden` | Role `Listener` gets 403 `forbidden`. | Passed, 2 ms |
| `Blank_title_is_a_validation_problem_and_stores_nothing` | Title `"  "` is 400 `application/problem+json`, type `validation`, with a `Title` error. Nothing is stored. | Passed, 4 ms |
| `Admin_can_rename_another_owners_page` | An `Admin` with a different user id renames someone else's page. The owner id stays the original owner. | Passed, 11 ms |
| `Publish_rejects_a_pending_voice` | `POST /pages/{id}/publish` with a pending voice is 400 `domain`. A later read is still `Draft`. | Passed, 12 ms |
| `Publish_rejects_a_failed_voice` | Same for a voice that failed packaging. The page stays `Draft`. | Passed, 17 ms |
| `Publish_ready_page_then_a_second_publish_is_a_conflict` | A ready voice publishes to `Published`. The second call is 409 `conflict`. | Passed, 4 ms |
| `Published_page_rejects_a_pending_voice` | `POST /pages/{id}/voices/{voiceId}` for a pending voice on a published page is 400 `domain`. The episode list length does not change. | Passed, 12 ms |
| `Upload_stores_a_pending_voice_and_a_missing_file_does_not` | Multipart `audio/wav` of 4 bytes returns 201, `Location: /voices/{id}`, packaging `Pending`, and one blob put. A form with a title and no file is 400 and does not add a put or a voice. | Passed, 33 ms |
| `Reorder_replaces_the_episode_order` | `PUT /pages/{id}/voices/order` swaps two voice ids and the response list follows that order. | Passed, 4 ms |
| `Archive_freezes_the_episode_order_and_the_voice_title` | Archive returns `Archived`. Reorder is then 400 `domain`. `PUT /voices/{id}` with a new title is 400, and the stored title stays `Episode 1`. | Passed, 44 ms |
| `Register_waveform_returns_the_bar_layout_and_a_second_revoke_conflicts` | `POST /waveforms` returns 201, layout version 1, a positive code, and 24 bars each in the range 0–7. The first revoke returns `Revoked`. The second is 409 `conflict`. | Passed, 49 ms |
| `Unknown_page_is_404` | `GET /pages/{unknown}` is 404 `not-found`. | Passed, 2 ms |

## Internal routes

These calls send the internal key and no user id. The `/internal` prefix is what makes the caller an internal service.

| Test | What it checked | Result |
|---|---|---|
| `Playback_without_a_scan_returns_only_signed_segment_urls` | `POST /internal/playback` with `waveformId: null` returns 200. The playlist starts with `#EXTM3U`, the media line is `https://gateway.test/audio/{voiceId}/segments/seg000.aac?exp=…&sig=…`, and the body has no raw `seg000.aac` line and no `hls/seg/` or `hls/playlist.m3u8` key. Expiry is in the future. | Passed, 23 ms |
| `Revoked_waveform_is_rejected_for_scan_playback` | The same call with a revoked page waveform is 400 `domain`. | Passed, 40 ms |
| `Active_scan_playback_is_signed` | An active page waveform returns the same signed playlist shape. | Passed, 7 ms |
| `Subscriber_and_play_commands_answer_501_and_do_not_require_a_user` | Subscriber delta `1` with key `follow-1` is 501 `not-implemented`, detail "Content counters are applied in phase 6 and were not changed." Play increment is also 501. Delta `2` is 400 `validation`. A following internal page read is still `Published`. | Passed, 77 ms |
| `Creator_catalog_does_not_treat_a_stranger_as_the_owner` | A different `ContentCreator` reading `GET /pages/{id}` is 403. | Passed, 9 ms |

## Caller headers and the HTTP helper

These do not start the host. The four caller tests were already in the project; they passed again.

| Test | What it checked | Result |
|---|---|---|
| `Creator_route_reads_the_user_and_roles` | `X-User-Id` plus `ContentCreator, Admin` sets the user, both roles, and `IsInternalService` false on `/pages`. | Passed, 6 ms |
| `Internal_prefix_is_a_service_call_without_a_user_id` | `/internal/playback` is an internal call. Reading `UserId` throws "The caller id is missing." | Passed, 10 ms |
| `A_path_that_only_starts_with_the_word_internal_is_a_creator_route` | `/internalism` is not internal, and the role `admin` is not `Admin`. | Passed |
| `Missing_request_cannot_invent_a_caller` | No `HttpContext` throws `InvalidOperationException` when the caller is read. | Passed |
| `Composed_update_returns_the_shared_validation_problem` | A blank update title becomes a 400 `ApiProblem` with trace id `trace-1` and a `Title` error. | Passed, 57 ms |
| `Valid_request_has_no_problem` | Title `Night Walks` produces no problem result. | Passed, 1 ms |
| `Created_response_points_at_the_new_resource` | A valid create is 201 with `Location: /pages/{id}`. | Passed, 1 ms |
| `Invalid_create_does_not_run_the_use_case` | A blank title returns 400 and the execute delegate is never called. | Passed, 3 ms |
| `Ok_returns_the_use_case_payload` | A valid update returns 200 and the use-case value. | Passed, 3 ms |
| `Deferred_counter_is_501_and_other_failures_escape` | `CounterUpdateDeferredException` becomes 501 with trace id `trace-501` and the phase 6 detail. Any other exception leaves the helper and is not turned into 501. | Passed, 14 ms |

## What I would change next

The green run confirms the current contract. These are the gaps the tests made visible.

1. **Packaging still has no HTTP path.** Publish succeeds in this suite only because the fixture marks the voice Ready before the request. `PackageVoiceUseCase` is required at startup and is invoked by `VoicePackagingCoordinator`, not by a controller. The useful next test is an Akka.Hosting.TestKit test of that one actor: same registration method as production, local mode, a fake packager, and an assertion that a pending voice becomes Ready. That is the pattern for one actor with injected fakes, and it stays off this HTTP host.

2. **Opening the site root does not reach Swagger.** `/swagger` is public. `/` is not, so a browser that loads the development root gets 401 unless it sends `X-Internal-Key`. Exempt `/` in Development, or drop the redirect.

3. **Internal authority is inferred from the path.** After the key check, any `/internal` route is an internal service even with no user. That is what the playback and counter tests passed on. Have the key middleware set an explicit internal caller, and have `HttpContentCaller` read that flag. A creator route that happens to sit under a path starting with `/internal` would then stay a creator route for authorization, which the `/internalism` test already expects for path matching.

4. **Revoked waveforms use two status codes.** A second revoke is 409 because the use case maps `WaveformAlreadyRevokedException` to `ConflictException`. Scan playback of a revoked mapping is 400 because `WaveformNotActiveException` stays a domain error. Pick one status for "this waveform cannot be used" so the Gateway has one handler.

5. **Validation is split.** Create validates the action argument in `ValidationFilter`. Update, playback, counters, and upload build a different request inside the action and validate it in `UseCaseHttp`. Both returned the right 400 here. Build the use-case request before the filter so a new field cannot be checked on only one of the two paths.

6. **Use cases are registered twice.** `AddContentApplication` and `AddShenokApi` both scan the application assembly. The failed startup listed `PackageVoiceUseCase` twice. Register that scan in one place.

7. **Phase 6 should change the counter tests, not delete them.** They currently require 501 and an unchanged published page. When the guarded SQL lands, expect 200, a changed count, and a second call with the same idempotency key that does not apply again.

8. **This host is not `Program`.** `Program` migrates `ContentDbContext` before it listens, so a factory pointed at the real entry point cannot start without Postgres. When you wire Aspire (§9), gate that migration on the environment so the same pipeline can run against the real host.

Slopwatch is not installed on this machine, so I could not run that scan. The new tests have no skipped facts, empty catches, warning suppressions, or delays.

