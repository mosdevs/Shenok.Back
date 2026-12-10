# Code review for application layer
_Exported on 11/10/2026 at 09:40:22 GMT+3:30 from Cursor (3.29.15)_

---

**User**

in the @RecognitionPlan.md I was completed application layer and wrote and passed tests. load last context from graphify to reduce token usage. Please review my code—selecting the most appropriate and relevant sub-skill from the dotnet-skill set—evaluating it for cleanliness, security, correctness, proper functionality, and reliability. Also, let me know if there are any improvements I could implement to enhance the code.

---

**Cursor**

I'll load the recognition plan and the last Graphify context first, then review the application layer against the most relevant .NET skill.

Graphify’s saved memory is an older Content scaffold note, so I’m pulling the Recognition application graph and the coding-standards skill next.

The graph has the use cases at commit `fd213ba`. I’m reading the apply helper, ports, and tests against the current files, because that snapshot may already be behind the working tree.

The application layer matches the Recognition plan, and I re-ran the suite: **19 tests passed, 0 warnings**.

I reviewed it against the modern C# coding standards skill (immutability, closed results, cancellation, composition). Two skill defaults stay out of this layer on purpose. `NotFoundException` stays, because the shared middleware copies that message into the 404 detail the Gateway already maps. Identifiers stay class records, because that is the shape Entity Framework already uses for `PageId`.

Saved Graphify memory has no notes for this phase. The code graph at `fd213ba` already contained these use cases; the findings below are from the current files.

## What holds up

Decode is a read. Every miss throws `NotFoundException` with `No waveform matched.` An out-of-range code returns before either repository call. Image bytes and the numeric code never reach the log. On an HTTP request, `CorrelationIdMiddleware` already pushes `CorrelationId` onto the logging scope, so the use case does not need its own correlation parameter.

Apply is one sequence in `WaveformIndexApply`, and the two use cases only supply the factory and the domain method. A known event id returns before any index read. `IgnoredStale`, `IgnoredConflict`, and `Unchanged` still write the inbox row and save once, so the queue will not retry them. `Unspecified` timestamps are stamped UTC without shifting the ticks, and `Local` is converted. That matches the outbox. The third `IndexConcurrencyException` propagates; `InboxAlreadyProcessedException` completes the call. `AddRecognitionApplication` registers each use case once and leaves validators to the host.

Conflict logging reads the row after `ApplyRegistered`. The domain method returns `IgnoredConflict` before it changes fields, so the stored waveform id in that log is the one already on the row.

## Worth changing before the repository exists

**1. A revoked scan uses the for-update query.** `GetAsync` is documented as the apply load. Decode calls it only to choose the log word `revoked` or `unknown_code`:

```93:99:Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Application/Recognition/UseCases/DecodeWaveform/DecodeWaveform.cs
        var active = await index.GetActiveAsync(code, cancellationToken);
        if (active is null)
        {
            var stored = await index.GetAsync(code, cancellationToken);
            var reason = stored is { Status: WaveformIndexStatus.Revoked } ? Revoked : UnknownCode;
            LogMiss(reason, detail: null);
            throw new NotFoundException(MissDetail);
        }
```

Once `GetAsync` is `AsTracking()`, a miss on a tombstone attaches that row for the rest of the request. Decode never calls `SaveChangesAsync`, so today’s fakes stay correct. The two reads can also disagree: a register that commits after `GetActiveAsync` returns null and before `GetAsync` is logged as `unknown_code` and still answered 404.

Use one no-tracking read that returns the row in either status. An active row is the hit. A revoked row logs `revoked`. Null logs `unknown_code`. Leave `GetAsync` for apply only.

**2. The decode log should only emit the fixed reason words.** `Failure.Reason` is written straight into the Information log. Structured logging keeps it from rewriting the template, and a newline in that string still breaks the line. `WaveformDecodeResult` already has `anchor_not_found`, `codec_failed`, `image_unreadable`, and `dimensions`. Log one of those, and log `decode_failed` for anything else, including an out-of-range code.

**3. `ParseTarget` is looser than the validator.** The validator allows only `Page` and `Voice`. `Enum.TryParse` also accepts `"0"` and `"1"`, and `Page = 0`, so `"0"` becomes a page. The consumer is supposed to validate first; a message that skips the validator would be stored. Parse the same two names in the use case. An invalid target then fails the same way with or without the validator. That also keeps a poison payload on the dead-letter path in §7, because an `ArgumentException` from the use case would be requeued.

**4. The throw after the retry loop never runs.** Attempts 1 and 2 swallow `IndexConcurrencyException`. Attempt 3 does not match `when (attempt < MaxAttempts)`, so that exception leaves `ExecuteAsync`. The test covers this. The `InvalidOperationException` under the loop is unreachable, and a later edit that catches every attempt would turn the third failure into that other exception. Delete the throw.

The two apply validators repeat the same rules. The tests currently feed both the same cases, so a rule added to only one constructor would still pass. One shared rule method keeps register and revoke identical.

## Leave these

The closed `WaveformDecodeResult` hierarchy is the right sum type. The static apply helper is the right way to share the sequence. `byte[]` on `DecodeWaveformRequest` is the buffered body the plan specifies; `IWaveformDecoder` already takes `ReadOnlyMemory<byte>`. There is no execution-strategy retry around `SaveChangesAsync`. The concurrency test proves a rolled-back insert is attempted three times. It does not prove that a failed update reloads the other writer’s row, because the fake mutates the committed instance in place. That case belongs on the `xmin` test in §9.24, with `GetAsync` returning the database row after detach.

---

**User**

<timestamp>Tuesday, Nov 10, 2026, 9:15 AM (UTC+3:30)</timestamp>
<system_notification>
The following task has finished. If you were already aware, ignore this notification and do not restate prior responses.

<task>
kind: shell
status: success
task_id: 731919
title: Run Recognition application unit tests
tool_call_id: call-13d34deb-ec99-42b7-bb8a-d840f15c06c9-42
fc_78cd8584-c810-9fdc-9110-674b48a26d49_0
output_path: C:\Users\Rivas\.cursor\projects\g-Shenok\terminals\731919.txt
</task>
</system_notification>
<user_query>Briefly inform the user about the task result and perform any follow-up actions (if needed). If there's no follow-ups needed, don't explicitly say that.</user_query>

---

**Cursor**

The Recognition application tests finished successfully: **19 passed, 0 warnings**. That result is already included in the review above.

---

**User**

apply the improvements using dotnet-skills and update the @RecognitionPlan.md file. after finished, tell me about what changed

---

**Cursor**

I’ll apply the four review fixes with the API and C# skills, then update the recognition plan so the spec matches the code.

The repository port is in this solution, so I’ll add a no-tracking read and update every implementer. The two apply validators will share one rule set, and the decode log will only keep the fixed reason words.

Application tests passed. The API test dropped the connection, so I’m checking whether the decode request is crashing the host.

The four review fixes are in the application layer, and `RecognitionPlan.md` now describes the same behavior.

## What changed

**Decode uses one no-tracking read.** `IWaveformIndexRepository` gained `FindAsync`. It returns the row in either status and does not attach it. An active row is the hit. A revoked row logs `revoked`. A missing row logs `unknown_code`. `GetAsync` stays the tracking load for apply, and `GetActiveAsync` stays the active-only read. Their signatures are unchanged.

**The decode log only keeps fixed words.** `anchor_not_found`, `codec_failed`, `image_unreadable`, and `dimensions` are logged as the detail under `decode_failed`. Any other decoder string is dropped, so an exception message cannot land in the log. An out-of-range code logs `decode_failed` and the number stays out of the message.

**Register and revoke share one rule set.** `WaveformApplyRules` owns the validator rules, and the apply path parses `TargetType` with that same check. Only the exact names `Page` and `Voice` are accepted. `0` and `1` are rejected before any write, which `Enum.TryParse` would otherwise turn into `Page` and `Voice`.

**The third index conflict stays `IndexConcurrencyException`.** The unreachable `InvalidOperationException` after the retry loop is gone. Attempts 1 and 2 reload. Attempt 3 propagates the concurrency exception.

## Plan

`RecognitionPlan.md` now names `FindAsync` as the decode read in §2.14, §3.7, and §5.8, describes the log allow-list, the shared validator, the strict target names, and the unchanged concurrency exception.

## Verification

- Application tests: **24 passed**, 0 warnings.
- Decode API tests: **6 passed** on the rerun. The first run dropped one connection with a socket reset; the same test passed immediately afterward.
- The new Postgres test `FindAsync_reads_a_revoked_row_and_does_not_track_it` is in the infrastructure suite. It skipped because Docker is not running and `RECOGNITION_TEST_POSTGRES` is not set. The repository method is `AsNoTracking()`.

Slopwatch is not installed in this environment. The diff has no disabled tests, empty catches, warning suppressions, or delays.

