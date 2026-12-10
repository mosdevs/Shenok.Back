# Domain test project overview
_Exported on 11/7/2026 at 10:40:46 GMT+3:30 from Cursor (3.28.7)_

---

**User**

 @ContentPlan.md let's start Domain Test project and test my domain. please tell me what test you wrote and each test doing what? I want to know what are my tests. then, give me the results and improvement suggestions based on the test results.

---

**Cursor**

I'll start from `ContentPlan.md` and the current domain model so the test project covers the right aggregates and behaviors. First I'm gathering the plan, project layout, and Graphify context.

Identity tests and the Content domain sources will set the pattern. Next I’ll pull Graphify context, existing test projects, and the aggregate code.

The Content domain isn’t in the solution yet. I’ll read the remaining value objects and Identity test style, then add the test project around that.

Graphify matches the current `Page`, `Voice`, `AudioAsset`, and `WaveformMapping` code. Next I’ll add the Identity-style xUnit project and cover the §4 domain rules.

The test project is in place. I’ll match Identity’s xUnit setup, add the Domain project to the solution, and write the §4 behavior tests.

Project wiring is done. Next I’ll add the test classes for the ContentPlan §4 rules and related domain invariants.

The Content domain test project is in place at `tests/Content/Shenok.Back.ContentService.Domain.Tests` (xUnit, Domain only, no database), matching Identity’s test style. I also added `Shenok.Back.ContentService.Domain` to `Shenok.Back.slnx` so the tests sit next to the real domain project.

**Result: 62 passed, 0 failed, 0 skipped.**

These tests lock the ContentPlan §4 rules: no publish without voices, no publish while any voice is `Pending`/`Failed`, reorder is a permutation, archive freezes order, packaging drives duration, revoke is not idempotent.

---

## What each test does

### `PageTests` — publish, reorder, archive, ownership

| Test | What it checks |
| :--- | :--- |
| `CreateDraft_starts_empty_as_draft_and_raises_created` | A new page is `Draft`, has no voices, keeps the owner/title, and raises `PageCreatedDomainEvent`. |
| `Publish_rejects_when_page_has_no_voices` | `Publish` on an empty page throws `PageHasNoVoicesException` and stays `Draft`. |
| `Publish_rejects_when_any_voice_is_pending_or_failed` | If any referenced voice is `Pending` or `Failed`, publish throws `VoiceNotReadyForPublishException`. |
| `Publish_rejects_when_a_referenced_voice_is_missing_from_readiness` | A voice on the page with no readiness entry is treated as not ready (`PackagingStatus` is null). |
| `Publish_succeeds_when_every_referenced_voice_is_ready` | All referenced voices `Ready` → status `Published` and `PagePublishedDomainEvent`. Extra readiness keys for voices **not** on the page are ignored. |
| `Publish_rejects_when_already_published` | A second publish throws `PageAlreadyPublishedException`. |
| `Publish_rejects_an_archived_page` | Archived pages throw `CannotPublishArchivedPageException`. |
| `Reorder_replaces_order_when_the_voice_set_is_unchanged` | Same ids, new order → order is replaced. |
| `Reorder_rejects_an_unknown_voice_id` | An id not on the page throws `InvalidVoiceOrderException`; original order is kept. |
| `Reorder_rejects_duplicate_ids` | Duplicate ids in the new list are rejected; original order is kept. |
| `Reorder_rejects_a_list_that_drops_a_voice` | A shorter list is rejected; original order is kept. |
| `Archive_freezes_episode_order_and_blocks_later_reorder` | After archive, reorder throws `PageArchivedException` and the voice list does not change. |
| `Archive_blocks_add_voice_update_metadata_and_a_second_archive` | Archived pages cannot add voices, edit metadata, or archive again. |
| `UpdateMetadata_is_allowed_on_a_published_page` | Title/description/cover can change after publish; status stays `Published`. |
| `AddVoiceReference_appends_and_rejects_a_duplicate` | Appends a new voice id; adding the same id twice throws `DuplicateVoiceOnPageException`. |
| `Published_page_can_still_receive_a_pending_voice` | **Documents current behavior:** a published page can still add a pending voice and stay `Published`. |
| `EnsureOwnedBy_rejects_a_different_owner` | Owner is allowed; anyone else throws `NotPageOwnerException`. |
| `Failed_voice_cannot_publish_the_page` | A real `Voice` in `Failed` cannot be used to publish the page. |

### `VoiceTests` — packaging and duration

| Test | What it checks |
| :--- | :--- |
| `CreatePending_has_no_duration_and_pending_packaging` | Factory starts `Pending`, duration is null, playlist is unset. |
| `CompletePackagingSuccess_sets_ready_status_and_duration` | Success sets `Ready`, duration, playlist/segment keys, and playback is allowed. |
| `CompletePackagingSuccess_rejects_non_positive_or_non_finite_duration` | `0`, `-1`, `NaN`, `∞` throw `InvalidDurationException`; voice stays pending. |
| `CompletePackagingFailure_marks_failed_and_clears_duration` | Failure → `Failed`, duration/playlist cleared, playback throws `AudioNotReadyException`. |
| `Failed_packaging_can_be_retried_to_ready` | **Documents current behavior:** Failed → Ready retry is allowed. |
| `CompletePackagingFailure_is_rejected_after_ready` | Ready → Failed is blocked (`InvalidPackagingTransitionException`). |
| `UpdateTitle_works_until_the_page_is_archived` | Title changes when `pageIsArchived: false`; archived flag throws and keeps the old title. |
| `EnsureReadyForPlayback_rejects_pending_audio` | Pending voices cannot be used for playback issuance. |
| `A_ready_voice_lets_the_page_publish` | End-to-end: a packaged voice is enough for `Page.Publish`. |

### `AudioAssetTests` — source upload and packaging transitions

| Test | What it checks |
| :--- | :--- |
| `PendingUpload_stores_source_fields_and_starts_pending` | Trims keys, allows size `0`, starts `Pending` with no playlist. |
| `PendingUpload_rejects_a_negative_size` | Negative size throws `InvalidAudioAssetException`. |
| `PendingUpload_rejects_a_blank_source_key` | Null/empty/whitespace source key is rejected. |
| `PendingUpload_rejects_a_blank_content_type` | Null/empty/whitespace content type is rejected. |
| `PendingUpload_rejects_keys_and_content_types_that_are_too_long` | Enforces 1024 / 255 character limits. |
| `MarkPackagingReady_requires_playlist_and_segment_fields` | Ready requires both keys; they are trimmed. |
| `MarkPackagingReady_rejects_blank_package_keys` | Empty playlist or segment prefix is rejected; status stays `Pending`. |
| `MarkPackagingReady_cannot_run_twice` | Ready → Ready throws; original playlist is kept. |
| `MarkPackagingFailed_is_allowed_only_from_pending` | Pending → Failed works; Ready → Failed and Failed → Failed throw. |
| `Failed_asset_can_transition_to_ready` | Failed → Ready is allowed (retry path). |

### `WaveformMappingTests` — register / revoke / scan playback

| Test | What it checks |
| :--- | :--- |
| `RegisterForPage_creates_an_active_mapping_and_raises_registered` | Register is `Active`, stores code/target/layout, raises `WaveformRegisteredDomainEvent`, and `EnsureActiveForPlayback` succeeds. |
| `RegisterForVoice_targets_the_voice_id` | Voice registrations use `WaveformTargetType.Voice` and the voice’s Guid. |
| `Register_rejects_an_archived_page` | `pageIsArchived: true` throws `CannotRegisterWaveformOnArchivedPageException`. |
| `Register_rejects_an_empty_target_id` | `Guid.Empty` is rejected. |
| `Many_active_mappings_may_share_a_target` | Two different codes can both be active on the same page. |
| `Revoke_makes_the_mapping_inactive_and_raises_revoked` | Revoke → not active, `WaveformRevokedDomainEvent`, `EnsureActiveForPlayback` throws `WaveformNotActiveException`. |
| `Second_revoke_throws` | Second revoke throws `WaveformAlreadyRevokedException` (not idempotent). |

### `ValueObjectTests` — ids and small types

| Test | What it checks |
| :--- | :--- |
| `PageTitle_trims_and_rejects_blank_or_oversized_values` | Trim, reject empty, reject over 200 chars. |
| `PageDescription_allows_blank_and_rejects_oversized_values` | Blank becomes `""`; over 4000 chars throws. |
| `CoverImageUrl_requires_an_absolute_http_or_https_url` | Null/blank → null; `ftp` and relative URLs throw; https is accepted. |
| `VoiceTitle_trims_and_rejects_blank_values` | Same trim/empty rules as page title. |
| `WaveformCode_must_be_a_positive_40_bit_integer` | `1` and max 40-bit value work; `0`, negative, and overflow throw. |
| `LayoutVersion_only_allows_version_1` | `From(1)` is `V1`; `0` and `2` throw. |
| `Typed_ids_reject_an_empty_guid` | `PageId` / `OwnerId` / `VoiceId` / `WaveformId` reject `Guid.Empty`. |

### `CounterTests` — projection rows, not aggregates

| Test | What it checks |
| :--- | :--- |
| `PageCounter_starts_at_zero_subscribers` | Created with `SubscriberCount = 0`. |
| `VoiceCounter_starts_at_zero_plays` | Created with `PlayCount = 0`. |

There are no increment methods on these types, so the tests only lock the starting state.

---

## Results

```
Passed: 62  Failed: 0  Skipped: 0
```

Every ContentPlan §4 rule is green at the domain level:

- Cannot publish with zero voices
- Cannot publish while any voice is `Pending` or `Failed`
- Publish works when every referenced voice is `Ready`
- Reorder is the same voice set, new order only
- Archive freezes episode order (reorder/add/metadata blocked)
- Pending → Ready writes duration; Failed blocks publish
- Waveform register is active; revoke deactivates; second revoke throws
- `AudioAsset` invariants and transitions hold

---

## Improvement suggestions from what the tests actually showed

These are not failing tests. They are behaviors the suite now locks in, and a few of them fight the phase 2 exit rules.

**1. A published page can still gain a `Pending` voice.**  
`Published_page_can_still_receive_a_pending_voice` passed. `AddVoiceReference` only checks “not archived,” so a live published page can hold a pending or failed episode. Phase 2 says a page cannot publish while any voice is `Pending`/`Failed`. That rule is only enforced at `Publish()`, not kept as an invariant afterward.

Suggestion: either block `AddVoiceReference` unless the page is `Draft`, or require a new voice to be `Ready` before it can be attached to a `Published` page. Application-layer publish checks will not catch this after the first publish.

**2. Failed packaging can be retried; Ready packaging cannot fail.**  
`Failed_packaging_can_be_retried_to_ready` passed. `CompletePackagingFailure_is_rejected_after_ready` also passed. That retry path is useful, but it is implicit (`MarkPackagingReady` allows any non-Ready status). Ready → Failed is impossible, so a later packager fault cannot be recorded.

Suggestion: make retry explicit (for example `RetryPackaging` from `Failed` only), and decide whether `Ready` → `Failed` should exist for operational failures.

**3. Archive / ownership flags are caller-supplied booleans.**  
`Voice.UpdateTitle(..., pageIsArchived)` and `WaveformMapping.Register(..., targetPageIsArchived)` trust the application. The domain cannot see the `Page`. A wrong `false` bypasses archive protection.

Suggestion: keep this for now (aggregates stay small), but the application use cases must load the page and pass the real status. A domain test cannot catch a lying caller.

**4. Size `0` is a valid pending upload.**  
Domain allows `SizeBytes >= 0`. The 100 MB cap from the plan is not a domain rule. That is fine if Application validates size before `Voice.CreatePending`, but there is no domain guard if a use case forgets.

**5. `Publish` is not idempotent.**  
A second publish throws. That is consistent, but the use case should treat “already published” as a conflict rather than retrying `Publish()`.

**6. Counters cannot be incremented in domain.**  
By design. Do not add increment methods on `Page`/`Voice` later; phase 6 should stay on guarded SQL.

If you want the next slice, I would tighten `AddVoiceReference` so a published page cannot pick up a non-ready voice, then add a test that the old “published + pending” path now throws.

