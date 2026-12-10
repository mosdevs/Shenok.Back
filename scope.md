# Shenok — Backend Architecture, Domain Model & Project Specification

> **Purpose of this Document:** This document serves as the single source of truth and architectural context for AI coding agents and developers working on the **Shenok** backend. All code generation, folder structuring, domain modeling, and service orchestration must strictly adhere to the specifications and patterns defined below.

---

## 1. Business Overview & Core Product Vision

**Shenok** is an audio-centric mobile application built with a **.NET Microservices Architecture** and **Domain-Driven Design (DDD)**.

### Core Business Concepts
1. **Pages & Voices (Content):**
   - Admin users / Content Creators create **Pages** (similar to channels, pitches, or podcast shows in Castbox).
   - Each Page contains a collection of related audio episodes/clips called **Voices**.
   - Episode order belongs to the Page (an ordered list of `VoiceId`s). A Voice does not store a second order that can drift from the Page.
2. **Waveform Image Scanning:**
   - The mobile app features a camera scan button. The user photographs a printed or on-screen **waveform graphic** and lands on the corresponding **Voice** and its parent **Page**.
   - The graphic is a stylized barcode that looks like an audio waveform. It is not a plot of the real audio samples. A plain visual of the real waveform is not sufficient: similar audio looks similar, and camera noise would open the wrong Voice. The bars encode a short id. Decode either yields that exact id or fails. It does not guess.
   - A waveform may target a Voice directly, or a Page. A Page target resolves to the first voice on that Page.
   - A Voice or Page may have many active waveform mappings at once (reprints and alternate print designs). Each mapping gets its own code.
3. **Subscription, Counters & Unlocking:**
   - Scanning a waveform **unlocks** the Page for that user. Unlock is permanent for the user. Archiving a Page stops new scans and hides it from new listeners. It does not delete existing unlocks or listening progress.
   - Follow is separate from unlock. The scan response returns `promptFollow: true` when the user is not yet following, and the client shows "Follow this page?". An explicit follow is `POST /pages/{pageId}/follow`. The scan handler stays configurable so a later setting can auto-follow on scan. Until that setting is turned on, scan does not follow and does not change the subscriber count.
   - `SubscriberCount` increments when a user follows, and decrements when they unfollow. It never goes below zero. It does not increment on scan alone.
   - The scanned Voice starts playing immediately. **One play session counts as one play.** A progress tick (about every 10 seconds, or on pause) updates resume position and does not increment `PlayCount` again.
   - After unlock, the user can open the parent Page and play every Voice on it.
4. **Playback Progress & State Tracking:**
   - **Completed Playback:** If a user listens to a Voice in full, the "Play Voice" button in the Voice list is dimmed/marked as **"listened to"** (`IsCompleted = true`). Completion is sticky: a later progress report cannot set it back to false.
   - **Incomplete Playback (Resume):** If a user stops listening before the Voice finishes, their playback timestamp (`PlaybackPositionSeconds`) is saved. The next play resumes from that timestamp.
   - Position moves forward. A progress report with a smaller position is ignored unless the client explicitly marks it as a seek backward.
5. **User Identity & Profiles:**
   - The app requires a registered, verified account. There is no guest mode and no anonymous scan or playback. Register, OTP request, OTP confirm, and login are the only Gateway routes that accept a caller without an access token.
   - Users register with a mobile phone number, an email, or both. At least one identifier is required.
   - Phone accounts verify with OTP delivered by **Kavenegar**. MVP numbers are Iranian mobiles, stored as E.164 (`+989…`). Email accounts use a password and email verification. A phone account is not required to have a password.
   - Every user has a unique **username** and a personal profile page (DisplayName, Avatar, and Bio). Listener users cannot publish Pages or Voices.
6. **Playback access:**
   - Audio is delivered as **HLS**. The creator uploads one source file. Content packages it into a VOD playlist and media segments. The client plays the playlist.
   - Nothing in that package is served from a permanent public URL. After the caller is allowed to hear the Voice (an unlocked registered listener, or the Page owner), Content returns a short-lived playlist whose segment URLs are signed and expire with it. A leaked playlist cannot be used after expiry, and the segments are not world-readable on their own.
   - The Page episode list does not contain playback URLs. A playlist URL is issued when playback starts.

---

## 2. High-Level Architecture

~~~text
                        ┌───────────────────────┐
                        │   Mobile Client (App)  │
                        └───────────┬───────────┘
                                    │  JWT, no userId in body
                        ┌───────────▼───────────┐
                        │   Gateway / BFF        │
                        │ (only public ingress)  │
                        └─────┬──────┬──────┬────┘
                 ┌────────────┘      │      └────────────┐
                 ▼                   ▼                   ▼
      ┌────────────────┐  ┌──────────────────┐ ┌──────────────────┐
      │ IdentityService│  │  ContentService  │ │RecognitionService│
      └────────────────┘  └─────────┬────────┘ └────────┬─────────┘
                                    │  outbox           │ inbox
                                    └───────────────────┘
                 ┌───────────────────────────┐
                 ▼                           ▼
      ┌────────────────────┐      ┌────────────────────┐
      │ EngagementService  │      │  Blob Storage      │
      │                    │      │ (audio, covers)    │
      └────────────────────┘      └────────────────────┘
~~~

### Runtime shape
Keep four bounded contexts and four deployable services, plus the Gateway. Keep the operational footprint small:

- **One PostgreSQL server**, one database per service. No cross-database queries and no shared tables.
- **Blob storage** for audio and cover images (Azurite or equivalent locally; S3-compatible or Azure Blob later).
- **Local orchestration** via a .NET Aspire AppHost or Docker Compose: the four APIs, the Gateway, Postgres, and blob storage.
- **Message bus** (RabbitMQ locally) is required for `WaveformRegistered` and `WaveformRevoked` only. Do not introduce Kafka, Kubernetes, a service mesh, or a separate read-model database for MVP.
- Counters, follow, and unlock stay synchronous and idempotent until the waveform bus path is reliable. They may later move to consumers without changing the public Gateway contract.

### Trust boundary
- The **Gateway is the only public ingress.** Identity, Content, Engagement, and Recognition are reachable on the internal network only.
- The mobile client never sends `userId`. The Gateway reads the caller from the access-token `sub` claim and forwards that id on internal calls.
- Internal services trust the user id only from the Gateway, not from a body field a device could forge.

### Communication patterns
- **Synchronous, through the Gateway:** the caller needs an immediate result (scan, page view, follow, progress, auth, upload).
- **Asynchronous, through the outbox:** a fact must reach another service. The publisher writes the integration event in the **same database transaction** as the aggregate change. The consumer records the event id in an **inbox** and ignores duplicates.
- In-process domain events and cross-service integration events are different. Domain handlers run after a successful commit. They are not the bus.

### Ownership
| Fact | Source of truth | The other side |
| :--- | :--- | :--- |
| Account, credentials, roles, profile | IdentityService | JWT claims (`sub`, `username`, `roles`) |
| Page, Voice, media, waveform master data | ContentService | Recognition holds a copy of the index only |
| Follow, unlock, resume position, play session | EngagementService | Content counters are projections |
| `SubscriberCount`, `PlayCount` | ContentService counter rows | Updated by an idempotent command from Engagement facts |
| Match result | RecognitionService | No playback, user, or catalog knowledge |

### Scan consistency
`POST /scans` is a saga, not one database transaction. The client sends a `scanId`. Engagement stores a `ScanReceipt` unique on that id and returns the same result when the scan is retried. A retry must not unlock twice, follow twice, or count two plays.

---

## 3. Domain Models per Microservice

### 3.1 `IdentityService`
Manages authentication, verification, roles, and profiles.

- **Aggregate Root: `User`**
  - `UserId` (strongly-typed id wrapping `Guid`)
  - `Email` (optional value object) and `PhoneNumber` (optional value object). At least one is required. `PhoneNumber` for MVP accepts an Iranian mobile and normalizes it to E.164.
  - `PasswordHash` (optional value object). Required only when the account has a password. The domain stores a hash, never a plaintext password. `ToString` must not return the hash.
  - `UserProfile` (value object: unique `Username`, `DisplayName`, `AvatarUrl`, `Bio`)
  - `Roles` (set of `Listener`, `ContentCreator`, `Admin` — a creator is also a listener)
  - `VerificationStatus` (`Unverified`, `Pending`, `Verified`)
  - `CreatedAt`
  - Behavior goes through methods: `Register`, `Verify`, `UpdateProfile`, `ChangePassword`, `GrantRole`.
- **Aggregate: `OtpChallenge`**
  - Hashed code, purpose (register or login), expiry, attempt count, consumed flag.
  - `User.Verify()` runs only after a challenge matches. The plaintext code is never logged or stored.
- **Aggregate: `RefreshToken`**
  - Hashed token, user id, expiry, revoked flag, replaced-by id. Refresh rotates: the presented token is revoked when a new one is issued.
- **Responsibilities:**
  - Registration, login (password or OTP), access-token and refresh-token issuance, logout.
  - Phone OTP and email verification. SMS goes through an `ISmsSender` port. The Infrastructure implementation calls Kavenegar. The API key comes from configuration, never from source. Tests use a fake sender. The plaintext OTP is never logged.
  - Profile read and update. Public profile lookup is by username.
- **Integration events (post-MVP consumers):**
  - `UserRegistered`
  - `UserVerified`
  - `ProfileUpdated`

**Identity invariants**
- Username and email are unique. Uniqueness is a database unique index, not only a check-then-insert.
- Duplicate username or email returns a conflict.
- Access token lifetime is short. Refresh tokens are stored only as hashes.

---

### 3.2 `ContentService`
Owns audio content, pages, waveform master data, and counter projections.

**Status:** the phase 2 service in [ContentPlan.md](ContentPlan.md) is written. Draft, upload, packaging, reorder, publish, archive, waveform register and revoke, the signed playlist, the private segment stream, and the API are implemented. `PageCounter` and `VoiceCounter` are updated by idempotent internal commands, not by a 501 response. `WaveformRegistered` and `WaveformRevoked` are stored in the outbox with the mapping, and `RabbitMqWaveformEventPublisher` publishes them when `Messaging:Enabled` is true. The AppHost wires Postgres, Azurite, RabbitMQ, and the five APIs. `appsettings.json` keeps `Messaging:Enabled` false so the test hosts do not open a broker.

- **Aggregate Root: `Page`**
  - `PageId`
  - `Title`, `Description`, `CoverImageUrl`
  - `OwnerId` (reference to `User` in IdentityService)
  - Ordered `VoiceId` list. This is the only episode order.
  - `CreatedAt`, `Status` (`Draft` | `Published` | `Archived`)
  - Subscriber count is **not** a field on this aggregate. It lives on a `PageCounter` row updated with one atomic SQL increment keyed by an idempotency id. Loading the Page to add 1 loses updates under concurrent follows.
- **Aggregate Root: `Voice`**
  - `VoiceId`
  - `PageId`
  - `Title`, `DurationSeconds` (read from the source media during packaging, not from the client)
  - `AudioAsset` (value object: `SourceStorageKey`, `SourceContentType`, `SizeBytes`, `PlaylistStorageKey`, `SegmentPrefix`, `PackagingStatus`). Keys are random ids, not the original file name. `PackagingStatus` is `Pending`, `Ready`, or `Failed`. Playback is issued only when status is `Ready`. MVP is a single-variant audio HLS package, not a video ladder.
  - `Status`
  - Play count is a `VoiceCounter` row, same atomic-increment rule as subscriber count.
- **Aggregate Root: `WaveformMapping`**
  - `WaveformId`
  - `WaveformCode` (compact unique integer assigned at registration — this is what the printed bars encode, not the `Guid`)
  - `TargetType` (`Page` | `Voice`)
  - `TargetId`
  - `LayoutVersion` (which bar layout produced the graphic)
  - `RegisteredAt`, `Status` (`Active` | `Revoked`)
  - Own aggregate: it can be revoked or reissued without editing the Voice, and Recognition consumes it independently.
  - Many active mappings per target are allowed.
- **Responsibilities:**
  - Draft, update, publish, and archive Pages. Publish requires at least one Voice with audio. Only the owner or an admin mutates a Page.
  - Upload audio, reorder voices, register and revoke waveforms.
  - Package the source into HLS behind an infrastructure port, then issue a short-lived signed playlist. Content does not decide unlock. The Gateway asks Engagement, or knows the caller is the owner, and then asks Content for the playlist.
  - Assign `WaveformCode` and return the bar layout the print tool draws (see “Waveform graphic”). The integration event carries the code and layout version, not the raw image.
- **Integration events:**
  - `WaveformRegistered` — **required at MVP**, written to the outbox with `WaveformId`, `WaveformCode`, `LayoutVersion`, `TargetType`, and `TargetId`
  - `WaveformRevoked` — **required at MVP**

---

### 3.3 `RecognitionService`
Decodes a scanned image into a waveform code, then looks that code up. It does not know users, playback, or page metadata.

- **Read model: `WaveformIndexEntry`** (not the source of truth)
  - `WaveformCode` (lookup key)
  - `WaveformId`, `TargetType`, `TargetId`
  - `LayoutVersion`
- **`IWaveformDecoder`** lives in Infrastructure. It finds the anchor, corrects perspective, reads the bar heights, and runs error correction. The application layer only sees a code or a decode failure.
- **Result:** `{ waveformId, targetType, targetId }` after a successful decode **and** an index hit. Anything else is **no match**: the bars cannot be read, error correction fails, or the code is unknown or revoked. The Gateway must not unlock on no match. There is no fuzzy “closest waveform.”
- **Sync:** consume `WaveformRegistered` and `WaveformRevoked` through an inbox. Redelivery does not insert the index row twice. Lookup is by `WaveformCode`.

### Waveform graphic

The printed mark is a quantized 1D barcode drawn to look like a waveform.

- **Anchor.** A fixed reference shape (the Shenok mark) sits beside the bars. The decoder uses it to undo camera angle and perspective. Bars alone are not enough to measure height under warp.
- **Bars.** Layout version 2 uses **24** evenly spaced, rounded vertical bars (the allowed design range is 20–30; the encoded version selects the layout). Each bar has **8 discrete heights**, so each bar carries 3 bits. Version 2 replaces version 1 following the 2026-12-03 review; no version-1 cards have been distributed.
- **Payload.** 24 bars × 3 bits = 72 bits raw, and part of that is parity, so the graphic cannot hold a 128-bit `Guid`. Content assigns a unique `WaveformCode` (a positive integer of at most 40 bits). The bars store a version nibble plus that code. `WaveformId` stays in the database and on the API.
- **Error correction.** Version 2 uses a shortened Reed–Solomon (12,8) code over GF(64), with primitive polynomial `x^6 + x + 1`. Eight six-bit data symbols hold the four-bit version, 40-bit positive code, and four reserved zero bits. Four six-bit parity symbols complete the 72 bits. The correction budget is two corrupted six-bit symbols, which includes any two corrupted bars. Within that budget decoding must return the original code. Invalid headers, reserved bits, or uncorrectable inputs return no match. Beyond the correction budget, arbitrary corruption can form another valid codeword; no finite barcode guarantees rejection of every such transformation. The decoder does not query a nearest catalog entry.
- **Historical layouts.** Content may retain version-1 mapping history, but new registrations issue version 2. The old 18-symbol GF(16) format exceeded the field's 15 distinct nonzero positions and cannot provide its claimed correction guarantee. New scans use version 2; historical database rows are preserved without rewriting their encoded layout.
- **Decorative audio.** Real amplitude may be drawn as a background behind the bars. The decoder ignores it. The measured bar heights are only the 8 quantized levels. Do not also use those same bars to trace the real audio, or the code and the picture will fight.
- **Shared codec.** `Shenok.Back.WaveformCodec` is a pure library (no EF Core, no ASP.NET, no image IO). Content uses it to build the bar heights for a new code. Recognition uses it to turn measured heights back into a code. Perspective correction and pixel measurement stay in Recognition Infrastructure. Encode and decode of the bits live in one place so they cannot drift.

---

### 3.4 `EngagementService`
Owns the relationship between a user and a Page, and between a user and a Voice.

- **Aggregate Root: `UserPageRelationship`**
  - Composite identity `(UserId, PageId)`
  - `IsFollowing`, `FollowedAt` (nullable)
  - `UnlockedAt` (nullable). Set once on first scan. A second scan is idempotent.
  - Follow and unlock are independent.
- **Aggregate Root: `ListeningRecord`**
  - Composite identity `(UserId, VoiceId)`
  - `PlaybackPositionSeconds`
  - `IsCompleted` (sticky)
  - `LastPlayedAt`
- **`ScanReceipt`**
  - `ScanId` (client-generated, unique), `UserId`, `WaveformId`, `VoiceId`, `PageId`, `CreatedAt`
  - The register-scan use case returns the stored result when `ScanId` already exists.
- **`PlaySession`**
  - `PlaySessionId`, `UserId`, `VoiceId`, `Counted`
  - The first accepted progress report for that id counts as one play. Later ticks of the same id only update position.
- **Responsibilities:**
  - `RegisterScan` — create the relationship if missing, set `UnlockedAt`, return `{ unlocked, isFollowing, promptFollow, resumePositionSeconds }`.
  - Follow and unfollow.
  - `ReportProgress` — apply the monotonic position rule and sticky completion.
  - `GetListeningState` — following, unlocked, and per-voice position and completion for the voice ids the Gateway supplies.
  - `CanPlay` — true when the Page is unlocked for this user, or the Gateway has established that the caller is the owner.
- **Integration events:**
  - `PageFollowed` — carries an idempotency id (`userId` + `pageId`) so Content can increment `SubscriberCount` once
  - `VoicePlayed` — carries `playSessionId` so Content can increment `PlayCount` once
  - `PageUnlocked`, `VoiceCompleted` — post-MVP analytics and recommendations

Until the bus is the path used for counters, Engagement may call a Content internal endpoint that performs the same guarded increment. The Gateway does not increment counters.

---

### 3.5 `Gateway`
Slim orchestration. API and application projects only. No domain project and no business rules of its own.

It composes Identity, Content, Engagement, and Recognition. Unlock, follow, and completion stay in the services that own them. The Gateway merges their responses for the mobile client.

Every route except register, OTP request, OTP confirm, and login requires an access token. A missing token is `401`. There is no anonymous scan.

---

## 4. Pipeline & Interaction Flows

### Flow A — Content Creator Publishes a Page & Registers Waveforms
1. An authenticated ContentCreator or Admin uploads audio through the Gateway to ContentService.
2. ContentService stores the source file in blob storage and creates the Voice with packaging `Pending`. A packaging step writes the HLS playlist and segments, probes `DurationSeconds` from the media, and sets status to `Ready` or `Failed`. Publish requires every Voice on the Page to be `Ready`.
3. The creator asks Content to register a waveform. Content assigns a unique `WaveformCode`, stores the `WaveformMapping`, returns the bar layout from the shared codec, and writes `WaveformRegistered` to the outbox in the same transaction.
4. RecognitionService consumes the event (inbox) and upserts `WaveformIndexEntry` keyed by `WaveformCode`.
5. Revoke writes `WaveformRevoked` the same way. The next scan of that image is a miss.
6. There is no separate admin host in MVP. Creators and admins use the Gateway.

### Flow B — User Scans a Waveform (Core App Flow)
1. **Client:** camera captures the waveform image.
2. **Client → Gateway:** `POST /scans` with `scanId` and image bytes. No `userId` field. The caller is the token `sub`. No token: `401`.
3. **Gateway → RecognitionService:** decode the image.
   - No match: stop. Do not unlock or issue audio.
   - Hit: `{ waveformId, targetType, targetId }`.
4. **Gateway → ContentService:** load the Voice. A Page target resolves to the first Voice on that Page.
5. **Gateway → EngagementService** `RegisterScan(scanId, userId, voiceId, pageId)`.
   - Idempotent on `scanId`.
   - Sets unlock. Returns `promptFollow` and `resumePositionSeconds`.
6. **Gateway → ContentService:** issue a short-lived signed HLS playlist. The Voice must be `Ready`.
7. **Gateway → Client:**
   ~~~json
   {
     "voice": { "id": "...", "title": "...", "audioUrl": "https://.../playlist.m3u8?...", "duration": 180 },
     "page": { "id": "...", "title": "..." },
     "promptFollow": true,
     "resumePositionSeconds": 0
   }
   ~~~
8. **Client:** plays `audioUrl` from `resumePositionSeconds`. When `promptFollow` is true, shows the follow prompt. Follow is a separate call (Flow C) unless auto-follow is later enabled.

### Flow C — User Follows / Unfollows a Page
1. **Client → Gateway:** `POST /pages/{pageId}/follow` or `DELETE /pages/{pageId}/follow`. Caller comes from the token.
2. **Gateway → EngagementService:** sets or clears `IsFollowing`.
3. Engagement publishes `PageFollowed` (or the unfollow counterpart) with an idempotency id, or calls Content's guarded counter endpoint.
4. Content applies `SubscriberCount` once per id. A redelivery does not add 1 again. Unfollow cannot push the count below zero.
5. **Gateway → Client:** `200 OK`.

### Flow D — Unlock
1. Runs inside Flow B for an authenticated scan.
2. Engagement finds `UserPageRelationship` for `(userId, pageId)`:
   - Missing: create it, set `UnlockedAt`.
   - Present: leave an existing `UnlockedAt` as it is.
3. A newly created unlock may publish `PageUnlocked` (analytics, post-MVP). The scan response does not wait on that consumer.

### Flow E — User Opens the Parent Page
1. **Client → Gateway:** `GET /pages/{pageId}`.
2. **Gateway → ContentService:** page metadata, ordered voice ids, counter values.
3. **Gateway → EngagementService:** listening state for this user and those voice ids.
4. A published page opens for any verified listener. The Gateway rejects a draft or archived page when the caller is not the owner and not an admin. Playback URLs are not included.
5. **Merged response:**
   ~~~json
   {
     "page": { "id": "...", "title": "...", "coverUrl": "...", "subscriberCount": 42 },
     "isFollowing": true,
     "voices": [
       { "id": "...", "title": "...", "duration": 180, "isCompleted": true, "positionSeconds": 180 },
       { "id": "...", "title": "...", "duration": 240, "isCompleted": false, "positionSeconds": 120 },
       { "id": "...", "title": "...", "duration": 150, "isCompleted": false, "positionSeconds": 0 }
     ]
   }
   ~~~
6. Completed voices dim the play button. Voices with `positionSeconds > 0` and `isCompleted: false` resume from that position. Playback URLs are requested when a voice actually starts, not embedded as permanent links in this list.

### Flow F — Playback Progress
1. **Client → Gateway:** `POST /voices/{voiceId}/progress` with `playSessionId`, `positionSeconds`, `completed`, and an explicit seek flag when the user scrubbed backward. No `userId` in the body. A published page accepts progress without an unlock. A draft or archived page stays forbidden unless the caller is the owner or an admin.
2. **Gateway → EngagementService:** upsert `ListeningRecord`.
   - Ignore a smaller position unless this report is a seek.
   - Once `IsCompleted` is true, it stays true.
   - The first accepted report for `playSessionId` emits `VoicePlayed` exactly once.
3. Content applies `PlayCount` from that event or from the guarded internal command. Retries do not add a second play.

### Home, library, and the store notice

Flow B (scan) and Flow C (follow) are unchanged. These routes are in addition to them. Each one requires a verified token. `limit` defaults to 20 and caps at 50. `query` is a trimmed contains-match of at most 200 characters.

- `GET /pages?query&limit&offset` — published cards for Home and the home search box: `id`, `title`, `cover`, `subscriberCount`. Newest first. Drafts and archived pages are absent. `query` matches the title only.
- `GET /pages/{pageId}` — a published page opens for any verified listener. The voice list still has no audio URLs.
- `POST /voices/{voiceId}/playback` — owner, admin, and any verified listener may play a voice on a published page. The Gateway still returns the short-lived signed HLS playlist. When `CanPlay` is false and the caller is not the owner, the response also includes `notice` (`This audio file is part of Book {page title}. Purchase the book via this link, and scan the waveform found on its pages to listen to the corresponding audio files.`) and `storePath` (`/store/products/{pageId}`). After a scan sets `UnlockedAt`, or when the caller is the owner, the same call omits both.
- `GET /store/products/{pageId}` — `{ pageId, title, available: false }` for a published page. Missing or not published is 404. No checkout, price, or payment.
- `GET /library/following?query&limit&offset` — pages this listener follows, same card shape as Home. A page that is only unlocked is absent. An empty follow list is an empty array.
- `GET` and `POST /favorites`, `DELETE /favorites/{pageId}` — a favorite is not a follow and does not change `SubscriberCount`. `DELETE` of a missing favorite is 404.
- `GET` and `POST /playlists`, `GET /playlists/{playlistId}`, `PUT /playlists/{playlistId}` (rename), `PUT /playlists/{playlistId}/voices` (replace order, cap 500), `DELETE /playlists/{playlistId}` — a user-owned list of voices. This is not the HLS playlist. The Gateway omits voice ids Content no longer has.
- `POST /downloads`, `POST /downloads/{voiceId}/complete`, `GET /downloads?status=Pending|Completed` — one row per user and voice, `Pending` or `Completed`. `POST` creates `Pending` or returns the existing row. Nothing is copied to blob storage and no permanent URL is minted.

---

## 5. Asynchronous Event Summary

| Event | Published By | Consumed By | Purpose | MVP |
| :--- | :--- | :--- | :--- | :--- |
| `WaveformRegistered` | ContentService outbox | RecognitionService inbox | Build the match index | **Required** |
| `WaveformRevoked` | ContentService outbox | RecognitionService inbox | Remove a stale mapping | **Required** |
| `VoicePlayed` | EngagementService | ContentService | Increment `PlayCount` once per `playSessionId` | Sync command first, bus when ready |
| `PageFollowed` | EngagementService | ContentService | Increment `SubscriberCount` once per user and page | Sync command first, bus when ready |
| `PageUnlocked` | EngagementService | Analytics (future) | Record unlocks | Post-MVP |
| `VoiceCompleted` | EngagementService | Recommendations (future) | Continue-listening and streaks | Post-MVP |
| `VoiceAdded` / `VoiceUpdated` | ContentService | None in the current product | Reserved. Home reads published pages from Content; these events are not a catalog feed. | Not consumed |
| `UserRegistered` | IdentityService | Notifications (future) | Welcome messages | Post-MVP |

MVP bus rule: ship the waveform outbox and inbox first. Other cross-service facts may be a synchronous internal command with the same idempotency id. Do not implement them as a Gateway double-write that increments a counter in one service and writes state in another without a guard.

---

## 6. Folder Structure & Coding Conventions

Every microservice follows this four-layer structure. The tree below uses Identity as the canonical shape. Content, Engagement, and Recognition mirror it with their own aggregates. Project names use the `Shenok.Back` prefix (`Shenok.Back.ContentService.Domain`, not `Shenok.ContentService.Domain`).

~~~text
src/Services/Identity/
├── Shenok.Back.IdentityService.Domain/
│   ├── Aggregates/
│   │   └── Users/
│   │       ├── User.cs
│   │       ├── UserId.cs
│   │       ├── Email.cs
│   │       ├── PhoneNumber.cs
│   │       ├── PasswordHash.cs
│   │       ├── UserProfile.cs
│   │       ├── UserRole.cs
│   │       └── VerificationStatus.cs
│   ├── Repositories/
│   │   └── IUserRepository.cs
│   ├── DomainEvents/
│   ├── Services/
│   │   └── IPasswordHasher.cs
│   └── Exceptions/
│
├── Shenok.Back.IdentityService.Application/
│   ├── Users/UseCases/{UseCaseName}/
│   ├── Auth/UseCases/{UseCaseName}/
│   ├── Common/Interfaces/
│   │   ├── ITokenService.cs
│   │   ├── IEventBus.cs
│   │   └── IUnitOfWork.cs
│   └── DependencyInjection.cs
│
├── Shenok.Back.IdentityService.Infrastructure/
│   ├── Persistence/
│   ├── Security/
│   ├── Messaging/
│   └── DependencyInjection.cs
│
└── Shenok.Back.IdentityService.Api/
    ├── Controllers/
    ├── Middleware/ExceptionHandlingMiddleware.cs
    ├── Program.cs
    └── appsettings.json
~~~

The Gateway is `src/Gateway/Shenok.Back.Gateway` with API and Application projects only.

### Layer dependency rules
- **Domain** references `Shenok.Back.SharedKernel` and nothing else. No EF Core, no ASP.NET, no NuGet packages. The kernel itself has no infrastructure dependencies. It holds `AggregateRoot`, domain-event contracts, and `DomainException`.
- **Application** references Domain only. Use cases, requests, results, FluentValidation validators, and ports (`IUnitOfWork`, `IEventBus`, `ITokenService`).
- **Infrastructure** references Application and Domain. EF Core `DbContext`, configurations, repositories, outbox, inbox, blob clients, password hashing, JWT, and the matcher.
- **API** references Application and Infrastructure (for DI). Controllers call use cases. They do not reference repositories.
- `IdentityDbContext` implements `IUnitOfWork`.

### Use cases
- Do not use MediatR.
- Each feature is `{Feature}/UseCases/{UseCaseName}/` and implements `IUseCase<TRequest, TResult>` (or `IUseCase<TRequest>` when there is no result).
- `DependencyInjection.cs` scans the assembly and registers every use case.
- Controllers depend on those use cases.
- One validation filter runs the FluentValidation validator for the request and returns field errors. Use cases do not skip validation.
- Requests take primitive ids (`Guid`, `string`). The use case converts them to strongly-typed ids. A missing entity is a not-found result, not `ArgumentNullException`.

### Rich domain models
- State changes go through aggregate methods (`user.Verify()`, `listeningRecord.ReportProgress(...)`, `page.Publish()`).
- Value objects enforce their own invariants and throw domain exceptions.
- Counter rows are updated with one conditional SQL statement. They are not incremented by loading `Page` or `Voice` and saving them.

### Errors, logs, and identity of a request
- Map domain errors, conflicts, not-found, and validation to one problem-details body.
- Propagate a correlation id on every request and log line.
- Expose health checks on each service.
- Never log password hashes, refresh tokens, or OTP codes.

### Domain events in Infrastructure
- Resolve **all** `IDomainEventHandler<T>` registrations. If none are registered, dispatch is a no-op.
- Collect events before commit. Clear them only after in-process handlers succeed.
- Handlers that talk to the database are resolved from a scope, not from the root provider.
- Integration events go to the outbox table in the same transaction as the aggregate. They are not published by reflecting over in-process handlers inside `SaveChanges`.

### Persistence rules already known from the Identity slice
- Map value-object columns with `HasColumnName`. `HasColumnType` is a SQL type, not a column name.
- Unique indexes back username and email uniqueness.
- Compare owned value objects by their stored scalar in queries.

### Tests
- Domain tests for each aggregate, with no database: verification, username, unlock idempotency, sticky completion, monotonic position, one play per session.
- One Postgres integration test per service once the repository exists (Testcontainers or the Aspire test host).

---

## 7. Decisions

### Closed
1. **Follow on scan.** Default is unlock plus `promptFollow`. Subscriber count changes on follow and unfollow only. Auto-follow remains a switch that can be enabled later without a new public contract.
2. **Waveform cardinality.** One target, many active mappings.
3. **Waveform target.** `Voice` or `Page`. The Gateway resolves a Page target to the first voice before unlock and playback.
4. **Waveform graphic.** Quantized barcode in section “Waveform graphic.” A plain plot of the real audio is not a scan target. Decode is exact or no match.
5. **Play count.** Once per `playSessionId`. Progress ticks are not plays.
6. **Unlock lifetime.** Permanent per user and page. Archive blocks new scans and does not erase old progress.
7. **Runtime.** .NET, EF Core, FluentValidation, PostgreSQL (one server, database per service), blob storage, Gateway as the only public ingress. RabbitMQ when the waveform outbox lands. No MediatR.
8. **Who publishes in MVP.** `ContentCreator` and `Admin` call the Gateway. No separate admin service.
9. **Discovery.** Home lists published pages and can search them by title. A verified listener can open and play a published page without a prior scan. Until that listener unlocks the page, playback includes `notice` and `storePath`. A scan still unlocks the page, and the next play omits both. Drafts stay owner-or-admin. Archived pages stay out of the feed and out of stranger playback.
10. **Access.** A registered, verified account is required. No guest scan and no anonymous playback.
11. **SMS.** Kavenegar. MVP phone numbers are Iranian mobiles in E.164. The provider is behind `ISmsSender`.
12. **Audio.** HLS VOD, one audio variant, packaged from a single uploaded source file. The playback URL is a short-lived playlist, and the segment URLs inside it are signed.
13. **Upload limits.** A source file must be greater than 0 bytes and at most **100 MB**. Probed duration must be greater than 0 and at most **60 minutes**. Content rejects both limits before packaging writes artifacts.

### Still open
No product decision is waiting on Content phase 2. The counter commands, the RabbitMQ publisher, and the AppHost are in the tree. HostPlan phases M, T, and U are the AppHost walks that are still unrecorded.

---

## 8. Implementation Order

Each phase ends with a behavior a client can call. Later phases do not rewrite earlier aggregates except to add the outbox publisher.

| Phase | Outcome | Exit check | Status |
| :--- | :--- | :--- | :--- |
| 0 Foundation | Shared kernel rules, problem details, correlation id, `IUseCase` registration, validation filter, Postgres and blob in the local host. Fix the Identity mapping, dispatcher, and project-reference gaps. | Identity API starts. Duplicate email returns 409. Invalid bodies use the shared error shape. | **Done.** The AppHost boots Identity with Postgres. |
| 1 Identity | Register, OTP via `ISmsSender`, login, refresh, logout, username profile. Kavenegar is the production sender. | Username and email collisions return 409. An unverified account cannot call scan. Refresh rotation revokes the presented token. | **Done** |
| 2 Content | Draft page, upload a source file, package HLS, reorder, publish, archive, register and revoke waveforms, signed playlist. | A page cannot publish while any Voice is `Pending` or `Failed`. A revoked mapping is not playable. Segment URLs in the issued playlist are signed. | **Done** |
| 3 Engagement | Unlock, follow, unfollow, progress, listening state, scan receipt, play session. | The same `scanId` does not create a second unlock. Completion stays true. A late smaller position does not rewind playback. | **Done.** Production registers `HttpContentCounters`. |
| 4 Gateway | Scan, page view, follow, and progress, with Recognition called over HTTP when `Gateway:RecognitionBaseUrl` is set. Auth required on every route except register, OTP, and login. | One authenticated scan returns voice, page, resume position, and `promptFollow`. A call without a token returns 401. Repeating `scanId` does not change Engagement. | **Done** |
| 5 Recognition bus | `Shenok.Back.WaveformCodec`, Content outbox, Recognition inbox, `IWaveformDecoder`. | A rendered layout decodes to the same `WaveformCode`. A damaged image that fails correction is no match. Register then revoke converges the index. Restarting the consumer does not duplicate the row. | **Done.** The publisher and the inbox are in the tree. The 2026-11-12 restart kept one index row. |
| 6 Counters | Idempotent play and follow projections on Content counter rows. | Redelivery does not change `PlayCount` or `SubscriberCount` a second time. | **Done.** The internal commands apply a guarded update. A duplicate key does not add again, and a subscriber update cannot go below zero. |

Leave recommendations, notifications, analytics, Kubernetes, and a separate read store until after this sequence. Home lists published pages. Do not add a purchase flow.

The ContentService in [ContentPlan.md](ContentPlan.md) meets the phase 2 exit check and is written. Phase 5's publisher and Recognition inbox are written. Phase 6's idempotent counter updates are written. The AppHost in [HostPlan.md](HostPlan.md) is wired. The unrecorded AppHost walks are register-as-its-own-step, page read, and follow.
