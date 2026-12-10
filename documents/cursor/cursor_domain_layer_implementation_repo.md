# Domain layer implementation report
_Exported on 11/8/2026 at 14:00:01 GMT+3:30 from Cursor (3.29.9)_

---

**User**

read @EngagementPlan.md . I want to implement the domain layer for this service. You will likely also need to work on the 'shared' project—making some changes and adding files. Go ahead and do that. Follow @.cursor/rules/corerules.mdc @.cursor/rules/doingphases.mdc Once you’re done, please provide me with a report on the work you’ve carried out. I intend to use this report as a document for those who will be maintaining and developing the code in the future.

---

**Cursor**

I'll start by reading the engagement plan and the engineering rules, then map the existing domain and shared projects before changing anything.

The plan stops at the domain slice: kernel reference, identifiers, four aggregates, events, repositories, and domain tests. I’ll inspect Content’s domain and the shared kernel so Engagement follows the same shapes.

The domain slice is the four aggregates, their ids, and tests. SharedKernel already has the aggregate base; I’ll make its id virtual so a composite key can be rebuilt from the stored columns, which is what Engagement’s relationship and listening-record identities need.

The shared-kernel comment names Entity Framework, which does not belong on the aggregate base. I’ll describe the composite-id hook in domain terms instead.

The Engagement domain slice is in place and the domain tests are green. Application, infrastructure, and API were left as they are. The next slice is still §5.

## What this slice owns

Engagement now has four aggregates. Each one changes state only through methods, and the methods that can be repeated return `bool` or `ProgressReport` when the repeated call changes nothing. A second unlock, a second follow, a second unfollow, and an ignored progress tick do not throw.

| Aggregate | Identity | What it remembers | What a repeated call does |
| :--- | :--- | :--- | :--- |
| `UserPageRelationship` | `(UserId, PageId)` | follow flag, `FollowedAt`, `UnlockedAt` | `Unlock`, `Follow`, and `Unfollow` return `false` and leave the stored timestamps |
| `ListeningRecord` | `(UserId, VoiceId)` | position in seconds, sticky `IsCompleted`, `LastPlayedAt` | A report that changes neither position nor completion returns `Accepted: false` |
| `ScanReceipt` | client `ScanId` | the ids plus the frozen reply (`Unlocked`, `IsFollowing`, `PromptFollow`, resume position) | No method can change a receipt |
| `PlaySession` | client `PlaySessionId` | `Counted` | `AcceptFirstReport` returns `true` once |

`UserId`, `PageId`, `VoiceId`, and `WaveformId` are Engagement records around a `Guid`. They follow the same shape as Content's `PageId`: private constructors, `From`, `New` for tests, and `ToString`. An empty `Guid` throws `ArgumentException`. `ScanId` and `PlaySessionId` have `From(string)` only. The value is trimmed, then it must be 1–64 characters. `PlaybackPosition` is whole seconds, zero or greater. Engagement does not know the voice duration, so there is no upper bound.

Subscriber count and play count stay in Content. This domain does not store them, and there is no domain service that increments them.

## Behavior the next slice has to keep

**Relationship.** `Start` clears follow and unlock and raises nothing. `Unlock` sets `UnlockedAt` to `DateTime.UtcNow` once and raises `PageUnlockedDomainEvent` once. `Follow` and `Unfollow` do not read or write `UnlockedAt`. `Follow` after `Unfollow` follows again and raises `PageFollowedDomainEvent` again. That second event is what lets phase 6 add the subscriber back.

**Listening.** `Start` is position `0`, not completed, `LastPlayedAt` null, and it raises nothing. Scan does not call `Start`. The first accepted progress report does, and that decision belongs to the use case in §5.

`ReportProgress` applies two independent rules:

- A smaller position is stored only when `isSeek` is true. An equal position is not a change.
- `completed: true` sets `IsCompleted`. A later `completed: false` leaves it true. `VoiceCompletedDomainEvent` is raised only on the false-to-true transition, and `NewlyCompleted` is true only then.
- A backward report with `isSeek` false still applies `completed: true`. The position stays, and the report is accepted because completion changed.
- `LastPlayedAt` moves only when the report is accepted.

**Play session.** `Open` starts with `Counted` false. `AcceptFirstReport` sets it and raises `VoicePlayedDomainEvent` once. The use case must call that method only after `ReportProgress` returned `Accepted: true`. An ignored tick must not open a session and must not count a play. That cross-aggregate rule is an application test in §8. The domain tests lock each half.

**Scan receipt.** `Record` copies the snapshot it is given and sets `CreatedAt`. A later follow or seek must not change what a retried `scanId` returns. The duplicate-id race is a database primary key plus a reload in the use case. The aggregate has no method for it.

**Events.** Five sealed types derive from `DomainEvent`. No handlers are registered. `PageFollowedDomainEvent` carries `(UserId, PageId)`. `VoicePlayedDomainEvent` carries `PlaySessionId`. Those pairs are the phase 6 idempotency keys. `PageUnlockedDomainEvent` and `VoiceCompletedDomainEvent` are raised so the fact exists. Nothing consumes them in this phase.

## Shared kernel

`AggregateRoot<TId>`, `DomainEvent`, and `DomainException` were already in `Shenok.Back.SharedKernel`. Engagement references that project and does not declare a second aggregate base. No new shared files were added.

One change was required. `AggregateRoot.Id` is now `virtual`. `UserPageRelationship.Id` and `ListeningRecord.Id` rebuild the pair from the column properties every time they are read. Persistence can ignore `Id` and map `(user_id, page_id)` or `(user_id, voice_id)` as the real primary key. After a row is loaded, `Id` still matches those columns. `ScanReceipt` and `PlaySession` keep the stored id, the same way `Page` does. Content's 68 domain tests and Identity's 18 domain tests passed after the property became virtual.

The constructor `AggregateRoot(TId id)` assigns `Id`. An override of the setter therefore runs during that constructor and may only assign fields. The two composite aggregates avoid that path: they use the parameterless constructor and set `UserId` and `PageId` or `VoiceId` in the body.

## Decisions worth keeping

- **Local ids.** Engagement does not reference the Identity or Content projects. The same `Guid` can exist in both services under different CLR types. Mapping from the request `Guid` happens later, in the use case, through `From`.
- **Idempotent methods return false.** Expected repeats are normal HTTP 200 paths. `DomainException` is reserved for input the type cannot represent: a blank scan id, a too-long play session id, a negative position. Those become HTTP 400 through the existing middleware. Empty `Guid` ids still throw `ArgumentException`, matching Content. The §5 validators need to reject `Guid.Empty` before `From`, because the middleware currently maps `ArgumentException` to HTTP 500.
- **Private parameterless constructors** on the `Guid` ids, `ScanId`, `PlaySessionId`, and `PlaybackPosition` exist so EF can materialize them later. `From` remains the path that enforces the rule.
- **`ProgressReport` is a `readonly record struct`.** It is a result value, not an aggregate and not a row.
- **Timestamps come from `DateTime.UtcNow` inside the method that changes state**, the same way `Page.CreateDraft` does. There is no clock port.
- **Akka stays out of this service.** These writes are short requests. The single writer is the Postgres primary key described in the plan. Domain failures are exceptions, not supervision restarts.
- **Repository interfaces take `CancellationToken` and return null when the row is missing.** `IListeningRecordRepository.ListAsync` omits voice ids that have no row. An empty voice-id list returns an empty list. Filling those gaps with position `0` is `GetListeningState`'s job. `IScanReceiptRepository` has no update method.

## Files

**Modified**

- `src/Shared/Shenok.Back.SharedKernel/AggregateRoot.cs` — `Id` is virtual
- `src/Services/Engagement/Shenok.Back.EngagementService.Domain/Shenok.Back.EngagementService.Domain.csproj` — reference to SharedKernel
- `Shenok.Back.slnx` — domain test project under `/tests/Engagement/`

**Deleted**

- `src/Services/Engagement/Shenok.Back.EngagementService.Domain/Class1.cs`

**Created in the domain project**

- `Aggregates/UserPageRelationships/` — `UserId`, `PageId`, `UserPageRelationshipId`, `UserPageRelationship`
- `Aggregates/ListeningRecords/` — `VoiceId`, `ListeningRecordId`, `PlaybackPosition`, `ProgressReport`, `ListeningRecord`
- `Aggregates/ScanReceipts/` — `WaveformId`, `ScanId`, `ScanReceipt`
- `Aggregates/PlaySessions/` — `PlaySessionId`, `PlaySession`
- `DomainEvents/` — `PageUnlocked`, `PageFollowed`, `PageUnfollowed`, `VoicePlayed`, `VoiceCompleted`
- `Exceptions/EngagementExceptions.cs` — `InvalidScanIdException`, `InvalidPlaySessionIdException`, `NegativePlaybackPositionException`
- `Repositories/` — the four repository interfaces

**Created tests** (`tests/Engagement/Shenok.Back.EngagementService.Domain.Tests`, xUnit, `net10.0`, domain project only)

| Test | What it locks |
| :--- | :--- |
| `Unlock_twice_keeps_the_original_UnlockedAt_and_raises_once` | Second unlock returns false, keeps a planted timestamp, and leaves one `PageUnlockedDomainEvent`. `Start` begins with both flags clear. |
| `Follow_then_Unfollow_leaves_UnlockedAt_set` | Unfollow does not clear unlock. |
| `Follow_on_an_unlocked_relationship_keeps_UnlockedAt` | Follow after unlock sets `IsFollowing` and keeps the unlock timestamp. |
| `Unlock_on_a_followed_relationship_keeps_IsFollowing` | Unlock after follow sets `UnlockedAt` and keeps follow. |
| `Follow_twice_raises_PageFollowedDomainEvent_once` | Second follow returns false and does not move `FollowedAt`. |
| `Unfollow_when_not_following_returns_false_and_adds_no_event` | Unfollow on a new relationship is a no-op. |
| `Unfollow_clears_IsFollowing_and_FollowedAt` | Unfollow clears both follow fields, raises one event, and a second call adds nothing. |
| `Follow_after_Unfollow_follows_again` | A later follow is a new transition and raises a second `PageFollowedDomainEvent`. |
| `Id_is_rebuilt_from_the_user_and_page_columns` | Writing the two column properties changes `Id`. This is the load path. |
| `Greater_position_updates_Position_and_LastPlayedAt_and_is_accepted` | Forward playback is accepted. `LastPlayedAt` is UTC. `Start` is position 0. |
| `Smaller_position_without_seek_leaves_Position_and_LastPlayedAt_and_is_not_accepted` | A backward tick without seek is ignored, including a planted `LastPlayedAt`. |
| `Smaller_position_with_seek_stores_the_smaller_position_and_is_accepted` | An explicit seek may move backward. |
| `Completed_stays_true_and_VoiceCompletedDomainEvent_is_raised_once` | A later `completed: false` stays completed. A forward position still applies. The event fires once. |
| `Backward_non_seek_with_completed_true_sets_completion_without_rewinding` | Completion applies even when the position is ignored, and the report is accepted. |
| `Same_position_without_a_completion_change_is_not_accepted` | Position 0 on a new record, and a seek to the current position, are both ignored. |
| `Id_is_rebuilt_from_the_user_and_voice_columns` | Listening-record identity follows the two columns. |
| `AcceptFirstReport_counts_once_and_raises_VoicePlayedDomainEvent_once` | The play event carries the session, user, and voice. The second call returns false. |
| `Record_keeps_the_snapshot_it_was_given` | Every stored field matches the arguments, `CreatedAt` is UTC, there are no events, and the type declares no public instance method that could change the snapshot. |
| `ScanId_and_PlaySessionId_reject_empty_or_whitespace` | Null, empty, spaces, and a tab throw the matching domain exception. |
| `ScanId_and_PlaySessionId_trim_and_reject_a_65_character_string` | Trim happens before the length check. 64 characters are accepted. 65 are rejected. |
| `PlaybackPosition_rejects_a_negative_value_and_accepts_zero` | `-1` throws `NegativePlaybackPositionException` and keeps the value. `0` and `int.MaxValue` are accepted. |
| `Guid_ids_reject_empty_and_composite_ids_equate_by_pair` | Empty guids throw `ArgumentException`. Two composite ids with the same pair are equal. |

The timestamp tests write a fixed `DateTime` into the private setter before the second call. Two `DateTime.UtcNow` calls in the same tick can be equal, so a buggy second write could otherwise pass.

## Verification

| Project | Result |
| :--- | :--- |
| `Shenok.Back.EngagementService.Domain.Tests` | 25 passed, 0 failed, 0 warnings |
| `Shenok.Back.ContentService.Domain.Tests` | 68 passed, 0 failed. A clean rebuild reported 0 compiler warnings. |
| `Shenok.Back.IdentityService.Domain.Tests` | 18 passed, 0 failed, 0 warnings |

No database is involved. The new files contain no skipped tests, warning suppressions, empty catches, or delays. Slopwatch is not installed in this repo, so that check was a direct search.

## Left for later, on purpose

§1.2 through §1.4c and §5 through §9 are untouched. The application scaffold folders, the infrastructure `Class1`, and the API weather-forecast host are still there. The plan moves those when those sections start.

When §6 maps these types, ignore `Id` on the relationship and the listening record, use the two columns as the key, and convert `ScanId` and `PlaySessionId` as `varchar(64)` using `MaxLength`. The private parameterless constructors are the materialization hook. Do not read `Id` on a composite aggregate until both column properties are set. The getter builds the pair from them and rejects a null component.

`xmin`, the unique-violation reload, `IContentCounters`, and `Engagement:AutoFollowOnScan` are not in this slice. A duplicate `scanId` is not yet enforced by anything except the type having nowhere to update a stored receipt.

