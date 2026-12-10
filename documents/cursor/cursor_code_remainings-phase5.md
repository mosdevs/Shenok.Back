# Phase 5 implementation details
_Exported on 11/10/2026 at 13:03:27 GMT+3:30 from Cursor (3.29.15)_

---

**User**

look at the @Remainings.md file and do phase 5 with following this rules : @.cursor/rules/corerules.mdc  and @.cursor/rules/doingphases.mdc . use installed dotnet-skills for better, cleaner, safer code. you can use graphify to reduce token ussage. finally give ne detailed info about changes and update @Remainings.md  file with marking done jobs.

---

**Cursor**

I'll start by reading `Remainings.md` and the engineering rules so Phase 5 is scoped against the existing plan before any code changes.

Phase 5 is the Gateway work still open in `Remainings.md`: scan saga, identity proxy, playback and segments, and the creator proxy. I’ll load the coding skills and the current Gateway graph before changing anything.

The scan path still unlocks before Content accepts playback, and the Gateway has no identity, creator, or segment routes. I’ll read those contracts in the source before changing the order.

The scan still unlocks before Content accepts playback, and the Gateway has no identity, creator, or segment routes. I’ll keep playlist issuance ahead of `RegisterScan` on every attempt, because Engagement’s scan response has no “already existed” flag, then add the missing proxies.

Phase 5 of the Gateway is in. Scan, identity, playback, segments, and creator routes now go through the Gateway. Hosting (§5.6) and the Aspire AppHost are still open.

## What changed

**Scan saga.** `ScanWaveformUseCase` decodes, resolves the page, and rejects an archived page with `Archived pages are hidden from new scans.` It then calls `IssuePlaylist` and only after that `RegisterScan`. A Content rejection never unlocks. `audioUrl` is always the signed Gateway playlist URL.

**Identity proxy.** `POST /register`, `/otp/request`, `/otp/confirm`, and `/login` are anonymous and forwarded. Refresh, logout, profile, password, and the public profile stay behind `VerifiedCaller`. The downstream status and body are returned as Identity sent them, including `traceId` `downstream`. `POST /internal/users/{userId}/roles` is not a Gateway route.

**Page-list playback and segments.** `POST /voices/{voiceId}/playback` allows the page owner or a listener with `CanPlay`, then issues a playlist with no waveform. The playlist GET accepts both the scan URL (`?waveformId=&exp=&sig=`) and the direct URL (`?exp=&sig=`). `GET /audio/{voiceId}/segments/{*path}` checks the signature and streams `video/mp2t` with `Cache-Control: no-store`. A bad or expired signature is 403 and does not call Content.

**Creator proxy.** Page, voice, and waveform writes are forwarded with Content's status, body, and a relative `Location`. The upload is streamed. A declared body over 100 MB + 64 KB returns 413 before the form is read, and Content is not called.

## Files

Created:

- `src/Gateway/Shenok.Back.Gateway.Application/Common/Interfaces/IIdentityClient.cs`
- `src/Gateway/Shenok.Back.Gateway.Application/Playback/UseCases/StartPlayback/StartPlayback.cs`
- `src/Gateway/Shenok.Back.Gateway.Application/Playback/UseCases/OpenSegment/OpenSegment.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Controllers/IdentityController.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Controllers/VoicesController.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Controllers/WaveformsController.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Http/HttpIdentityClient.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Http/ProxiedResults.cs`
- `src/Gateway/Shenok.Back.Gateway.Api/Playback/PlaybackPaths.cs`
- `tests/Gateway/Shenok.Back.Gateway.Api.Tests/IdentityAndMediaTests.cs`
- `tests/Gateway/Shenok.Back.Gateway.Api.Tests/PlaybackLinkTests.cs`

Modified:

- `ScanWaveform.cs`, `OpenPlaylist.cs`, `GatewayPorts.cs`, `GatewayLimits.cs`
- `HttpContentGateway.cs`, `Downstream.cs`, `DownstreamClients.cs`, `PlaybackLink.cs`
- `PagesController.cs`, `PlaylistsController.cs`
- `GatewayFakes.cs`, `ScanWaveformTests.cs`, `PageFollowProgressTests.cs`, `PublicRouteTests.cs`
- `Remainings.md`

No files were deleted. `VoiceUploadForm` was removed from `PagesController` because the upload action now binds `title` and `file` directly.

## Decisions

**Playlist before unlock, with no new Engagement field.** `RegisterScanResponse` still has no "already created" flag. The Gateway issues the playlist on every request, including a retry, and then calls `RegisterScan`. Engagement dedupes the unlock. One request issues the playlist once.

**Null waveform and empty guid are different.** A page-list issue omits `waveformId` from the JSON. `Guid.Empty` is sent, and Content treats that as not found. An empty guid on the playlist GET is 403 and does not call Content.

**Identity and creator responses stay raw.** `Downstream.ExchangeAsync` copies status, body, and a relative `Location`. Mapping those through the Gateway exception handler would replace Identity's `traceId`. A network failure is still 503. `Location` is accepted only when it is a relative path of at most 512 characters.

**Upload limit is enforced before the form reader.** `[ApiController]` turns Kestrel's size failure into a 400 validation problem (`Failed to read the request form. Request body too large.`). `RejectOversizedUpload` is a resource filter on the upload action. It returns 413 from `Content-Length` before the form value provider reads the body. `[RequestSizeLimit]` still raises that request's ceiling to 100 MB + 64 KB (`AudioAsset.MaxSourceSizeBytes` plus 64 KB), so a legal upload is not cut by Kestrel's 30 MB default. The Gateway project does not reference Content, so the limit is duplicated in `GatewayLimits`.

**Admin cannot start playback unless they are the owner or `CanPlay` is true.** That matches the page-list rule. Progress and page view still have their own admin path.

**Segment bytes are not copied into a `byte[]`.** The downstream response stream is returned as a `FileStreamResult` with range processing off, and the HTTP response is disposed with the stream.

## Verification

`dotnet test -warnaserror` on the two Gateway test projects:

- `Shenok.Back.Gateway.Application.Tests`: 29 passed, 0 warnings
- `Shenok.Back.Gateway.Api.Tests`: 94 passed, 0 warnings

The `slopwatch` CLI is not installed. I checked the Gateway source and tests for skipped facts, warning suppressions, empty catches, and `Task.Delay`. None of those were added.

## Still open

§5.6 hosting inputs, the Aspire AppHost, and the end-to-end Flows A–F are unchanged. Plan markdown files were not updated. A chunked upload with no `Content-Length` can still surface as the framework's 400 validation problem if it exceeds the limit while the form is read. The tested path is a declared `Content-Length`. Nothing was committed.

