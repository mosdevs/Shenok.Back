# Infrastructure layer development
_Exported on 11/7/2026 at 12:40:07 GMT+3:30 from Cursor (3.28.7)_

---

**User**

@ContentPlan.md lets to start Infrastructure layer. code and compelete this layer.  Ensure that the tools you use are the best of their kind, and try to keep the number of different tools to a minimum. Focus on writing clean, principled, and concise code, and prioritize security. Once this layer is complete, provide a detailed breakdown of what has been done, which files have been created, the role each file plays within the application flow, and how it contributes to the application's development. I want this to serve as a comprehensive document of the work performed in this layer—something I can save and share with other developers to facilitate better future maintenance. use rtk for reduce token usage

---

**Cursor**

I'll start from `ContentPlan.md` and the existing Content service so the Infrastructure layer matches the domain and application boundaries already in place.

Infrastructure is still a placeholder. I’ll follow the Identity persistence pattern and the Content ports so Postgres, blob storage, and packaging stay inside the same boundaries.

The Identity persistence pattern is the template. Next I’ll read the Content domain types and application ports so the new persistence code matches them exactly.

The Content ports and the Identity persistence pattern are clear. I’ll add Postgres, private blob storage, and the FFmpeg packager in that same shape, with the waveform outbox written in the mapping transaction and no counter updates.

The Content infrastructure layer is in place. `Shenok.Back.ContentService.Infrastructure` now implements the application ports: Postgres, private blob storage, and FFmpeg packaging. The project builds with no warnings, and the 53 application tests still pass. The initial migration is generated and has not been applied, because Postgres was not running on `localhost:5432`.

A copy of this write-up is saved at `documents/cursor/cursor_content_infrastructure_layer.md`.

## What this layer does

A use case calls a repository and then `IUnitOfWork.SaveChanges`, which is `ContentDbContext`. Reads are not tracked. Loads that lead to an update use tracking, and `Update` marks the aggregate modified, so a reorder of the same voice list is still stored. Before the SQL is sent, the save interceptor copies domain events and, for a waveform register or revoke, adds an `OutboxMessage` to that same save. The mapping and the outbox row commit together. In-process handlers run only after the commit, from a new scope. Page events stay in-process and do not get an outbox row.

Waveform codes come from the Postgres sequence `waveform_code_seq` (1 through 40 bits, and it does not cycle). The unique index `ix_waveform_mappings_waveform_code` is the backstop. A duplicate on `waveform_mappings` becomes `WaveformCodeAlreadyUsedException`, and the new mapping plus its uncommitted outbox row are detached so the register use case can try another code. Any other unique violation becomes `ConflictException`.

Uploads go to a private blob container. `PutAsync` reads at most the declared size, rejects a short stream, and does not replace an existing object. Keys are an allow-list (`sources/{id}`, `packages/{id}/index.m3u8`). User file names are never part of a key.

`VoicePackagingWorker` polls voices whose packaging status is `Pending` and calls `PackageVoiceUseCase` as an internal caller. The packager downloads at most 100 MB, probes the duration, and does not encode when the probe is over 60 minutes. FFmpeg is started without a shell, and its protocol list is only `file` and `crypto`, so a crafted upload cannot make it fetch a remote URL. The stored playlist contains only `seg_#####.ts` names. The segment prefix is stored on the voice and is not written into the playlist.

`page_counters` and `voice_counters` exist so a later phase does not need a catalog migration. Both counts default to 0 and cannot be negative. This layer does not increment them.

## What the host must supply

| Setting | Purpose |
| :--- | :--- |
| `ConnectionStrings:content` | Postgres database |
| `ConnectionStrings:blobs` | Azure Blob / Azurite connection string |
| `BlobStorage:ContainerName` | Private container. Default `content` |
| `Packaging:Enabled` | Default `true`. `false` leaves the worker idle |
| `Packaging:FfmpegPath` / `FfprobePath` | Default `ffmpeg` and `ffprobe` on `PATH` |
| `Packaging:ProcessTimeoutSeconds` | 30–3600. Default 1800 |
| `Packaging:PollSeconds` / `BatchSize` | Default 5 seconds and 8 voices |

`AddContentInfrastructure` throws at startup when a connection string is missing or an option is invalid. The API still has to register `IContentCaller` and `PlaybackSigningSettings`. The worker does not read the HTTP caller.

Apply the schema with:

```bash
dotnet ef database update \
  --project src/Services/Content/Shenok.Back.ContentService.Infrastructure \
  --startup-project src/Services/Content/Shenok.Back.ContentService.Infrastructure
```

The migration is `InitialContent` (`20261107090248_InitialContent`).

## Files

**Composition**

- `Shenok.Back.ContentService.Infrastructure.csproj` references the application and domain projects. Packages are EF Core 10.0.14, Npgsql 10.0.3, and `Azure.Storage.Blobs` 12.30.1.
- `DependencyInjection.cs` is `AddContentInfrastructure`.
- `GlobalUsings.cs` shares the hosting and logging namespaces.

**Postgres**

- `Persistence/ContentDbContext.cs` is the unit of work and maps the waveform-code conflict.
- `Persistence/ContentDbContextFactory.cs` is the design-time factory. It points at local database `content`. The running host uses `ConnectionStrings:content`.
- `Persistence/WaveformCodeAllocator.cs` calls `nextval` on the sequence.
- `Persistence/Configurations/PageConfiguration.cs` maps `pages`. The episode order is the `jsonb` column `voice_ids`.
- `Persistence/Configurations/VoiceConfiguration.cs` maps `voices`. `AudioAsset` is owned on that table. Source key, playlist key, and segment prefix are unique. A check constraint ties packaging status to duration and keys.
- `Persistence/Configurations/WaveformMappingConfiguration.cs` maps `waveform_mappings` and the unique code index.
- `Persistence/Configurations/PageCounterConfiguration.cs` and `VoiceCounterConfiguration.cs` create the counter tables only.
- `Persistence/Configurations/OutboxMessageConfiguration.cs` maps `outbox_messages`, including the unpublished partial index the later publisher will scan.
- `Persistence/Conversions/VoiceIdListConversion.cs` stores the ordered voice ids and rejects duplicates or a list above 500.
- `Persistence/Repositories/PageRepository.cs`, `VoiceRepository.cs`, and `WaveformMappingRepository.cs` implement the domain repository ports. `CodeExistsAsync` counts revoked codes.
- `Persistence/Migrations/20261107090248_InitialContent.cs`, its designer, and `ContentDbContextModelSnapshot.cs` are the EF migration.

**Events**

- `Persistence/DomainEvents/DomainEventDispatcher.cs` resolves handlers from a new scope after commit.
- `Persistence/Interceptors/DomainEventDispatcherInterceptor.cs` snapshots events, writes the waveform outbox rows in the same save, and dispatches only after commit.
- `Persistence/Outbox/OutboxMessage.cs` stores `WaveformRegistered` or `WaveformRevoked`. The row id is the domain event id. `PublishedOn` stays empty until the phase 5 publisher.

**Blobs**

- `Storage/AzureBlobStorage.cs` implements `IBlobStorage`: private container, bounded put, bounded text read, idempotent delete, and the binary download the packager uses.
- `Storage/BoundedReadStream.cs` stops at the declared size and leaves the caller's stream open.
- `Storage/StorageKeyRules.cs` is the key allow-list.
- `Storage/BlobStorageOptions.cs` checks the container name.

**Packaging**

- `Packaging/FfmpegAudioPackager.cs` implements `IAudioPackager`: probe, 60-minute cap, local HLS, relative playlist check, upload, and cleanup.
- `Packaging/PackagingOptions.cs` holds the tool paths, timeout, poll, and batch size.
- `Packaging/VoicePackagingWorker.cs` polls pending voices and calls `PackageVoiceUseCase`. One failure does not stop the rest of the batch. Failed voices are left for an explicit retry.

`Class1.cs` is removed.

## Still outside this layer

The API is not wired, so nothing serves HTTP yet. Outbox rows are written and not published. Counter rows are not created or incremented by these repositories. Aspire still has to add the `content` database, the blob connection, and an image that contains FFmpeg. The Postgres, ordered-voice, and bounded-upload integration tests are the next test slice.

