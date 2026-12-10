# Content infrastructure layer

The Content infrastructure project now implements the ports the application layer already depends on. A creator upload can be stored in a private blob container, a background worker can package it with FFmpeg, and a waveform registration can be saved in Postgres with its integration row in the same transaction. Nothing in this layer increments a play count or a subscriber count. The API host is not wired yet, and the outbox publisher remains phase 5.

`Shenok.Back.ContentService.Infrastructure` references `Shenok.Back.ContentService.Application` and `Shenok.Back.ContentService.Domain`. The placeholder `Class1.cs` is gone. The project builds with no warnings. The 53 application tests still pass; they do not open Postgres, Azurite, or FFmpeg.

## What the host must supply

`AddContentInfrastructure` reads two connection strings and two option sections.

| Setting | Purpose |
| :--- | :--- |
| `ConnectionStrings:content` | Postgres database for pages, voices, waveforms, counters, and the outbox |
| `ConnectionStrings:blobs` | Azure Blob connection string. Aspire/Azurite should publish this name |
| `BlobStorage:ContainerName` | Private container. Default `content`. Lowercase, 3–63 characters |
| `Packaging:Enabled` | Default `true`. `false` leaves the worker idle |
| `Packaging:FfmpegPath` / `FfprobePath` | Executable paths. Default `ffmpeg` and `ffprobe` on `PATH` |
| `Packaging:ProcessTimeoutSeconds` | 30–3600. Default 1800 |
| `Packaging:PollSeconds` | 1–60. Default 5 |
| `Packaging:BatchSize` | 1–8 pending voices per poll. Default 8 |

Invalid options fail at host start. The API must still register `IContentCaller` and `PlaybackSigningSettings` before it serves HTTP. The packaging worker does not use that HTTP caller. It passes an internal caller into `PackageVoiceUseCase` itself.

Design-time migrations use `ContentDbContextFactory`, which points at local Postgres database `content`. The running host does not use that string.

Apply the schema with:

```bash
dotnet ef database update \
  --project src/Services/Content/Shenok.Back.ContentService.Infrastructure \
  --startup-project src/Services/Content/Shenok.Back.ContentService.Infrastructure
```

The migration is `InitialContent`. It has not been applied to a database in this session. Postgres was not running on `localhost:5432`.

## How a request moves through this layer

**Save a page, voice, or waveform.** The use case calls a repository, then `IUnitOfWork.SaveChanges`. That is `ContentDbContext`. Reads are not tracked. `GetById` and the waveform code lookup use `AsTracking`, and `Update` marks the aggregate modified, so a reorder of the same `List<VoiceId>` is still written. Before the SQL is sent, `DomainEventDispatcherInterceptor` copies domain events and, for waveform register and revoke only, adds an `OutboxMessage` to the same change set. Postgres commits the aggregate and the outbox row together. After commit, the interceptor resolves `IDomainEventHandler<T>` from a new scope and then clears the in-memory events. An empty handler list does nothing. A failed save does not dispatch.

**Register a waveform code.** `PostgresWaveformCodeAllocator` takes the next value of `waveform_code_seq` (1 through 40 bits, not cyclic). The unique index `ix_waveform_mappings_waveform_code` is the backstop. A unique violation on `waveform_mappings` becomes `WaveformCodeAlreadyUsedException`, and the added mapping plus its uncommitted outbox row are detached so the register use case can try another code in the same context. Any other unique violation becomes `ConflictException`. Codes are not reused: `nextval` is not rolled back, and `CodeExistsAsync` counts revoked rows.

**Upload a source.** `AzureBlobStorage.PutAsync` checks the key and content type, reads at most the declared size, and stops. A short stream is deleted and rejected. A longer stream is cut at the declared size and the extra bytes are not stored. The write uses `If-None-Match: *`, so an existing object is not replaced. The container is created as private and the access policy is set to `PublicAccessType.None`. Object keys must look like `sources/{id}` or `packages/{id}/index.m3u8`: one path, no `..`, no backslash, no scheme.

**Package a pending voice.** `VoicePackagingWorker` polls `packaging_status = 'Pending'`. For each id it opens a scope and runs `PackageVoiceUseCase`. The packager downloads the source with a hard cap of 100 MB, runs `ffprobe`, and returns `duration-exceeded` without encoding when the probe is over the caller's limit (the use case passes 60 minutes). `ffmpeg` is started with `UseShellExecute = false` and an argument list. Protocol whitelist is `file,crypto`, so a crafted playlist inside the upload cannot make FFmpeg fetch a remote URL. The stored playlist contains only `seg_#####.ts` names. Segment bytes are uploaded first, then `index.m3u8`. The segment prefix (`packages/{id}/`) is stored on the voice and is not written into the playlist, which is what `HlsPlaylistSigner` requires. A voice that is already `Ready` is not packaged again; that rule stays in the use case.

**Counters.** `page_counters` and `voice_counters` exist so phase 6 does not need a catalog migration. Both counts default to 0 and cannot be negative. This layer has no increment method.

## Security choices

- Blob container access is private. Segment bytes are not given a public URL here. Playback still goes through the application signer.
- Upload size is enforced while the stream is read, not by trusting `Content-Length` alone. Text reads are bounded the same way.
- Storage keys are an allow-list. User file names are never part of a key or an FFmpeg argument.
- FFmpeg and ffprobe are not invoked through a shell. Configured tool paths reject control characters and shell metacharacters. Process output is capped. A missing executable throws, so the voice stays `Pending` and is retried, instead of being marked `Failed` because the host is misconfigured.
- A probed duration above the cap does not produce HLS objects.
- Waveform codes come from a Postgres sequence and a unique index. The sequence cannot cycle and cannot exceed 40 bits. The database also rejects a code, layout, target type, or status outside the domain sets.
- A ready voice row must have a positive duration of at most 3600 seconds and both packaging keys. Pending and failed rows must not have them.
- The outbox payload is a fixed record. It is not a serialization of an arbitrary object graph. The row id is the domain event id, and EF is told not to generate a different one.
- Connection strings are required and are not given defaults in the running host. The design-time factory string is local only, matching Identity.
- Automatic command retry is not enabled. Replaying a unique-index failure or an outbox insert would hide the conflict the register use case has to see.

## Files

### Composition

| File | Role |
| :--- | :--- |
| `Shenok.Back.ContentService.Infrastructure.csproj` | `net10.0` project. References the application and domain. Packages: EF Core 10.0.14, Npgsql provider 10.0.3, `Azure.Storage.Blobs` 12.30.1. Design-time EF assets are private. |
| `GlobalUsings.cs` | Hosting, configuration, logging, and DI namespaces used across the project. |
| `DependencyInjection.cs` | `AddContentInfrastructure`. Registers the context, repositories, allocator, blob client, packager, and worker. |

### Postgres

| File | Role |
| :--- | :--- |
| `Persistence/ContentDbContext.cs` | `IUnitOfWork`. No-tracking by default. Maps the waveform-code unique violation and detaches the failed insert. |
| `Persistence/ContentDbContextFactory.cs` | Design-time factory for `dotnet ef`. |
| `Persistence/WaveformCodeAllocator.cs` | `IWaveformCodeAllocator`. `nextval('waveform_code_seq')`. |
| `Persistence/Configurations/PageConfiguration.cs` | Table `pages`. Title, description, cover, owner, status. `voice_ids` is `jsonb` and is the episode order. |
| `Persistence/Configurations/VoiceConfiguration.cs` | Table `voices`. `AudioAsset` is an owned type on this table. Unique source key, playlist key, and segment prefix. Packaging check constraint. |
| `Persistence/Configurations/WaveformMappingConfiguration.cs` | Table `waveform_mappings`. Unique `ix_waveform_mappings_waveform_code`. Target index for lookup. |
| `Persistence/Configurations/PageCounterConfiguration.cs` | Table `page_counters`. Schema only. |
| `Persistence/Configurations/VoiceCounterConfiguration.cs` | Table `voice_counters`. Schema only. |
| `Persistence/Configurations/OutboxMessageConfiguration.cs` | Table `outbox_messages`. Partial index `ix_outbox_messages_unpublished` for the phase 5 publisher. |
| `Persistence/Conversions/VoiceIdListConversion.cs` | JSON array of voice ids. Rejects duplicates and lists above `AudioLimits.MaxVoicesPerPage` (500). Snapshots the list so an in-place reorder is detected. |
| `Persistence/Repositories/PageRepository.cs` | `IPageRepository`. |
| `Persistence/Repositories/VoiceRepository.cs` | `IVoiceRepository`. An empty page-id list does not hit the database. |
| `Persistence/Repositories/WaveformMappingRepository.cs` | `IWaveformMappingRepository`. `CodeExistsAsync` sees revoked rows. |
| `Persistence/Migrations/20261107090248_InitialContent.cs` | Creates the sequence, six tables, check constraints, and indexes. |
| `Persistence/Migrations/20261107090248_InitialContent.Designer.cs` | Generated EF model companion. |
| `Persistence/Migrations/ContentDbContextModelSnapshot.cs` | Generated model snapshot for the next migration. |

### Events and outbox

| File | Role |
| :--- | :--- |
| `Persistence/DomainEvents/DomainEventDispatcher.cs` | Same shape as Identity. New scope, `GetServices`, one handler invocation per registration. |
| `Persistence/Interceptors/DomainEventDispatcherInterceptor.cs` | Snapshots events in `SavingChanges`. Writes waveform outbox rows in that same save. Dispatches in-process handlers only after commit. On failure, drops the uncommitted outbox ids so a retry can insert them. |
| `Persistence/Outbox/OutboxMessage.cs` | `WaveformRegistered` or `WaveformRevoked`. Payload is event id, time, waveform id, code, layout version, target type, and target id. `PublishedOn` stays null until phase 5. |

Page created, published, and archived events stay in-process. They do not get an outbox row.

### Blob storage

| File | Role |
| :--- | :--- |
| `Storage/AzureBlobStorage.cs` | `IBlobStorage`. Private container, bounded put, bounded text read, idempotent delete, and the binary download the packager uses. |
| `Storage/BoundedReadStream.cs` | Stops reading at a declared number of bytes and does not dispose the caller's stream. |
| `Storage/StorageKeyRules.cs` | Allow-list for object keys. |
| `Storage/BlobStorageOptions.cs` | Container name check. |

### Packaging

| File | Role |
| :--- | :--- |
| `Packaging/FfmpegAudioPackager.cs` | `IAudioPackager`. Probe, duration cap, local HLS, relative playlist check, upload, and cleanup of both temp files and a failed blob write. |
| `Packaging/PackagingOptions.cs` | Tool paths, timeout, poll interval, batch size, enabled flag. |
| `Packaging/VoicePackagingWorker.cs` | Polls pending voices and calls `PackageVoiceUseCase` as an internal caller. One batch at a time. A failure on one voice does not stop the rest of the batch. |

## What this layer does not do

- It does not add controllers, gateway headers, or `IContentCaller` from `X-User-Id`. That is §7.
- It does not publish `outbox_messages` to RabbitMQ. `PublishedOn` is reserved for phase 5.
- It does not insert or increment `page_counters` or `voice_counters`.
- It does not retry a `Failed` voice. `PackageVoiceUseCase` can retry one when a caller asks; the worker only selects `Pending`.
- It does not enable EF's execution-strategy retry. Callers see unique violations directly.
- It does not include the §8 tests: duplicate waveform code against Postgres, ordered voice ids across a reload, or a blob put that stops at the declared size. Those need Postgres and Azurite.
- Aspire still has to add the `content` database, the blob connection, and an image that contains FFmpeg. That is §9.

## Removed

`Shenok.Back.ContentService.Infrastructure/Class1.cs` was the unused placeholder. It is deleted.
