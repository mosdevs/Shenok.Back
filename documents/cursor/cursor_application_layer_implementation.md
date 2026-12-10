# Application layer implementation
_Exported on 11/7/2026 at 11:32:45 GMT+3:30 from Cursor (3.28.7)_

---

**User**

@ContentPlan.md I am ready to complete application layer.  I would like you to implement this layer, ensuring optimal performance and security. Afterward, please let me know which files you have added, the specific role each file plays within my application, and how they contribute to the application's workflow. I need a detailed breakdown of exactly what has been added.

---

**Cursor**

I'll start from the content plan and the current Content service structure so the application layer matches the domain you already have.

The plan’s application slice is next. I’ll match Identity’s use-case shape and read the Content domain contracts before writing anything.

The domain rules are already in the aggregates. I’ll add the application layer around them: owner-or-admin checks, upload limits before any blob write, and playlist issuance that only returns signed segment URLs.

The Content application layer is in place and wired to the domain. `Shenok.Back.ContentService.Application` now references the domain, the shared application abstractions, and the waveform codec. The placeholder `Class1.cs` is gone. 22 application tests passed.

A creator request never carries the owner id or a storage key. `IContentCaller` supplies the user and roles. Admin may change any page. A content creator may change only a page they own. Upload size and content type are checked before anything is written to blob storage. Playback is an internal operation: the voice must be packaged, a scan must still be active, and every segment URL in the returned playlist is a short-lived HMAC gateway URL.

## Workflow

**Create and edit a page.** `CreatePage` stores the caller as `OwnerId` and saves a draft. `UpdatePageMetadata`, `ReorderVoices`, `ArchivePage`, and `GetPage` load that page, check access, then call the aggregate. `GetPage` and `GetVoice` return title, status, duration, and packaging state. They do not return playback URLs or blob keys.

**Add audio.** `UploadVoice` loads the page, checks ownership, rejects an archived page, then checks size (`1` through `100 MB`) and an allow-list of audio content types. The object key is `sources/` plus a new GUID, with no original file name. The blob is written only after those checks. `Voice.CreatePending` runs next. If the save fails, the new object is deleted. `AddVoiceToPage` loads the voice's current packaging status and calls `AddVoiceReference`. A published page can take a `Ready` voice only. `UpdateVoiceTitle` loads the page and passes its real archived flag into the domain.

**Package.** `PackageVoice` is internal and accepts only a voice id. Duration, playlist key, and segment prefix come from `IAudioPackager`. The packager is told the 60-minute cap. A longer probe marks the voice `Failed`. A voice that is already `Ready` is left alone, so a worker retry does not encode it again.

**Waveform.** `RegisterWaveform` checks the owner and rejects an archived page, or a voice that is not on the page, before it allocates a code. It stores the mapping and returns the 24 bar heights from `WaveformCodec`. If the code is already reserved, it tries another code. `RevokeWaveform` resolves the page that owns the target, checks the caller, then revokes. A second revoke becomes a conflict.

**Playback.** `IssuePlaylist` requires an internal caller. The voice must be `Ready` and listed on its page. When a waveform id is present, that mapping must be `Active` and must target that voice or that voice's page. An archived page is rejected for a new scan. The playlist text is read from private storage and rewritten so each segment is `https://…/audio/{voiceId}/segments/{name}?exp=…&sig=…`.

**Counters.** `ApplySubscriberDelta` and `IncrementPlayCount` accept the phase 6 command shape, then throw `CounterUpdateDeferredException`. They do not load `Page` or `Voice`, and they do not change a count.

## Files

### Project

| File | Role |
| :--- | :--- |
| `Shenok.Back.ContentService.Application.csproj` | References Domain, Application.Abstractions, WaveformCodec, FluentValidation, and DI abstractions. |
| `DependencyInjection.cs` | `AddContentApplication` registers the playlist signer, `TimeProvider`, and every `IUseCase`. |

The host still registers `PlaybackSigningSettings` and `IContentCaller`. Validators are picked up when the API scans this assembly, the same way Identity does it.

### Ports (`Common/Interfaces`)

| File | Role |
| :--- | :--- |
| `IUnitOfWork.cs` | One `SaveChanges` for the request. |
| `IContentCaller.cs` | User id, `Admin`, `ContentCreator`, and internal-service flag from trusted headers. |
| `IBlobStorage.cs` | Private put, delete, and bounded text read. A put must stop at the declared size. |
| `IAudioPackager.cs` | Probe and HLS package. Relative segment names only. No upload when duration exceeds the cap. |
| `IPlaylistSigner.cs` | Turns a relative playlist into signed gateway URLs. |

### Shared helpers (`Common`)

| File | Role |
| :--- | :--- |
| `PageAccess.cs` | Create requires creator or admin. Mutations require owner or admin. Reads allow the owner, an admin, or an internal caller. Playback and packaging require the internal flag. |
| `ContentMaps.cs` | Loads a page or voice, orders voices to match `Page.VoiceIds`, and builds the readiness map publish uses. Skips the voice query when the page has no episodes. |
| `ContentContracts.cs` | `PageResponse`, `VoiceSummary`, and `VoiceResponse`. No storage keys and no playback URLs. |
| `AudioContentTypes.cs` | Allow-list for uploaded audio types. Strips parameters and rejects control characters. |
| `AudioLimits.cs` | 60-minute package cap and 500 voices per page. Source size stays `AudioAsset.MaxSourceSizeBytes`. |
| `StorageKeys.cs` | Random `sources/{guid}` key. |
| `IdempotencyKey.cs` | Shape check for the later counter commands. |
| `WaveformCodeAlreadyUsedException.cs` | Infrastructure throws this when the unique code index rejects an insert and the new row is not left tracked. Register then allocates a different code. |

### Pages

| File | Role |
| :--- | :--- |
| `Pages/UseCases/CreatePage/CreatePage.cs` | Draft page owned by the caller. |
| `Pages/UseCases/UpdatePageMetadata/UpdatePageMetadata.cs` | Title, description, and cover while the page is not archived. |
| `Pages/UseCases/ReorderVoices/ReorderVoices.cs` | Same voice set, new order, capped at 500 ids. |
| `Pages/UseCases/PublishPage/PublishPage.cs` | Loads voices once and calls `Page.Publish`. A second publish becomes `ConflictException`. |
| `Pages/UseCases/ArchivePage/ArchivePage.cs` | Archives a draft or a published page. |
| `Pages/UseCases/GetPage/GetPage.cs` | Page plus ordered voice summaries. |

### Voices

| File | Role |
| :--- | :--- |
| `Voices/UseCases/UploadVoice/UploadVoice.cs` | Validates, writes the source, creates a `Pending` voice, and returns a receipt without the storage key. |
| `Voices/UseCases/AddVoiceToPage/AddVoiceToPage.cs` | Attaches that voice using its current packaging status. The voice must already belong to the page. |
| `Voices/UseCases/UpdateVoiceTitle/UpdateVoiceTitle.cs` | Renames a voice and passes the page's archived flag. |
| `Voices/UseCases/GetVoice/GetVoice.cs` | One voice, same fields as the page summary, with its page id. |
| `Voices/UseCases/PackageVoice/PackageVoice.cs` | Worker entry point. Pending success, failed retry, over-long failure, and a no-op when already `Ready`. |

### Waveforms, playback, counters

| File | Role |
| :--- | :--- |
| `Waveforms/UseCases/RegisterWaveform/RegisterWaveform.cs` | Allocates a code, stores the mapping, returns bar heights as integers `0`–`7`. |
| `Waveforms/UseCases/RevokeWaveform/RevokeWaveform.cs` | Owner or admin revoke. A second revoke is a conflict. |
| `Playback/PlaybackSigningSettings.cs` | Gateway base URL, HMAC key of at least 32 characters, and a lifetime of at most 15 minutes. Plain HTTP is accepted only on loopback. |
| `Playback/HlsPlaylistSigner.cs` | Rewrites an HLS media playlist. Rejects absolute URLs, `..`, unquoted `URI` attributes, and paths that still contain the blob prefix. |
| `Playback/UseCases/IssuePlaylist/IssuePlaylist.cs` | Internal signed playlist for a ready voice. Scan-driven calls also require an active matching waveform. |
| `Counters/CounterUpdateDeferredException.cs` | Tells the caller the count was not changed. |
| `Counters/UseCases/ApplySubscriberDelta/ApplySubscriberDelta.cs` | Internal `+1` / `-1` command reserved for phase 6. |
| `Counters/UseCases/IncrementPlayCount/IncrementPlayCount.cs` | Internal play command keyed by `PlaySessionId`, also reserved for phase 6. |

### Tests

`tests/Content/Shenok.Back.ContentService.Application.Tests` is in the solution. `Fakes.cs` is the in-memory caller, repositories, blob, and packager. `HlsPlaylistSignerTests.cs` checks signatures and rejected playlists. `ContentUseCaseTests.cs` covers ownership, publish, upload-before-blob, packaging, waveform round-trip, revoke, playback, and the deferred counters.

Infrastructure still has to implement `IUnitOfWork`, the repositories, blob storage, FFmpeg packaging, and the caller adapter from `X-User-Id` and `X-User-Roles`. The API can then call these use cases directly.

