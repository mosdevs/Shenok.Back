# Infrastructure testing design
_Exported on 11/7/2026 at 14:16:45 GMT+3:30 from Cursor (3.28.7)_

---

**User**

@ContentPlan.md I have completed the infrastructure implementation. Now, I would like you to handle the infrastructure testing. Please design these tests to evaluate all components of this layer in terms of functionality, security, clean coding practices, and reliability. Provide a comprehensive breakdown of the tests you have written—explaining their purpose and what specific aspects they assess—and then, based on the test results, suggest improvements to enhance performance, security, reliability, code structure, code cleanliness, and the overall operation of the application within this layer.    use akka .net skills for best codes and rtk and graphify to reduce token usage.

---

**Cursor**

I'll start from the content plan and the infrastructure layer, then design tests that cover behavior, security, and reliability. I'll use Graphify for structure and the relevant .NET skills before writing anything.

Infrastructure is Postgres, blob storage, and FFmpeg, with no test project yet. I'll pull the testing and EF Core skills, then map the layer in Graphify before writing tests.

Graphify shows persistence, unique-code handling, and the outbox. I'll read the infrastructure sources and the existing test style so the new tests match both.

The infrastructure layer is Postgres, private blob storage, and FFmpeg — no actors — so I’ll follow the Akka testing ideas that still apply: real dependencies, composition, and production DI. Next I’ll match the existing test projects and check Docker.

Postgres is already listening locally, and FFmpeg is installed. Docker is not, so the tests will use a real Postgres and Azurite, and use Testcontainers when Docker is present. I’ll add the test project next.

The test project is in the solution. I’ll add the infrastructure tests next: real Postgres and Azurite, with Testcontainers when Docker is available.

Azurite failed because `npx` was started inside an empty data folder. I’ll start it from a normal directory and rerun the suite.

The test host is idle with no database or blob connection, so I’m checking what it is waiting on before the suite can finish.

The integration run finished: 37 tests passed. Cleanup was stuck because Azurite’s node process kept the launcher’s output pipes open after `npx` exited. I’ll fix that shutdown path, then run the full suite.

The infrastructure suite is green: **113 tests passed, 0 warnings, 15.5 seconds**.

They live in `Shenok.Back/tests/Content/Shenok.Back.ContentService.Infrastructure.Tests`. This machine has no Docker, so the collection fixture used the local PostgreSQL server and Azurite started through `npx`. When Docker is available, the same fixture uses Testcontainers instead. The layer has no actors, so the tests follow the Akka.NET testing discipline that transfers here: a collection fixture, the real `AddContentInfrastructure` registration for the worker, and no shared test base class. Akka.TestKit is not involved.

One fixture bug showed up while the first integration run was shutting down. `npx` exits after it launches Azurite, and the node process keeps the redirected output pipes open, so `WaitForExitAsync` never returned. Shutdown now stops the node process listening on the blob port, cancels those reads, and stops waiting after five seconds.

## Storage

`BoundedReadStreamTests` checks the size cap. A read stops at the declared length and leaves the rest of the stream unread. A short stream reports the bytes it actually has. Disposal does not close the inner stream. A missing stream or a non-positive limit is rejected. The stream is readable only: seeking and writing throw. A cancelled read does not advance the count.

`StorageKeyRulesTests` checks object keys. Keys that can escape the container are rejected: no slash, a leading or trailing slash, `//`, `..`, a backslash, a colon, a URL, whitespace, or a non-ASCII character. Relative keys such as `sources/a.wav` and `packages/abc/seg_00000.ts` are accepted, including a key at the domain length limit. One byte past that limit is rejected.

`OptionsTests` checks configuration bounds. The blob container name must be a private Azure container name (`content` is valid; uppercase, a trailing hyphen, and 64 characters are not). Packaging paths reject shell metacharacters, `.`, `..`, control characters, and paths longer than 260 characters. A normal Windows path with a colon and spaces is accepted. The worker bounds are 30–3600 seconds, a poll of 1–60 seconds, and a batch of 1–8.

`AzureBlobStorageGuardTests` uses a client that is not connected, so a bad call must fail before any network attempt. Escaping keys, a declared size of 0, -1, or above 100 MB, a missing upload, and malformed content types (empty, no slash, a carriage return, markup) are rejected. `ReadText` rejects a character limit outside 1 through 1,048,576.

`AzureBlobStorageTests` runs against Azurite. `Put` stores only the declared bytes of a longer stream, records `audio/wav` from a mixed-case type with a parameter, and sets `Cache-Control: private, no-store`. A short upload throws and the blob is deleted. A second put of the same key throws `InvalidOperationException` with the message `Storage key is already in use.`; the exception text does not contain the account key, and the original bytes stay. The container access is private, and an anonymous download is rejected with HTTP 401 or 403. `ReadText` round-trips a small playlist, rejects a limit shorter than the payload, rejects a NUL byte, and rejects a missing key. Delete of a missing key is safe to call twice. A cancelled put throws `OperationCanceledException`.

## Schema and repositories

`SchemaConstraintTests` applies the migration twice and checks that it is idempotent. The content tables and the unique indexes are present, including the partial unpublished-outbox index. The waveform sequence stops at the 40-bit maximum and does not cycle. Check constraints reject a negative counter, a page status outside Draft/Published/Archived, a voice-id value that is not a JSON array, a voice size of 0 or above 100 MB, a Ready voice with no duration or keys, a Pending voice that already has a duration, a broken packaging status, a waveform code of 0, a target type other than Page or Voice, and an outbox type other than register or revoke. Counter rows start at 0, and neither counter type exposes an increment method.

`RepositoryPersistenceTests` checks argument guards against a server that is not listening, so a bad call fails before a connection. An empty page-id list and an empty target id return no rows. An ordered voice-id list survives a reload after a reorder. A list by owner returns only that owner, and when the timestamps differ the earlier page is first. Editing a no-tracking result does not persist. A tracked `GetById` change persists, and so does an explicit update of a detached page. A missing id returns null. Pending, Ready, and Failed voices reload with their packaging shape. Listing by page id ignores a duplicate id and does not return another page. Retrying a failed voice persists the Ready duration and keys. Two pending voices may both omit playlist and segment keys, because PostgreSQL unique indexes allow multiple nulls. A duplicate source, playlist, or segment key becomes `ConflictException` with a fixed message, no inner exception, and no SQL state or storage key in the text.

`WaveformPersistenceTests` is the registration path. A duplicate waveform code throws `WaveformCodeAlreadyUsedException`, the message does not contain the code, the failed insert is detached, and the same context can save the next code. The synchronous `DbContext.SaveChanges` path maps the same collision. A revoked code still counts as reserved. Listing by target returns both the active and the revoked mapping. Register writes one unpublished outbox row whose JSON carries the waveform id, code, layout version, target type, target id, and event id. The allocator’s next value is greater than the previous one, stays inside the legal range, and is not reused after a rollback. A cancelled allocation throws `OperationCanceledException`.

`OutboxAndConversionTests` checks the mapping without a database. Page created, published, and archived do not become outbox rows. Register and revoke map to the integration type constants, keep the event id, store UTC timestamps, leave `PublishedOn` null, and stay inside the 4096-character payload limit. Voice order round-trips, an empty list is `[]`, a reorder compares as different, and a duplicate or a 501st voice is rejected.

`DomainEventOutboxTests` checks the transaction boundary. Page events are dispatched after commit and do not write the outbox. A handler that opens a second connection can already see the committed mapping. If that handler throws, the mapping and its outbox row remain. A duplicate waveform save does not dispatch and leaves neither the duplicate mapping nor an outbox row.

## Host and packaging

`DependencyInjectionTests` checks composition. Missing `ConnectionStrings:content` or `ConnectionStrings:blobs` fails fast. The infrastructure assembly references Application and Domain, and it does not reference the API or Engagement projects. An invalid container name fails host startup. A worker with packaging disabled starts and stops without opening PostgreSQL or blob storage.

`FfmpegAudioPackagerTests` checks the packager. An escaping source key fails with `source-invalid` before a process or a network call. A duration limit of 0, negative, NaN, or infinity is rejected. A missing blob fails with `source-missing` and writes nothing. A source longer than the limit fails with `duration-exceeded` and uploads no package. A one-second silent file is packaged to a relative `packages/{id}/index.m3u8` playlist whose text starts with `#EXTM3U`, names its `.ts` segments, and contains no absolute URL. The temporary directory is removed.

`VoicePackagingWorkerTests` starts the real hosted registration against a fresh migrated database. A pending voice whose source is missing becomes Failed, with no playlist and no duration. A Ready voice and an already Failed voice are left unchanged.

## What is worth changing

The suite passed against the current behavior. These are the gaps the tests made visible.

**Reliability of save.** A handler that throws does so after the database commit. `SaveChangesAsync` still throws, and reflection wraps the handler exception in `TargetInvocationException`. A caller can treat a committed register as a failure and retry it. Dispatch the handler without reflection, and catch a handler failure inside the dispatcher so the committed save stays successful. The outbox row is already the durable record of that event.

**The synchronous save path.** `SavedChanges` blocks on the dispatcher with `GetResult`. A handler that waits on the same context can deadlock. `IUnitOfWork.SaveChanges(CancellationToken)` also hides `DbContext.SaveChanges()`, which is why the synchronous test has to cast. Keep the unit-of-work operation asynchronous only.

**Recovery after a unique violation.** A duplicate waveform code detaches the added mapping and its outbox row, so the same context can continue. A duplicate voice storage key does not. The conflict tests use a new context because the failed entity stays `Added`. Detach every added entry when any unique violation is translated to `ConflictException`.

**Which unique violation is a waveform code.** The check matches the code index or any unique violation whose table is `waveform_mappings`. A primary-key collision on that table would be reported as a used waveform code. Match the index name, including the name carried in the Postgres message when Npgsql redacts `ConstraintName`. Leave `Include Error Detail` off; that setting can put row values into logs.

**Content types.** Size, key, and malformed-type checks run before the network, and the container stays private. `text/html` is still a legal type. Accept only the audio types this service stores, plus the playlist and segment types the packager writes.

**Packager output cap.** `ReadLimitedAsync` stops at the character cap and then calls `Peek`, which can block while the process is blocked on a full pipe. The process timeout does not cover that peek. The packaging tests passed because ffprobe’s duration line is short. Drain the rest of the output under the same cancellation token.

**Voice ownership.** Voices can be stored with a page id that has no page row. The worker test does that on purpose, and the schema allows it. Add a foreign key if a voice must belong to a page, or document that orphans are allowed.

**Counters and the dispatcher.** Counters correctly have no increment method; that stays a later SQL change. The dispatcher looks up `HandleAsync` by reflection for every event. A closed set of handler calls would be cheaper and would stay valid if this service is trimmed or compiled ahead of time.

---

**User**

<timestamp>Saturday, Nov 7, 2026, 2:09 PM (UTC+3:30)</timestamp>
<system_notification>
The following task has finished. If you were already aware, ignore this notification and do not restate prior responses.

<task>
kind: shell
status: success
task_id: 613982
title: Check if Postgres or Azurite ports are open
tool_call_id: call-96f9447a-fb9c-4fc4-82ca-4ad6ccaba872-88
fc_39c990ef-1fa6-925a-b9a4-56855d2c8c84_1
output_path: C:\Users\Rivas\.cursor\projects\g-Shenok\terminals\613982.txt
</task>
</system_notification>

<timestamp>Saturday, Nov 7, 2026, 2:09 PM (UTC+3:30)</timestamp>
<system_notification>
The following task has finished. If you were already aware, ignore this notification and do not restate prior responses.

<task>
kind: shell
status: success
task_id: 613983
title: Add packages, reference, and solution entry
tool_call_id: call-62eca871-5728-418e-8d53-7bf2860e62a0-98
fc_bd1f55f1-5573-9b9a-be14-bfd245fa4e71_1
output_path: C:\Users\Rivas\.cursor\projects\g-Shenok\terminals\613983.txt
</task>
</system_notification>

<timestamp>Saturday, Nov 7, 2026, 2:09 PM (UTC+3:30)</timestamp>
<system_notification>
The following task has finished. If you were already aware, ignore this notification and do not restate prior responses.

<task>
kind: shell
status: error
task_id: 613984
title: Rerun integration tests after Azurite startup fix
tool_call_id: call-f05c4566-e36b-4495-86f5-874b8ae119d4-175
fc_ec3724bd-d4b8-98b9-a464-20fcb3e23668_0
detail: exit_code=4294967295
output_path: C:\Users\Rivas\.cursor\projects\g-Shenok\terminals\613984.txt
</task>
</system_notification>
<user_query>Briefly inform the user about the task result and perform any follow-up actions (if needed). If there's no follow-ups needed, don't explicitly say that.</user_query>

---

**Cursor**

The earlier integration rerun was stopped because Azurite’s shutdown never returned. That cleanup path is fixed, and the full infrastructure suite then completed successfully: 113 tests passed, with no warnings, in 15.5 seconds.

