# API layer implementation details
_Exported on 11/7/2026 at 15:11:33 GMT+3:30 from Cursor (3.28.7)_

---

**User**

 @ContentPlan.md Now it is time to complete the API layer by writing clean, principled, secure, and maintainable code. Please carry this out, and then provide a comprehensive breakdown of what you have created and the function of each component within my application. I intend to use this information as a complete document for the maintenance and future use of my codebase. use graphify and rtk for reducing usage and akka-net skill where you need. NOTE: Choose for yourself which Akka.NET scaling mechanism to use. Don't just use all of them blindly!

---

**Cursor**

I'll start from the content plan and the existing API architecture, then implement the API layer with the scaling approach that actually fits this service.

The plan’s next slice is the Content API. I’ll mirror Identity’s host and look at how use cases and packaging are wired before choosing one Akka scaling path.

The API will follow the Identity host: thin controllers over the existing use cases. Packaging stays off the request thread, and I’ll scale it with one local Akka.Streams limit rather than a cluster.

The API project builds, and the packaging test passed. I’ll boot the host and check health plus the internal-key gate.

The Content API is now a real host. It serves creator and internal routes through the existing use cases, and it encodes pending voices with one local Akka.Streams limit. Cluster sharding, routers, and distributed pub/sub are not part of this service.

## Scaling choice

Packaging is the only work that needs a scale limit. A voice encode is a long FFmpeg process, the voice row already lives in Postgres, and this same process answers HTTP. I used **one local actor**, `VoicePackagingCoordinator`, which polls pending voices and runs that batch through an Akka.Streams `SelectAsync` graph.

`Packaging:Parallelism` is the cap: **1 by default, 2 at most**. Two encodes can overlap. A third waits for a free slot. The actor handles one poll at a time, then waits `Packaging:PollSeconds` before reading again.

| Mechanism | Used | What it is for |
| :--- | :--- | :--- |
| Akka.Streams `SelectAsync` | Yes | Bound how many FFmpeg processes run inside this one API process |
| Local coordinator actor | Yes | Own the poll loop, the shutdown token, and the stream |
| Routers | No | A pool hides the same bound and makes a thundering herd easy |
| Cluster sharding | No | A voice is not an in-memory entity. Postgres is the queue |
| Cluster singleton | No | There is no cluster. One local actor is already a single poller |
| Distributed pub/sub | No | Nothing on another node needs these jobs |
| EventStream | No | That bus is process-local and does not limit work |

When `Packaging:Enabled` is false, the actor system is not registered. A disabled host can still start without opening Postgres for a poll.

## How a request moves

1. `CorrelationIdMiddleware` reads or creates `X-Correlation-Id`.
2. `ExceptionHandlingMiddleware` turns application and domain exceptions into problem JSON.
3. `InternalApiKeyMiddleware` requires `X-Internal-Key` to match `InternalAuth:ApiKey`. `/health` and `/swagger` skip this check.
4. The validation filter runs FluentValidation for any action argument that has a validator.
5. The controller builds the use-case request. The route supplies the id. The body never supplies the owner.
6. `HttpContentCaller` reads `X-User-Id` and `X-User-Roles` only when a use case asks for them.
7. The use case loads aggregates, checks the caller, and saves through `IUnitOfWork`.

Controllers do not touch repositories, blob storage, or the packaging actor.

## Components

| Piece | Role |
| :--- | :--- |
| `Program` | Composes application, infrastructure, caller, playback signing, shared API middleware, Swagger, the database health check, and an EF migration before listen |
| `ContentApiBuilder` | Builds `PlaybackSigningSettings` from configuration and registers `IContentCaller` |
| `HttpContentCaller` | Gateway header adapter. `IsInternalService` is true only when the path starts with the `/internal` segment |
| `UseCaseHttp` | Runs the application validator for requests assembled from a route plus a body, then returns the use-case result. Counter commands that throw `CounterUpdateDeferredException` become **501** |
| `PagesController`, `VoicesController`, `WaveformsController` | Creator surface |
| `InternalCatalogController`, `InternalPlaybackController`, `InternalCountersController` | Gateway and service surface |
| `ContentSwagger` | Development-only OpenAPI document. Production does not expose Swagger |
| `VoicePackagingCoordinator` | Polls `PackagingStatus.Pending`, then encodes through the stream |
| `PackagingCaller` | Internal caller passed only to `PackageVoiceUseCase`. It has an empty user id and `IsInternalService = true` |
| `PackagingActorHosting` | Starts the actor system `ContentPackaging`, bridges Akka logs to the host logger, and keeps actor-system shutdown from exiting the process |

Each voice encode opens its own DI scope, so it gets a fresh `ContentDbContext`. The actor is a singleton and must not hold a scoped database context. The id query is the queue read. The status change still goes through `PackageVoiceUseCase`, so the Pending, Ready, and Failed rules stay in the application layer. A failure on one voice is logged and the stream continues. A failure of the poll itself is logged, and the actor schedules another poll. On process stop, the actor cancels the in-flight encode.

## Routes

Every route except `/health` and `/swagger` requires `X-Internal-Key`. Creator routes also require `X-User-Id`. Roles are comma-separated. Content reads the exact names `ContentCreator` and `Admin`. `admin` does not match.

| Method | Path | Use case | Success |
| :--- | :--- | :--- | :--- |
| `POST` | `/pages` | `CreatePage` | **201**, `Location: /pages/{pageId}` |
| `GET` | `/pages/{pageId}` | `GetPage` | **200**. Owner or admin |
| `PUT` | `/pages/{pageId}` | `UpdatePageMetadata` | **200**. Body is title, description, cover |
| `POST` | `/pages/{pageId}/publish` | `PublishPage` | **200** |
| `POST` | `/pages/{pageId}/archive` | `ArchivePage` | **200** |
| `PUT` | `/pages/{pageId}/voices/order` | `ReorderVoices` | **200**. Body is `voiceIds` |
| `POST` | `/pages/{pageId}/voices` | `UploadVoice` | **201**, `Location: /voices/{voiceId}`. Multipart fields `title` and `file` |
| `POST` | `/pages/{pageId}/voices/{voiceId}` | `AddVoiceToPage` | **200** |
| `GET` | `/voices/{voiceId}` | `GetVoice` | **200**. No playlist key and no audio URL |
| `PUT` | `/voices/{voiceId}` | `UpdateVoiceTitle` | **200** |
| `POST` | `/waveforms` | `RegisterWaveform` | **201**. Body is `targetType` (`Page` or `Voice`) and `targetId`. Response includes the bar layout |
| `POST` | `/waveforms/{waveformId}/revoke` | `RevokeWaveform` | **200** |
| `GET` | `/internal/pages/{pageId}` | `GetPage` | **200**. Service read, no owner check |
| `GET` | `/internal/voices/{voiceId}` | `GetVoice` | **200**. Service read |
| `POST` | `/internal/playback` | `IssuePlaylist` | **200**. Body is `voiceId` and optional `waveformId`. Playlist text contains signed Gateway segment URLs |
| `POST` | `/internal/pages/{pageId}/subscribers` | `ApplySubscriberDelta` | **501** in phase 2. Body is `delta` (`1` or `-1`) and `idempotencyKey` |
| `POST` | `/internal/voices/{voiceId}/plays` | `IncrementPlayCount` | **501** in phase 2. Body is `playSessionId` |
| `GET` | `/health` | EF health check | **200** `Healthy` when Postgres answers |

There is no HTTP route for packaging. The coordinator is the only caller of `PackageVoiceUseCase`.

Upload accepts at most 100 MB plus a small multipart-header allowance. The use case still rejects a file outside `AudioAsset.MaxSourceSizeBytes`, and the storage key is a server-generated `sources/{guid}`. The client file name is not used.

Swagger currently lists **200** for the create actions because their C# signature is `IActionResult`. The running handlers return **201** and a `Location` header.

## Caller rules

`HttpContentCaller` does not trust the body.

- A creator route reads `X-User-Id`. A missing or empty id becomes **401** from the use case.
- `ContentCreator` can create a page. `Admin` can create and can change a page the admin does not own. Anyone else who presents a user id receives **403** from the use case.
- `/internal/...` sets `IsInternalService`. Playback and counters call `EnsureInternal` and do not need `X-User-Id`.
- `/internalism` is a creator path. The check uses a path segment, so a prefix string is not enough.

The internal key is the service boundary, the same model Identity uses. This process should be reachable only from the Gateway. The Gateway is what puts the user id and roles on the request. A client that can present `X-Internal-Key` can also call `/internal/playback`.

## Errors

The shared middleware maps exceptions:

| Exception | HTTP |
| :--- | :--- |
| `UnauthorizedException` | 401 |
| `ForbiddenException` | 403 |
| `NotFoundException` | 404 |
| `ConflictException` | 409 |
| `DomainException` | 400 |
| Anything else | 500, logged as an error |
| `CounterUpdateDeferredException` | **501**, handled in `UseCaseHttp` so a reserved phase 6 command is not reported as a crash |

Validation failures use `application/problem+json` with the field name and the FluentValidation message. An empty page title from a live request returned that shape.

## Configuration

`appsettings.json` holds the local Postgres database `content`, Azurite (`UseDevelopmentStorage=true`), blob container `content`, and packaging defaults. `appsettings.Development.json` sets `InternalAuth:ApiKey` to `dev-internal-key` and a loopback playback URL with a development signing key.

`Playback:GatewayBaseUrl` must be an absolute `https` URL, or `http` on loopback. `Playback:SigningKey` must be at least 32 characters with no surrounding whitespace. `Playback:LifetimeSeconds` defaults to 600 and cannot exceed 900. An empty signing key fails at startup, before the process listens. That key signs playlist segment URLs. It is configuration, never a request field.

`Packaging:BatchSize` is how many pending ids one poll reads (1–8). `Packaging:Parallelism` is how many of those encode at once (1–2). The development file uses batch 4 and parallelism 1.

On startup the host applies EF migrations to the `content` database, matching Identity.

## What changed around the API

The WeatherForecast template is gone. `Shenok.Back.slnx` no longer includes the legacy `Shenok.ContentService.Domain` stub, and that project file is deleted. `ContentPlan.md` §7 is marked done. Phase 6 counter SQL and §9 Aspire hosting are still open.

The sample calls are in `Shenok.Back.ContentService.Api.http`. The launch profile is `http://localhost:5117`, and Development opens Swagger.

## Verification

- The API project builds with 0 warnings.
- 6 API tests passed: creator headers, the `/internal` segment, a look-alike path, a missing HTTP request, and the shared validation problem.
- 30 infrastructure option and host-startup tests passed, including “packaging disabled does not open Postgres.”
- The packaging integration test passed: a pending voice whose source blob is missing becomes `Failed`, and an already `Ready` voice and an already `Failed` voice are left as they were.
- A live Development host on port 5117 returned `200 Healthy`, **401** with no key, **401** with a key and no user, **400** for an empty title, and **501** for a play-count command. Swagger listed the routes above. I stopped that process afterward.

Slopwatch is not installed on this machine, so that scanner did not run. The new code has no skipped tests, warning suppressions, empty catches, or artificial delays.

---

**User**

<timestamp>Saturday, Nov 7, 2026, 3:03 PM (UTC+3:30)</timestamp>
<system_notification>
The following task has finished. If you were already aware, ignore this notification and do not restate prior responses.

<task>
kind: shell
status: error
task_id: 28274
title: Start Content API on port 5117
tool_call_id: call-a32c04a3-b06e-40b4-ba65-c9c1840be6fb-191
fc_7b3c0a9f-382a-9afb-b366-184014a88f8b_0
detail: exit_code=1
output_path: C:\Users\Rivas\.cursor\projects\g-Shenok\terminals\28274.txt
</task>
</system_notification>
<user_query>Briefly inform the user about the task result and perform any follow-up actions (if needed). If there's no follow-ups needed, don't explicitly say that.</user_query>

---

**Cursor**

The Content API process I started for the live check has stopped. I’ll confirm it was the shutdown after the probes, not a startup failure.

The Content API on port 5117 exited because it was stopped after the live checks, not because it failed to start.

It created the `content` database, applied `InitialContent`, and the packaging actor was already polling for pending voices. Health, the missing-key response, validation, and the counter **501** were all confirmed before the process was shut down.

