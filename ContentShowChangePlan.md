# Content show change

This file is the implementation guide for the home catalog, the library, favorites, user playlists, and downloads. Follow the phases in order. Finish the tests in a phase before starting the next one.

It replaces the discovery rule in [scope.md](scope.md) (decision 9 and the "no public catalog" event row) and the "do not build a public catalog or search" line in [plan.md](plan.md).

## Decisions locked in

- Home cards are published pages: id, title, cover. A tap opens the page. Drafts stay owner-or-admin only. Archived pages stay out of the feed and out of stranger playback.
- Play works for any verified listener on a published page. The Gateway still issues the short-lived signed HLS playlist. Blobs stay private.
- If that listener has not unlocked the page, the playback response adds a notice. Book name is the page title. The link is `GET /store/products/{pageId}`. After a scan sets `UnlockedAt`, the same play call omits the notice.
- The store route only identifies the product and returns `available: false`. No checkout.
- Library lists followed pages. Favorites, user playlists, and downloads are new Engagement data. They do not reuse `IsFollowing` or the HLS `playlist.m3u8` route.
- Downloads and Pending Downloads are one record with status `Pending` or `Completed`. Creating one does not copy the audio or mint a permanent URL.
- Scan, OTP, waveform register/revoke, counters, and creator publish rules stay as they are.

## Do not touch

- [Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Scans/UseCases/ScanWaveform/ScanWaveform.cs](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Scans/UseCases/ScanWaveform/ScanWaveform.cs): playlist is still issued before `RegisterScan`. A miss still unlocks nothing.
- [Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Scans/UseCases/RegisterScan/RegisterScan.cs](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Scans/UseCases/RegisterScan/RegisterScan.cs): same `scanId` still returns the frozen receipt.
- [Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Http/PlaybackLink.cs](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Http/PlaybackLink.cs) and Content's playlist signer: signatures, expiry, and segment streaming stay.
- [Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Follows/UseCases/FollowPage/FollowPage.cs](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Follows/UseCases/FollowPage/FollowPage.cs) and the subscriber counter command.
- Existing migration files. New tables get a new migration only.
- Identity, Recognition, and the waveform outbox/inbox.

Stop and revert if a change in a later phase requires editing any file in that list.

## Phase 1 — Contract text

Update [scope.md](scope.md) decision 9 and the `VoiceAdded` / `VoiceUpdated` row, and the matching sentence in [plan.md](plan.md). State the new public routes and the playback notice. Leave Flow B (scan) and Flow C (follow) unchanged.

Public routes to add, all behind the verified-token policy:

- `GET /pages?query&limit&offset` — published cards for Home and the home search box.
- `GET /pages/{pageId}` — already exists. A published page opens for any verified listener. The voice list still has no audio URLs.
- `POST /voices/{voiceId}/playback` — already exists. Response gains optional `notice` and `storePath`.
- `GET /library/following?query&limit&offset`
- `GET` and `POST /favorites`, `DELETE /favorites/{pageId}`
- `GET` and `POST /playlists`, `GET /playlists/{playlistId}`, `PUT` order, `DELETE`
- `POST /downloads`, `GET /downloads?status=Pending|Completed`
- `GET /store/products/{pageId}` — `{ pageId, title, available: false }`

`limit` defaults to 20 and caps at 50. `query` is a trimmed title contains-match, max 200 characters.

Check before leaving this phase: Flow B and Flow C in `scope.md` still describe scan and follow exactly as they do today. The new routes are listed. No C# file has changed yet.

## Phase 2 — Content read model

Pages already have `Status` (`Draft`, `Published`, `Archived`) and [IPageRepository](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Domain/Repositories/IPageRepository.cs) can load one page or list by owner. Add a read port, not a new aggregate:

- List published pages, newest first, with optional title query, `limit`, and `offset`. Return id, title, cover, subscriber count. No voice list and no playlist.
- Load summaries for a set of page ids (library merge), same card shape, published only, optional title query. Cap the id list at 100.

Change [PageAccess.EnsureCanRead](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Application/Common/PageAccess.cs) so a verified caller can read a `Published` page. Draft and archived reads stay owner-or-admin (internal Gateway calls still pass, as they do today). Do not change `EnsureCanMutate`.

Update [PageLifecycleTests](Shenok.Back/tests/Content/Shenok.Back.ContentService.Application.Tests/PageLifecycleTests.cs): a stranger can read a published page and still cannot read a draft. Add list and search tests: drafts and archived rows are absent; the query matches title only.

Add internal routes on Content, key-protected like the existing internal catalog:

- `GET /internal/pages`
- `POST /internal/pages/summaries`

Gateway's [HttpContentGateway](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Http/HttpContentGateway.cs) grows matching methods. It keeps sending `X-User-Id` from the token.

Check before leaving this phase: Content application tests pass. `EnsureCanMutate`, publish, archive, and waveform registration are unchanged. The new list never returns a draft or an archived page.

## Phase 3 — Open a card

In [OpenPage.cs](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Pages/UseCases/OpenPage/OpenPage.cs), remove the unlock check for `Published`. Keep 403 [GatewayLimits.LockedDetail](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Common/GatewayLimits.cs) for a draft or archived page when the caller is not the owner and not an admin. Still merge listening state. Still omit playback URLs.

Update the locked-page cases in [PageFollowProgressTests](Shenok.Back/tests/Gateway/Shenok.Back.Gateway.Application.Tests/PageFollowProgressTests.cs) so a published page opens, and a draft still does not.

Check before leaving this phase: a verified listener can `GET /pages/{pageId}` for a published page without a prior scan. The same call for a draft is still 403. The JSON still has no `audioUrl`.

## Phase 4 — Play, with the notice

In [StartPlayback.cs](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Playback/UseCases/StartPlayback/StartPlayback.cs):

- Owner, admin, and any verified listener may request playback of a voice on a `Published` page.
- Draft or archived stays 403 for a non-owner.
- Call `CanPlay` only to decide the notice, not to block the playlist.
- Then call the existing `IssuePlaylist` and `PlaybackLink` path unchanged.
- When `CanPlay` is false and the caller is not the owner, add:

```text
notice: "This audio file is part of Book {page title}. Purchase the book via this link, and scan the waveform found on its pages to listen to the corresponding audio files."
storePath: "/store/products/{pageId}"
```

- When the page is unlocked, or the caller is the owner, omit `notice` and `storePath`.

`IssuePlaylist` in Content still requires `Ready` audio, an active waveform only when a scan passes a waveform id, and no archived page. Do not weaken those checks. Catalog play calls it with `waveformId: null`, which that use case already allows.

In [ReportProgress.cs](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Application/Listening/UseCases/ReportProgress/ReportProgress.cs), allow progress on a published page without an unlock, so a play that just started can save position. Draft and archived stay forbidden for a non-owner. Engagement's progress rules (monotonic position, sticky completion, one play per `playSessionId`) stay in Engagement.

`GET /store/products/{pageId}` on the Gateway loads the published page title from Content and returns `available: false`. Missing or non-published is 404. No order, price, or payment.

Tests: unlocked play has audio fields and no notice; locked published play has audio fields plus the notice and store path; draft play is still 403; scan playback tests stay green.

Check before leaving this phase: a scan of a waveform still unlocks and still returns `promptFollow` and `audioUrl` with no purchase notice. A catalog play of a locked published page returns both the signed playlist URL and the notice. Segment URLs are still signed.

## Phase 5 — Library of followed pages

Add `ListFollowingAsync(userId, limit, offset)` to [IUserPageRelationshipRepository](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Domain/Repositories/IUserPageRelationshipRepository.cs). Filter `IsFollowing`, stable order by `FollowedAt` descending. New migration only if an index is required (`user_id`, `is_following`, `followed_at`). Do not change `Follow` or `Unlock`.

Internal `GET /internal/library/following`. Gateway `GET /library/following` takes those ids to Content summaries, applies `query` there, and returns the same card shape as Home. Empty follow list is an empty array, not 404.

Check before leaving this phase: follow and unfollow still move `SubscriberCount` once per user and page. A page the user unlocked but does not follow is absent from this list. Unfollow removes it.

## Phase 6 — Favorites, playlists, downloads

All three live in Engagement. The Gateway merges Content titles. No cross-database query. No MediatR. One use case folder per action, same `IUseCase` registration as today.

- **Favorite.** Aggregate `(UserId, PageId)`, separate table from `UserPageRelationship`. Add is idempotent. Delete of a missing favorite is 404. List is paged. Favoriting does not follow and does not change `SubscriberCount`.
- **Playlist.** User-owned aggregate: id, name (1–200), ordered voice ids, cap 500 (the existing [EngagementLimits.MaxVoicesPerRequest](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Common/EngagementLimits.cs)). Create, rename, replace order, delete, get one, list mine. Gateway drops voice ids Content no longer has. This type is not the HLS playlist.
- **Download.** Aggregate `(UserId, VoiceId)` with status `Pending` or `Completed`. `POST` creates `Pending` or returns the existing row. A second endpoint marks `Completed`. `GET /downloads?status=` serves the two Library buttons. No blob write.

Library search (`query`) for favorites and playlists filters title or playlist name in the service that owns the row. Playlist name is in Engagement. Favorite cards use the Content summary query from phase 2.

Each new table gets its own Engagement migration. Domain tests first (idempotent favorite, playlist cap, download status), then API tests. Gateway tests use fakes for the new port methods, the same style as the current page tests.

Check before leaving this phase: `POST /favorites` does not create a follow. `POST /playlists` does not change the HLS playlist route. `POST /downloads` does not write to blob storage. Repeating a download for the same user and voice returns the existing row.

## Phase 7 — Verify

Build the Content, Engagement, and Gateway projects. Run the Content application tests, Engagement domain and API tests, and Gateway application tests. Confirm existing scan tests still pass. Inspect the diff for edits to old migrations, scan, signer, or counter code.

The change is complete only when all of these are true:

- Published pages appear in `GET /pages`. Drafts and archived pages do not.
- A verified listener can open and play a published page without a prior scan.
- That play includes `notice` and `storePath` until `UnlockedAt` is set, and omits both after a scan.
- `GET /store/products/{pageId}` returns the title and `available: false`.
- `GET /library/following` lists followed pages only.
- Favorites, user playlists, and downloads each have their own routes and tables.
- Scan, follow counters, waveform events, and signed segment URLs behave as they did before this work.

## Out of this change

Login and OTP, the inactive store tab's layout, dark theme, avatar upload, and a real purchase flow.
