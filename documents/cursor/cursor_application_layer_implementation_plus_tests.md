# Application layer implementation
_Exported on 11/7/2026 at 11:53:29 GMT+3:30 from Cursor (3.28.7)_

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

---

**User**

does this layer need a test project (ApplicationTest)? if yse, fo it

---

**Cursor**

The application layer should have its own test project, because those rules sit above the domain: who can call a use case, what is checked before a blob write, and how a playlist is signed. I’ll confirm the project that was added and fill anything it still misses.

---

**User**

make and complete tests of application layer and give me the result and as full guide of test you've done. give me description of each tests and at last step, give me improvement suggestions according to test results. 

---

**Cursor**

The application test project is already in the solution. I’ll compare it with every use case, fill the gaps, then run the suite and write up each test with what the results imply.

The suite already covers the main security paths. I’ll add the missing use cases—reads, archive, reorder, upload success, packaging retry, and playback edge cases—then run the full project.

All **49** application tests passed, with **0** warnings, in about **0.8 seconds**. They live in `Shenok.Back.ContentService.Application.Tests` and run against in-memory fakes, so they exercise the use cases without Postgres, blob storage, or FFmpeg.

```text
dotnet test tests/Content/Shenok.Back.ContentService.Application.Tests
```

## Playlist signing — `HlsPlaylistSignerTests`

These tests lock the rule that an issued playlist contains only short-lived gateway URLs.

| Test | What it checks |
| :--- | :--- |
| `Sign_rewrites_segments_and_map_uris_with_a_verifiable_signature` | A media playlist and an `#EXT-X-MAP` URI become two `https://gateway.example/audio/{voiceId}/segments/...` URLs. The blob prefix `hls/packagesegment` is gone. Each `sig` matches `PlaybackSignature` for that path and a 10-minute expiry. |
| `Sign_rejects_a_playlist_that_could_leak_or_escape` (`https://blob.example/seg.ts`) | An absolute segment URL is rejected. |
| Same test (`../secret.ts`) | A parent-directory segment is rejected. |
| Same test (`/secret.ts`) | A root-absolute segment is rejected. |
| Same test (`URI=secret.key` without quotes) | An unquoted HLS `URI` attribute is rejected. |
| Same test (`not a playlist`) | A body that does not start with `#EXTM3U` is rejected. |
| `Settings_reject_a_non_loopback_http_gateway_and_a_short_key` | `http://cdn.example` and a short signing key throw. `http://localhost:5000` is accepted. |

## Pages, voices, waveforms, playback — `ContentUseCaseTests`

| Test | What it checks |
| :--- | :--- |
| `Create_page_uses_the_caller_as_owner` | The saved draft owner is the caller. The request has no owner field. One save. |
| `Listener_cannot_create_a_page` | A caller who is neither creator nor admin gets `ForbiddenException`. Nothing is saved. |
| `Admin_can_update_a_page_they_do_not_own` | Admin changes the title. The original owner id stays. |
| `Publish_rejects_a_pending_voice_and_maps_a_second_publish_to_conflict` | A pending episode blocks publish and skips the save. After that voice is `Ready`, publish succeeds. A second publish is `ConflictException`. |
| `Upload_checks_the_page_before_writing_a_blob` | Archived page, a non-owner, and size `0` all fail before `Put`. |
| `Upload_stores_a_random_key_and_deletes_it_when_save_fails` | The key is `sources/{guid}` and does not contain the episode title. A failed save deletes that object. |
| `Published_page_rejects_a_pending_voice` | Adding a pending voice to a published page throws and does not save. |
| `Package_uses_the_probed_duration_and_skips_a_ready_voice` | Duration `12.5` comes from the packager, with the 60-minute cap passed in. A 60-minute-plus probe marks the voice `Failed`. A voice that is already `Ready` does not call the packager again. |
| `Package_is_internal` | A normal creator cannot start packaging, and the packager is not called. |
| `Register_returns_bars_that_decode_to_the_assigned_code` | Page registration returns 24 bar heights. Decoding them returns code `7`. |
| `Register_does_not_allocate_for_an_archived_page_or_a_voice_that_is_not_attached` | Both cases fail before a code is allocated. |
| `Register_retries_when_the_code_is_already_reserved` | The first code is rejected, the second (`8`) is stored. |
| `Revoke_is_owner_scoped_and_a_second_revoke_conflicts` | The owner revokes once. The next call conflicts. A stranger cannot revoke another active mapping. |
| `Issue_playlist_signs_an_active_scan_and_rejects_a_revoked_or_foreign_mapping` | An active page mapping is signed and the playlist storage key is absent. A revoked mapping and a mapping for another page are rejected. The blob is not read again. A non-internal caller is forbidden. |
| `Counter_commands_do_not_change_counts` | A valid subscriber `+1` and a valid play command throw `CounterUpdateDeferredException`. Delta `5` conflicts. A non-internal caller is forbidden. |

## Page lifecycle — `PageLifecycleTests`

| Test | What it checks |
| :--- | :--- |
| `Admin_can_create_a_page_without_the_creator_role` | Admin can create a draft and the cover URL is stored. The owner is still that admin. |
| `Create_rejects_a_missing_caller_id` | `Guid.Empty` is `UnauthorizedException`. Nothing is saved. |
| `Get_page_returns_voices_in_episode_order_for_the_owner_and_an_internal_caller` | Voices come back in page order, with packaging status and no playback URL. An internal caller can read the same page. |
| `Get_page_hides_another_creators_page_and_a_missing_id` | Another creator gets `ForbiddenException`. An unknown id and an empty id are `NotFoundException`. |
| `Get_page_fails_when_an_episode_row_is_missing` | A page that points at a voice the repository cannot load is `NotFoundException`. |
| `Stranger_cannot_update_metadata_and_an_archived_page_stays_unchanged` | A non-owner is forbidden. An archived page throws `PageArchivedException` and keeps the title `Show`. |
| `Archive_freezes_the_page_and_a_second_archive_is_rejected` | The first call returns `Archived`. The second throws and does not save again. |
| `Reorder_replaces_only_the_episode_sequence` | `[second, first]` is returned in that order. A duplicated id throws `InvalidVoiceOrderException` and does not save. |
| `Publish_with_no_voices_does_not_save_and_a_stranger_cannot_publish` | An empty page throws `PageHasNoVoicesException`. A stranger is forbidden. The page stays `Draft`. |
| `Publish_treats_a_missing_voice_row_as_not_ready` | A page that references a ready voice which is not in the voice repository cannot publish. |

## Voice workflow — `VoiceWorkflowTests`

| Test | What it checks |
| :--- | :--- |
| `Upload_creates_a_pending_voice_under_a_random_key` | Title is trimmed, `audio/wav; charset=binary` is stored as `audio/wav`, status is `Pending`, and the receipt type has no storage-key property. The stored key matches the blob put. |
| `Upload_rejects_a_disallowed_type_an_oversized_claim_and_a_short_stream` | `text/html`, a size above 100 MB, and a stream shorter than the declared size all fail before `Put`. |
| `Admin_can_upload_to_a_page_they_do_not_own` | Admin upload is allowed. The voice stays on that page and starts `Pending`. |
| `Add_voice_appends_a_pending_episode_and_rejects_another_pages_voice` | A draft accepts a pending voice. Adding it again conflicts. A voice from another page conflicts. Only the first call saves. |
| `Update_title_uses_the_loaded_archive_flag` | The title changes while the page is a draft. After archive, the domain rejects the rename and the previous title remains. A stranger is forbidden. |
| `Get_voice_returns_packaging_state_without_a_playback_url` | Owner and internal caller see id, page, duration, and `Ready`. The response type has no playlist key and no audio URL. A stranger is forbidden. An unknown id is not found. |

## Packaging and playback — `PackageAndPlaybackTests`

| Test | What it checks |
| :--- | :--- |
| `Package_failure_marks_pending_failed_and_a_later_success_retries` | A packager failure moves `Pending` to `Failed` and clears duration. The next success uses the retry transition and stores duration `40`. |
| `A_second_package_failure_leaves_the_failed_voice_unchanged` | The packager runs again, the voice stays `Failed`, and nothing is saved. |
| `Issue_playlist_without_a_scan_signs_the_ready_voice` | A null waveform id is a direct play. The body is signed, the storage key is absent, and the HMAC verifies. |
| `Issue_playlist_rejects_pending_audio_and_a_voice_that_is_not_attached` | Pending audio throws `AudioNotReadyException`. A ready voice that was never added to the page is forbidden. The blob is not read. |
| `A_new_scan_of_an_archived_page_is_rejected_and_a_non_scan_play_still_signs` | Scan-driven playback of an archived page is forbidden and does not read the blob. Playback without a waveform still returns a signed playlist. |
| `An_empty_waveform_id_is_not_treated_as_a_direct_play` | `Guid.Empty` is `NotFoundException`, not a scan-free play. |

## Waveforms — `WaveformAccessTests`

| Test | What it checks |
| :--- | :--- |
| `Register_for_an_attached_voice_encodes_that_voice` | The mapping target is that voice. Layout version is `1`. The bars decode to the assigned code. |
| `A_stranger_cannot_register_and_a_bad_target_type_does_not_allocate` | A non-owner is forbidden. Target type `"0"` conflicts. The allocator is not called. |
| `Revoke_a_voice_waveform_checks_the_voice_page_owner` | Revoke loads the voice, then the page, and the owner can revoke. An unknown waveform id is not found. |

## Counters and validators — `CounterAndValidatorTests`

| Test | What it checks |
| :--- | :--- |
| `Unfollow_and_play_commands_are_accepted_then_left_unchanged` | Delta `-1` with a well-formed key is deferred, so the count is not reduced. A key containing a space conflicts. An empty play-session id is not found. A non-internal play command is forbidden. |
| `Validators_reject_empty_ids_bad_audio_and_an_oversized_order` | Blank title, `text/html`, size `0`, and size over 100 MB fail validation. `audio/wav; charset=binary` passes. Target type must be `Page` or `Voice`. An empty voice id and an empty waveform id fail. Subscriber delta `5` fails. A reorder longer than 500 ids fails. |

## What the green run supports

The application rules that matter for phase 2 hold under these fakes: owner-or-admin mutations, upload checks before blob writes, publish only when every referenced voice is ready, revoked and foreign waveforms cannot issue playback, and signed segment URLs are the only playlist output. Counter commands do not change a count.

## Improvements the results point to

The suite is green because the use cases match their fakes. These are the holes that green run does not close:

1. **Real adapters are still unproven.** Nothing here hits Postgres, Azurite, or FFmpeg. The next infrastructure tests should cover a duplicate `WaveformCode` becoming `WaveformCodeAlreadyUsedException`, a blob put that stops at the declared size, and a packager that returns a relative playlist plus a probed duration.
2. **The packaging race is untested.** `PackageVoice` reloads the voice when `InvalidPackagingTransitionException` is thrown during save. Two workers finishing the same voice need a test where the first save throws that exception and the reloaded voice is already `Ready`.
3. **Upload cleanup has one untested branch.** The test covers a failed save followed by a successful delete. It does not cover the delete also failing, which should surface as an `AggregateException` containing both errors.
4. **Code allocation is only retried once.** The success path tries a second code. The conflict after three exhausted attempts is not asserted.
5. **Phase 6 will replace the counter tests.** Today a valid command is required to throw. When the guarded SQL exists, those tests should apply the same idempotency key twice and assert the count moves once, and that unfollow at zero stays zero.
6. **Validator coverage is a sample.** Create, upload, register, playback, counters, and reorder are checked. Publish, archive, get, and update validators are the same empty-id rule and are not listed individually. The API filter that runs them is not in this project yet, so a later API test should send one invalid body and expect a 400 problem response.

---

**User**

apply the improvements and give me result. after that, update ContentPlan.md file and at last step, tell me can I go ahaed and complete next layer (infrastructure) ?

---

**Cursor**

The application-test gaps are the ones I can close here: the packaging race, failed blob cleanup, exhausted waveform-code retries, and the validators that were only sampled. Adapter and phase-6 counter checks stay on the later layers, and I’ll record those in the plan.

**53 application tests passed, 0 warnings**, in about 0.8 seconds. `ContentPlan.md` now marks the application layer done and points §6 at Infrastructure.

## What the new tests locked

| Test | Result |
| :--- | :--- |
| `Package_returns_ready_when_save_loses_the_race_and_rethrows_when_reload_is_not_ready` | A save that throws `InvalidPackagingTransitionException` returns the voice when the reload is `Ready`. If that reload finds nothing, the same exception is thrown again. |
| `Upload_reports_both_failures_when_save_and_delete_fail` | A failed save plus a failed blob delete comes back as an `AggregateException` containing both the database error and the blob error. |
| `Register_conflicts_after_three_reserved_codes` | Three reserved codes produce `ConflictException` ("A waveform code could not be allocated."). Nothing is saved. |
| `Reorder_rejects_more_than_the_voice_cap_before_it_saves` | 501 voice ids conflict inside the use case, even with no validator running. |
| `Validators_reject_empty_ids_bad_audio_and_an_oversized_order` | Also covers publish, archive, get page, get voice, package, add voice, update title, and update metadata. |

These stayed where they belong, and the plan now says so:

- Postgres, blob size limits, and FFmpeg are §8 infrastructure tests.
- Applying the same counter key twice is phase 6. The use cases still throw `CounterUpdateDeferredException`.
- The HTTP validation filter arrives when the API calls `AddShenokApi` on this assembly.

## Can you start Infrastructure?

Yes. The application contracts are stable enough to implement.

Start §6 with these rules already fixed by the tests:

- `ContentDbContext` implements `IUnitOfWork`. A duplicate `WaveformCode` throws `WaveformCodeAlreadyUsedException` and does not leave the new mapping tracked.
- `IBlobStorage.PutAsync` stops at the declared size.
- `IAudioPackager` returns a probed duration and a relative playlist, and does not keep artifacts longer than 60 minutes.
- Create the `PageCounter` and `VoiceCounter` tables. Do not increment them.
- Register `IContentCaller` from `X-User-Id` and `X-User-Roles`, and register `PlaybackSigningSettings`, when you wire the host.

Two foundation leftovers can go in the same pass: point Infrastructure at Application and Domain, and remove the legacy `Shenok.ContentService.Domain` project from the solution.

