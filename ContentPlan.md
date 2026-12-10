# ContentService — Implementation Plan

This plan implements **Phase 2 — Content and the waveform codec** from [plan.md](plan.md), aligned with [scope.md](scope.md) §3.2 and §6. Work in the order below unless you explicitly want to parallelize independent slices (e.g. WaveformCodec vs. domain).

**Phase 2 exit criteria (client-visible):**

- A page **cannot publish** while any voice is `Pending` or `Failed`.
- A **revoked** waveform mapping is rejected for scan-driven playback issuance.
- An issued playlist contains **only signed segment URLs** (private blob; Gateway-facing HMAC).

**Working assumptions (from plan.md, now a closed decision in scope.md):** source upload ≤ **100 MB**, probed duration ≤ **60 minutes**; HLS via FFmpeg behind `IAudioPackager`; blob keys are random ids.

**This plan is done.** Sections 1 through 9 are implemented. Sections 1 through 8 live in `Shenok.Back.ContentService.*` and are covered by the domain, application, infrastructure, and API tests. The phase 6 counter commands and the RabbitMQ publisher are in this service. §9 is the AppHost resource, not a second Content host.

---

## Current state (baseline)

| Area | Status |
| :--- | :--- |
| `Shenok.Back.ContentService.Domain` | **§2–§3 implemented** — aggregates, VOs, exceptions, events, repository ports, `IWaveformCodeAllocator`; references `Shenok.Back.SharedKernel`; builds clean |
| `Shenok.Back.ContentService.Application` | **§5 implemented** — use cases, ports, playlist signer, caller checks; references Domain, Application.Abstractions, and WaveformCodec. `Class1.cs` removed |
| `Shenok.Back.ContentService.Infrastructure` | **§6 implemented and hardened** — Postgres, repositories, outbox rows, private blob storage, FFmpeg packager. Saves are asynchronous. A handler failure does not fail a committed save. A voice row requires its page. `Class1.cs` removed. The API host registers this layer |
| `Shenok.Back.ContentService.Api` | **§7 implemented and hardened** — health, shared middleware, creator and internal routes, gateway caller headers, playback signing settings. Internal authority is an endpoint mark, not a URL prefix. The API key comparison is fixed-time. A blank key fails startup. `Database:MigrateOnStartup` defaults to true |
| Legacy `Shenok.ContentService.Domain` | Removed from `Shenok.Back.slnx`. The stub `Class1.cs` and project file are deleted |
| Shared kernel | `AggregateRoot<TId>`, `IDomainEvent`, `DomainException`, plus **`DomainEvent`** base (`EventId`, `OccuredOn`) used by Content page/waveform events (Identity events unchanged) |
| `Shenok.Back.WaveformCodec` | Exists for phase 2 register/layout; Recognition decode comes in phase 5 |
| `tests/.../ContentService.Domain.Tests` | **Created** — xUnit, Domain only; §4 rules green |
| `tests/.../ContentService.Application.Tests` | **Created** — xUnit, in-memory fakes; **53 tests green**. Does not hit Postgres, blob storage, or FFmpeg |
| `tests/.../ContentService.Infrastructure.Tests` | **Created** — xUnit. **116 tests green** against local Postgres and Azurite when Docker is absent, and Testcontainers when Docker is present |
| `tests/.../ContentService.Api.Tests` | **Created** — xUnit. **39 tests green**. Real controllers and shared middleware, in-memory stores. No Postgres, Azurite, FFmpeg, or packaging actor |

**Domain behavior locked in code (document for §4 tests):**

- `WaveformMapping.Revoke()` **throws** if already revoked (`WaveformAlreadyRevokedException`), not idempotent.
- Archived `Page`: `ReorderVoices`, `AddVoiceReference`, `UpdateMetadata`, and `Publish` throw (`PageArchivedException`); order is frozen.
- `Page.AddVoiceReference(voiceId, packagingStatus)` — Draft may attach Pending/Failed/Ready. **Published may attach only Ready** so a live page cannot pick up a non-ready voice. Application loads the voice and passes current status.
- `Page.Publish(IReadOnlyDictionary<VoiceId, PackagingStatus>)` — application loads voices and passes readiness; missing voice id ⇒ not ready. **Not idempotent** (`PageAlreadyPublishedException`) — use case maps that to `ConflictException`.
- Packaging transitions: `Pending → Ready` (`CompletePackagingSuccess` / `MarkPackagingReady`); `Pending → Failed` (`CompletePackagingFailure`); `Failed → Ready` **only** via `RetryPackagingSuccess` / `RetryPackagingReady`. **Ready cannot fail or be packaged again.**
- `AudioAsset.PendingUpload`: `SizeBytes` must be `> 0` and `≤ 100 MB` (`AudioAsset.MaxSourceSizeBytes`). Application still validates **before** blob write.
- `Voice.UpdateTitle(..., pageIsArchived)` and `WaveformMapping.Register(..., targetPageIsArchived)` trust the caller. Application **must load the page** and pass the real archived flag. Domain does not load `Page`.
- Admin bypass for owner checks: **application only** (`Page.EnsureOwnedBy`); domain does not read roles.
- Counters have **no increment methods**. Phase 6 updates `PageCounter` / `VoiceCounter` with guarded SQL, never via `Page`/`Voice`.
- `IWaveformMappingRepository.CodeExistsAsync` — any row with that code (active or revoked); codes are not reused.

**The code for this plan is written:** domain, domain tests, application, application tests, infrastructure, infrastructure tests, and the API. Legacy `Shenok.ContentService.Domain` is out of the solution. Counter routes apply `ApplySubscriberDelta` and `IncrementPlayCount`. HTTP 501 remains only when a caller throws `CounterUpdateDeferredException`. Waveform register and revoke write their outbox rows, and `RabbitMqWaveformEventPublisher` publishes them when `Messaging:Enabled` is true. §9 is wired in the AppHost. `appsettings.json` keeps `Messaging:Enabled` false.

---

## 1. Foundation — projects and shared dependencies

Mirror Identity’s layering and references ([scope.md](scope.md) §6).

- [x] **1.1** Add `ProjectReference` from `Shenok.Back.ContentService.Domain` → `Shenok.Back.SharedKernel`.
- [x] **1.2** Application references Domain, `Shenok.Back.Application.Abstractions`, and `Shenok.Back.WaveformCodec`.
- [x] **1.2b** Infrastructure references Application and Domain.
- [x] **1.2c** Api → Application, Infrastructure, `Shenok.Back.Api.Shared`.
- [x] **1.3** Confirm solution (`Shenok.Back.slnx`) points only at `Shenok.Back.ContentService.*`; delete or exclude legacy `Shenok.ContentService.Domain`.
- [x] **1.4** Application `Class1.cs` removed.
- [x] **1.4b** Infrastructure `Class1.cs` removed.
- [x] **1.4c** Remove the Api `Class1.cs` placeholder when that layer gains real types. The WeatherForecast template is removed.
- [x] **1.5** Create domain folder layout (Identity-shaped):

```text
Shenok.Back.ContentService.Domain/
├── Aggregates/
│   ├── Pages/
│   ├── Voices/
│   ├── WaveformMappings/
│   └── Counters/          # projection rows, not business-mutated via Page/Voice aggregates
├── Repositories/
├── DomainEvents/
├── Exceptions/
└── Services/              # domain ports only (e.g. code assignment), no EF/HTTP
```

- [x] **1.6** Add test project `tests/Content/Shenok.Back.ContentService.Domain.Tests` (xUnit, no database), referencing Domain only.
- [x] **1.7** Add `tests/Content/Shenok.Back.ContentService.Application.Tests` (xUnit, no database). Covers caller rules, upload-before-blob, publish, packaging retry and the save race, waveform allocation including three exhausted codes, signed playback, and request validators. 53 tests green.

**Shared projects used by Content (by layer):**

| Shared project | Used where | Purpose |
| :--- | :--- | :--- |
| `Shenok.Back.SharedKernel` | Domain | `AggregateRoot<TId>`, `IDomainEvent`, `DomainEvent` base, `RaiseDomainEvent`, `DomainException` |
| `Shenok.Back.WaveformCodec` | Application (register layout) + tests | Encode bar heights / decode round-trip; **no** EF or ASP.NET in codec |
| `Shenok.Back.Application.Abstractions` | Application | `IUseCase<,>`, `NotFoundException`, `ConflictException`, etc. |
| `Shenok.Back.Api.Shared` | Api | Correlation id, problem details, validation filter, use-case scan |

---

## 2. Domain — strongly typed ids and value objects

All aggregates inherit `AggregateRoot<TId>` from SharedKernel. State changes go through methods; no public setters for invariants.

### 2.1 Identifiers (wrap `Guid` unless noted)

- [x] `PageId`
- [x] `VoiceId`
- [x] `WaveformId`
- [x] `OwnerId` (references Identity `UserId` semantically; store `Guid` in Content)
- [x] `WaveformCode` (positive integer, ≤ 40 bits — **not** a `Guid`; unique in persistence)

Follow Identity conventions: factory `New()`, equality, explicit conversion from `Guid` only at application boundary.

### 2.2 Enumerations and small types

- [x] `PageStatus` — `Draft`, `Published`, `Archived`
- [x] `PackagingStatus` — `Pending`, `Ready`, `Failed` (on `AudioAsset`)
- [x] `WaveformMappingStatus` — `Active`, `Revoked`
- [x] `WaveformTargetType` — `Page`, `Voice`
- [x] `LayoutVersion` — start with **1** (24 bars, 8 heights; matches codec v1)

### 2.3 Value objects

- [x] **`AudioAsset`** — `SourceStorageKey`, `SourceContentType`, `SizeBytes`, `PlaylistStorageKey`, `SegmentPrefix`, `PackagingStatus`
  - Invariants: keys non-empty when set; `0 < SizeBytes ≤ 100 MB`; playlist/segment fields set when `Ready`
  - Factory for **pending upload** (source key + content type + size only)
  - Methods: `MarkPackagingReady` (Pending → Ready) / `MarkPackagingFailed` (Pending → Failed) / `RetryPackagingReady` (Failed → Ready). Duration lives on `Voice`, set when packaging completes. Ready cannot fail.
- [x] **`PageTitle`**, **`PageDescription`**, **`CoverImageUrl`** (or single `PageMetadata` VO if you prefer Identity-style grouping)
- [x] **`VoiceTitle`**

### 2.4 Domain exceptions

Content-specific types deriving from `DomainException` (mirror `IdentityExceptions` pattern), e.g.:

- [x] Cannot publish: no voices / voice not `Ready` / voice `Failed` or `Pending`
- [x] Cannot mutate: not owner (owner checks may also live in application with roles — document where admin bypass lives)
- [x] Invalid reorder: voice id not on page / duplicate ids in order
- [x] Waveform: cannot revoke twice / register on archived page (if you enforce at domain)
- [x] Audio asset: invalid transition (e.g. issue playback when not `Ready`)

---

## 3. Domain — aggregate roots and behavior

### 3.1 Aggregate: `Page` (`AggregateRoot<PageId>`)

**State:** title, description, cover URL, `OwnerId`, private ordered list of `VoiceId`, `CreatedAt`, `PageStatus`.

**Not on aggregate:** `SubscriberCount` (lives on `PageCounter` row, phase 6 increments).

- [x] **Factory** `CreateDraft(ownerId, title, description, cover?)` → `Draft`, empty voice list, domain event optional (`PageCreated` — in-process only unless you plan analytics later)
- [x] **`UpdateMetadata(...)`** — only in `Draft` or `Published` (decide: allow edit when published; scope allows update before archive)
- [x] **`AddVoiceReference(voiceId, packagingStatus)`** — append to order (voice entity created separately; page only holds ids). Draft may attach any status. Published attaches **Ready only**.
- [x] **`ReorderVoices(IReadOnlyList<VoiceId> newOrder)`** — same multiset as current list, new order only
- [x] **`Publish()`** — requires ≥ 1 voice; **every** referenced voice must be `Ready` (page either loads voice readiness via domain service callback or publish is orchestrated in application after loading voices — prefer **application coordinates** but **domain method** `Publish(IReadOnlyDictionary<VoiceId, PackagingStatus> readiness)` to keep rule in domain)
- [x] **`Archive()`** — from `Published` or `Draft`; hides from new scans; does not delete waveform history
- [x] Invariants: cannot publish from `Archived`; archived page does not change episode order semantics for existing unlocks (Engagement owns unlock)

**Domain events (in-process):** e.g. `PagePublishedDomainEvent`, `PageArchivedDomainEvent` — optional for MVP; **integration** waveform events belong on `WaveformMapping`, not `Page`.

### 3.2 Aggregate: `Voice` (`AggregateRoot<VoiceId>`)

**State:** `PageId`, title, `DurationSeconds`, `AudioAsset`, optional high-level `Status` if distinct from packaging (scope lists both — align: packaging drives playback; extra `Status` only if needed for creator UI)

**Not on aggregate:** `PlayCount` (`VoiceCounter` row).

- [x] **Factory** `CreatePending(pageId, title, sourceKey, contentType, sizeBytes)` → `AudioAsset` pending
- [x] **`UpdateTitle(title, pageIsArchived)`** — blocked when the page is archived. Application loads the page and passes the real flag. MVP: no voice delete, only archive page.
- [x] **`CompletePackagingSuccess(durationSeconds, playlistKey, segmentPrefix)`** — Pending → Ready; sets duration from packager
- [x] **`RetryPackagingSuccess(...)`** — Failed → Ready only; first success must use `CompletePackagingSuccess`
- [x] **`CompletePackagingFailure()`** — Pending → Failed. Ready cannot fail.
- [x] Invariants: duration > 0 only when `Ready`; client cannot set duration

### 3.3 Aggregate: `WaveformMapping` (`AggregateRoot<WaveformId>`)

**State:** `WaveformCode`, `WaveformTargetType`, `TargetId` (`PageId` or `VoiceId`), `LayoutVersion`, `RegisteredAt`, `WaveformMappingStatus`.

- [x] **Factory** `Register(code, targetType, targetId, layoutVersion)` → `Active` (+ `RegisterForPage` / `RegisterForVoice`; `targetPageIsArchived` enforced at register)
- [x] **`Revoke()`** — idempotent or throw if already revoked (pick one; tests should lock behavior) → **throws** on second revoke
- [x] Many **active** mappings per target allowed
- [x] **Domain events for integration (outbox in phase 5):** define now, raise on register/revoke:
  - `WaveformRegisteredDomainEvent` → maps to outbox `WaveformRegistered`
  - `WaveformRevokedDomainEvent` → maps to outbox `WaveformRevoked`
  - Phase 2: events collected on aggregate; **publisher** wired in phase 5

### 3.4 Counter entities (not aggregate roots)

These are **projection rows**, updated later by guarded SQL (phase 6), not by loading `Page`/`Voice`.

- [x] **`PageCounter`** — `PageId` PK, `SubscriberCount` (long, default 0)
- [x] **`VoiceCounter`** — `VoiceId` PK, `PlayCount` (long, default 0)
- [x] No domain methods that increment from `Page`/`Voice` aggregates (document in code comments)

### 3.5 Repository interfaces (domain)

- [x] `IPageRepository` — get by id, add, update; optional list by owner
- [x] `IVoiceRepository` — get by id, by page ids, add, update
- [x] `IWaveformMappingRepository` — get by id, by code, by target, add, update; **exists active code** for assigner (`CodeExistsAsync` — any mapping with that code)
- [x] `IWaveformCodeAllocator` or domain service port — **assign unique `WaveformCode`** (implementation may use DB sequence or retry on unique violation)

---

## 4. Domain tests (no database)

Target the phase 2 exit rules at pure domain level first.

- [x] Publish rejected when zero voices
- [x] Publish rejected when any voice `Pending` or `Failed`
- [x] Publish succeeds when all voices `Ready`
- [x] Reorder preserves same voice id set; rejects unknown or duplicate ids
- [x] Archive does not invent a second episode order (reorder after archive blocked)
- [x] Voice: pending → ready sets duration; failed cannot publish page
- [x] Waveform: register active; revoke → not active; second revoke **throws**
- [x] `AudioAsset` invariants and transitions (including explicit Failed → Ready retry)
- [x] Published page rejects a non-ready voice on `AddVoiceReference`; Ready attach is allowed
- [x] Source size `> 0` and `≤ 100 MB`

Add codec tests in `Shenok.Back.WaveformCodec.Tests` (may already exist): round-trip, correction budget — not duplicated in Content domain tests.

---

## 5. Application layer (after domain)

Use cases under `{Feature}/UseCases/{Name}/`, implementing `IUseCase<,>` from `Shenok.Back.Application.Abstractions`. Requests use primitive `Guid`/strings; map to typed ids inside execute.

### 5.1 Pages

- [x] Create draft page
- [x] Update page metadata
- [x] Publish page (load voices, call domain publish rule; already published → `ConflictException`)
- [x] Archive page
- [x] Get page (internal/Gateway later)
- [x] Reorder voices

**Authorization:** only `OwnerId` or admin role. `IContentCaller` carries the user id and roles. The API must fill it from `X-User-Id` and `X-User-Roles`. The request body does not carry the owner.

### 5.2 Voices

- [x] Upload voice — validate size/duration limits **before** blob write (domain also rejects size `≤ 0` or `> 100 MB`); create `Voice` pending; return upload receipt. Key is `sources/{guid}`. A failed save deletes the object; if that delete also fails, both errors are returned together.
- [x] Add voice to page — load voice packaging status; `AddVoiceReference(id, status)`. On a **Published** page, attach only after packaging is `Ready`.
- [x] Packaging worker: first success → `CompletePackagingSuccess`; retry after fail → `RetryPackagingSuccess`. Duration comes only from `IAudioPackager`, capped at 60 minutes. A voice that is already `Ready` is not packaged again. If save throws `InvalidPackagingTransitionException` and the reloaded voice is `Ready`, the use case returns that voice.
- [x] Update voice title — load the page and pass the real `pageIsArchived` flag

### 5.3 Waveforms

- [x] Register waveform — allocate code, persist mapping, return **bar layout** from `Shenok.Back.WaveformCodec`. Load the page and pass the real archived flag. Archived pages and unattached voices do not allocate. A reserved code retries; three failures become `ConflictException`.
- [x] Revoke waveform

### 5.4 Playback (internal)

- [x] Issue playlist — voice `Ready`; mapping `Active` when scan-driven; rewrite playlist with signed Gateway segment URLs; **no** unlock check (Engagement/Gateway). `HlsPlaylistSigner` plus `PlaybackSigningSettings`.

### 5.5 Counters (internal, phase 6 behavior; **schema in phase 2**)

- [x] Apply subscriber delta / play increment — **phase 2 stub**. Valid internal commands throw `CounterUpdateDeferredException` and do not change a count. Idempotent SQL stays in phase 6.

### 5.6 Ports (`Application/Common/Interfaces`)

- [x] `IUnitOfWork` — `SaveChangesAsync` only. The content context rejects a synchronous save.
- [x] `IBlobStorage` (upload source, store HLS artifacts). `PutAsync` must stop at the declared size.
- [x] `IAudioPackager` (FFmpeg/ffprobe behind interface). Relative playlist names. Do not write artifacts past 60 minutes.
- [x] `IPlaylistSigner` — implemented in the application project by `HlsPlaylistSigner`
- [x] `IContentCaller` — user id, `Admin`, `ContentCreator`, and internal-service flag. The API adapter is `HttpContentCaller`. `IsInternalService` is the `[InternalService]` endpoint mark, not the URL prefix.

- [x] `DependencyInjection.cs` — `AddContentApplication` scans this assembly for use cases and registers the playlist signer. FluentValidation validators live beside each request. `AddShenokApi` scans them when the API project is wired. The host must register `PlaybackSigningSettings` and `IContentCaller` before the first request.

---

## 6. Infrastructure layer

Application is ready for this layer. Implement the ports above. Do not increment counters here; create the `PageCounter` and `VoiceCounter` tables only.

- [x] **Postgres** `ContentDbContext` implementing `IUnitOfWork`. `SaveChangesAsync` is the only save path. The synchronous `DbContext.SaveChanges` throws, so a handler cannot block the calling thread.
- [x] EF configurations: owned `AudioAsset`, ordered `VoiceId` list on `Page` as `jsonb` (`voice_ids` is the only episode order)
- [x] Unique index on `WaveformCode`. On violation, throw `WaveformCodeAlreadyUsedException`. Match the index name `ix_waveform_mappings_waveform_code` from `ConstraintName` or from the Postgres message. Do not treat every unique violation on the table as a code collision, and do not enable `Include Error Detail`.
- [x] Any unique violation detaches every `Added` entry so the same context can save the next row.
- [x] Unique indexes on source key, playlist key, and segment prefix
- [x] `voices.page_id` references `pages.id` and restricts delete. A voice cannot be stored without its page. Migration `VoiceRequiresPage`.
- [x] Repositories implementing domain interfaces
- [x] Domain event dispatcher + interceptor. Snapshot in `SavingChangesAsync`, write the outbox row before commit, dispatch after commit through a closed set of handler calls. A handler exception is logged and does not fail the committed save. Waveform register/revoke rows are added to `outbox_messages` before commit.
- [x] **Blob:** `Azure.Storage.Blobs` 12.30.1. Connection string `blobs`. Container stays private. Accepted types are the audio allow-list plus `application/vnd.apple.mpegurl` and `video/mp2t`.
- [x] **Packaging:** `VoicePackagingWorker` calls `PackageVoiceUseCase` for `Pending` voices. `FfmpegAudioPackager` probes duration, refuses work past 60 minutes, stores a relative HLS playlist, and drains process output under the process timeout.
- [x] **Outbox table** + `OutboxMessage` for `WaveformRegistered` and `WaveformRevoked` (same transaction as the mapping). `RabbitMqWaveformEventPublisher` publishes unpublished rows when messaging is enabled. The test hosts leave `Messaging:Enabled` false and do not open a broker.
- [x] Initial EF migration `InitialContent`

---

## 7. API layer

- [x] Replace WeatherForecast with health + shared middleware from `Shenok.Back.Api.Shared`
- [x] Controllers call use cases only (no repositories)
- [x] Creator routes (auth via Gateway later): draft, update, upload, reorder, publish, archive, register/revoke waveform
- [x] Internal routes: `POST /internal/playback`, `GET /internal/voices/{voiceId}/segments/{*path}`, `POST /internal/pages/{pageId}/subscribers`, and `POST /internal/voices/{voiceId}/plays`. The counter routes apply one guarded update. A duplicate idempotency key does not add again. HTTP 501 is only the `CounterUpdateDeferredException` path. The page catalog includes `subscriberCount`. A missing counter value is `0`. There is no separate `GET /internal/pages/{pageId}/counter`.
- [x] Forward/trust `X-User-Id`, `X-User-Roles`, `X-Correlation-Id`, `X-Internal-Key` (same as Identity internal pattern)
- [x] **Caller authority.** `IsInternalService` is true only for an endpoint marked `[InternalService]`. `InternalServiceScopeFilter` sets that flag after the API key middleware accepts the request. A path that starts with `/internal`, and a client header, do not grant it. The accepted value is the Boolean `true`, not the string `"true"`.
- [x] **API key.** Comparison hashes both values with SHA-256 and uses `CryptographicOperations.FixedTimeEquals`. A missing key and a wrong key return the same 401 detail. `ContentHost.RequireApiKey` rejects a blank key before the process listens. `/health` and `/swagger` stay exempt. `/` is not a public redirect.
- [x] **Revoked scan playback** is `409 Conflict`, the same status as a second revoke. The use case maps `WaveformNotActiveException` to `ConflictException`.
- [x] **Use case registration is idempotent.** `AddContentApplication` and `AddShenokApi` both scan the application assembly; the second scan does not register the same use case again.
- [x] **Startup migration** stays on by default. `Database:MigrateOnStartup=false` skips `MigrateAsync` so a host can boot without applying schema.

`UseCaseHttp` validates the request the use case executes, including values composed from the route and the body. `ValidationFilter` still rejects an action argument that is itself a use-case request. Those two checks stay separate because the route id is not part of the body.

Packaging no longer uses `BackgroundService`. When `Packaging:Enabled` is true, the API host starts one local actor, `VoicePackagingCoordinator`. That actor polls `Pending` voices and runs them through an Akka.Streams `SelectAsync` graph. `Packaging:Parallelism` is the only scale knob (1 by default, 2 maximum). Cluster sharding, routers, and distributed pub/sub are not used: a voice has no in-memory actor state, and FFmpeg shares the API process. The packaging caller is `PackagingCaller`, not the HTTP caller. The actor is not registered when packaging is disabled, so a host can still start without opening Postgres for a poll.

API tests live in `tests/Content/Shenok.Back.ContentService.Api.Tests` (**39 green**). They host the real controllers and shared middleware with in-memory stores. They do not open Postgres, Azurite, or FFmpeg, and they do not start the packaging actor.

---

## 8. Integration tests

- [x] One **Postgres Testcontainers** test: duplicate `WaveformCode` → unique violation mapped to `WaveformCodeAlreadyUsedException`, and the added mapping is detached. The same fixture uses local Postgres when Docker is not running.
- [x] One test: page stores **ordered** voice ids correctly across reload
- [x] One blob test: `PutAsync` stops at the declared size and does not store a larger stream. The container stays private and an anonymous read is rejected.
- [x] Packaging pipeline test: a real packager returns a relative playlist and a probed duration, and refuses a source past the duration limit.
- [x] The suite also covers schema checks, the voice-to-page foreign key, outbox commit behavior, worker isolation, storage-key rules, and the content-type allow-list. **116 tests green.**

---

## 9. Aspire / hosting

Wired in [AppHost.cs](Shenok.Back/src/AppHost/Shenok.Back.AppHost/AppHost.cs). The Content service does not reference Aspire.

- [x] Postgres database `content`
- [x] Azurite for blob
- [x] Content API resource with **FFmpeg** in the container image for packaging
- [x] Connection strings from the AppHost. `Messaging__Enabled=true` is an AppHost environment variable. It is not copied into the test hosts.

---

## 10. Suggested implementation sequence (your stated focus)

You asked to **start with Domain + Shared kernel**. Recommended order:

1. **§1.1–§1.5** — SharedKernel reference and folder structure  
2. **§2** — ids, enums, value objects, exceptions  
3. **§3.1–§3.3** — `Page`, `Voice`, `WaveformMapping` aggregates with methods and domain events  
4. **§3.4–§3.5** — counter entity types + repository interfaces  
5. **§4** — domain tests until publish/reorder/waveform rules are green — **done**  
6. **§1.2–§1.4** — Application, Infrastructure, and Api references are done. Legacy `Shenok.ContentService.Domain` is out of the solution. The API WeatherForecast placeholder is gone.  
7. **§5 application — done**, including `tests/Content/Shenok.Back.ContentService.Application.Tests` (53 green).  
8. **§6 infrastructure — done.** Postgres, private blobs, FFmpeg packaging, the waveform outbox, and the RabbitMQ publisher. **§8 infrastructure tests — done** (116 green on the earlier run). **§7 API — done and hardened.** Internal authority is an endpoint mark, the API key compare is fixed-time, a revoked scan is `409`, and the counter routes apply the ledger. The packaging poll is a local Akka.Streams coordinator. `UseCaseHttp` validates the composed request. `AddUseCasesFrom` ignores a use case that is already registered.  

---

## 11. Out of scope for this plan (defer)

- Engagement unlock/follow (phase 3)
- Gateway scan saga (phase 4)
- The RabbitMQ publisher and the Recognition inbox were later plans. Both are now in the tree. This Content plan does not own the Recognition decoder.
- Counter increment idempotency was phase 6. `PostgresCounterLedger` now applies it. Do not add a second counter path.
- Public catalog/search, recommendations, notifications

---

## 12. Quick reference — aggregates vs shared kernel

```text
Shenok.Back.SharedKernel
  └── AggregateRoot<TId>
        ├── Page : AggregateRoot<PageId>
        ├── Voice : AggregateRoot<VoiceId>
        └── WaveformMapping : AggregateRoot<WaveformId>

PageCounter / VoiceCounter → plain entities. PostgresCounterLedger updates them with guarded SQL.
```

The ContentService described by this plan is written, including the API caller, the fixed-time key check, the revoked-scan conflict status, the publisher, the counter ledger, and the AppHost resource in §9.
