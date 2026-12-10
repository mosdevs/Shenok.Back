# Application layer implementation
_Exported on 11/9/2026 at 15:30:00 GMT+3:30 from Cursor (3.29.9)_

---

**User**

read @RecognitionPlan.md start implementing application layer with following rules written @.cursor/rules/corerules.mdc and @.cursor/rules/doingphases.mdc . you can choose and use compitable sub-skills of .net installed skill to doing better. after all, give me detailed info about done jobs and results.

---

**Cursor**

I'll start by reading the recognition plan and the project rules, then map the application layer before writing any code.

Domain is already in place. Next I’ll match the existing application pattern and implement Recognition’s use cases, ports, and tests.

The Content and Engagement use-case shape is clear. I’ll read the Recognition domain types and a matching validator so the application layer follows the same conventions.

The application layer is still the template. I’ll add the Recognition ports and use cases in the same shape as Content and Engagement, with in-memory tests for decode and index apply.

The Recognition application layer is in place. Decode and the two index-apply use cases follow the same use-case shape as Content and Engagement, and the new test project passes.

## What this layer does

A scan reads. `DecodeWaveformUseCase` asks `IWaveformDecoder` for a code, checks that code with `WaveformCode.From`, then loads the active index row. A decoder failure, a code outside the 40-bit window, a missing row, and a revoked row all throw `NotFoundException` with the detail `No waveform matched.` The log reason is `decode_failed`, `unknown_code`, or `revoked`. The response carries `waveformId`, `targetType`, and `targetId` only. A scan does not write the inbox or the index.

A bus fact writes. `ApplyWaveformRegisteredUseCase` and `ApplyWaveformRevokedUseCase` share one sequence:

1. If the inbox already has the event id, return.
2. Normalize `OccurredOn` to UTC and build one `WaveformFact`.
3. Load the row. A missing row is inserted with `Register` or `RevokeFirst`. An existing row goes through `ApplyRegistered` or `ApplyRevoked`.
4. Record the inbox row even when the index result is stale, a conflict, or unchanged, then call `SaveChangesAsync` once.
5. `InboxAlreadyProcessedException` completes the call. `IndexConcurrencyException` reloads and tries again, up to three times. The third failure propagates so the future consumer can nack and requeue.

`OccurredOn` is normalized the same way Content's outbox already does. UTC stays as it is. Local is converted with `ToUniversalTime`. Unspecified is stamped UTC without moving the ticks. On this machine a local 13:45 is 10:15 UTC, but an unspecified 10:15 must stay 10:15. Treating unspecified as local would shift the instant Content stored.

## Architectural decisions

`AddRecognitionApplication` only calls `AddUseCasesFrom`. A second call does not register the same use case again. Validators stay out of this method. `AddShenokApi` registers them when the host exists, which is the Content split. The bus consumer will run the apply validators itself, because the MVC validation filter never sees a queue message.

`IUnitOfWork` is `SaveChangesAsync` only. The database context will implement it in the persistence step, and its synchronous `SaveChanges` will throw there.

`InboxAlreadyProcessedException` and `IndexConcurrencyException` live in the application project and derive from `Exception`. The remarks on those types are the infrastructure contract: detach the failed `Added` and `Modified` entries before throwing, so the next `GetAsync` returns the committed row. The use case has no `DbContext`, so it cannot detach. It reloads.

The two apply use cases each call that shared sequence. The retry count, the inbox write, and the UTC normalization sit in one place.

Akka stays out of this service. A waveform fact is one outbox row, and the plan uses the database plus RabbitMQ for that. No actor package was added.

The coding-standards skill prefers `readonly record struct` for value objects. Recognition keeps class records with a private parameterless constructor, matching `PageId` and the domain types already written, so EF can materialize them later.

Logging uses `Microsoft.Extensions.Logging.Abstractions` 10.0.11, the same generation as the other `Microsoft.Extensions` packages. `ILogger<T>` is not in the dependency-injection abstractions package. Tests pass `NullLogger` and do not assert log text. Image bytes are not logged. The correlation id will arrive later from the API logging scope.

## Files

Created:

- `Shenok.Back.RecognitionService.Application/Common/Interfaces/IUnitOfWork.cs`
- `Shenok.Back.RecognitionService.Application/Common/Interfaces/IWaveformDecoder.cs`
- `Shenok.Back.RecognitionService.Application/Common/RecognitionApplyExceptions.cs`
- `Shenok.Back.RecognitionService.Application/DependencyInjection.cs`
- `Shenok.Back.RecognitionService.Application/Index/WaveformIndexApply.cs`
- `Shenok.Back.RecognitionService.Application/Index/UseCases/ApplyWaveformRegistered/ApplyWaveformRegistered.cs`
- `Shenok.Back.RecognitionService.Application/Index/UseCases/ApplyWaveformRevoked/ApplyWaveformRevoked.cs`
- `Shenok.Back.RecognitionService.Application/Recognition/UseCases/DecodeWaveform/DecodeWaveform.cs`
- `tests/Recognition/Shenok.Back.RecognitionService.Application.Tests/` (project, fakes, and five test classes)

Modified:

- `Shenok.Back.RecognitionService.Application.csproj` — references Domain, `Shenok.Back.Application.Abstractions`, and `Shenok.Back.WaveformCodec`. Packages are FluentValidation 12.1.1, `Microsoft.Extensions.DependencyInjection.Abstractions` 10.0.11, and `Microsoft.Extensions.Logging.Abstractions` 10.0.11.
- `Shenok.Back.slnx` — the test project is under `/tests/Recognition/`.

Deleted:

- Application `Class1.cs`
- The scaffold folders `IndexMaintenance` (`AddIndexEntry`, `RemoveIndesEntry`) and `RecognizeWaveform`

## Build and tests

`dotnet test` on `Shenok.Back.RecognitionService.Application.Tests` passed: **19 tests, 0 warnings**.

| Area | What the tests lock |
| :--- | :--- |
| Decode miss | Decoder failure, code `0`, `-1`, and `1 << 40` throw `No waveform matched.` and never add a row. |
| Decode hit | An active row returns that waveform id, `Page` or `Voice`, and the target id. The response type has those three properties. |
| Revoked and unknown | Both throw the same exception. Revoked consults the full row after the active lookup misses. |
| Decode validator | Null, empty, 8 MB + 1, `image/gif`, `image/jpg`, and `image/jpeg; charset=binary` are invalid. One byte and exactly 8 MB of `image/jpeg` or `IMAGE/PNG` are valid. |
| Register | One active row, one `WaveformRegistered` inbox message, one save. |
| Replay | The same event id does not add or save again. |
| Revoke | After register, the active lookup is null, the physical row remains one, and a second revoke adds nothing. |
| Revoke first | An older register leaves `Revoked`, keeps the original waveform, target, and layout, and still stores the event id. |
| Clock | Unspecified keeps its ticks and becomes UTC. Local is converted. |
| Save races | `InboxAlreadyProcessedException` finishes the call with nothing committed. Two concurrency failures then succeed on the third attempt. Three concurrency failures propagate, with three loads and no committed row. |
| Apply validators | Both validators accept a legal Page or Voice fact, including the maximum 40-bit code, and reject empty ids, a bad code, layout `0`, a bad target, and `default` `OccurredOn`. |
| DI | Calling `AddRecognitionApplication` twice registers each use case once and registers no validators. |

## Limits

The decoder, database, inbox table, RabbitMQ consumer, and HTTP host are still ahead in the plan. `IWaveformDecoder` and `IUnitOfWork` have no production implementations yet. The application tests use in-memory fakes, so there is no Postgres and no ImageSharp here.

The fake can drop an uncommitted insert. It cannot undo a change already made on a committed object, because the domain setters are private. The concurrency tests therefore use a new insert. When the repository is written, `IndexConcurrencyException` has to be thrown only after the conflicted instance is detached. The next `GetAsync` has to return the committed row.

Slopwatch is not installed in this environment. I reviewed the change for skipped tests, warning suppressions, and empty catches. None of those are in this diff.

The next plan step is the Recognition schema and repositories: `waveform_index`, `inbox_messages`, and the real `IUnitOfWork`, with the infrastructure tests that need Postgres.

