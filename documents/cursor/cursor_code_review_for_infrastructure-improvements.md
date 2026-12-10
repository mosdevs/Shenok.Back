# Code review for infrastructure
_Exported on 11/10/2026 at 10:40:22 GMT+3:30 from Cursor (3.29.15)_

---

**User**

in the @RecognitionPlan.md I was completed infrastructure layer and wrote and passed tests. load last context from graphify to reduce token usage. Please review my code—selecting the most appropriate and relevant sub-skill from the dotnet-skill set—evaluating it for cleanliness, security, correctness, proper functionality, and reliability. Also, let me know if there are any improvements I could implement to enhance the code.

---

**Cursor**

I'll load the recognition plan and the last Graphify context first, then review the infrastructure work against the most relevant .NET skill.

Graphify memory only has an older ContentService note, so I’m pulling the Recognition persistence graph and the EF Core skill that matches this layer.

The graph has the Recognition persistence types. I’ll read those implementations and the infrastructure tests against the EF Core patterns skill.

The Recognition infrastructure is in good shape. Persistence matches the plan and the EF Core patterns that apply here: no-tracking by default, tracking only on the apply load, real PostgreSQL in the tests, and the three save failures mapped in the right order. I would not hold the next phase for a redesign. Two changes are worth making: reject an oversized image before it is decoded, and narrow the inbox unique-violation match to the primary key.

Graphify had no Recognition memory to reload (one unrelated ContentService note). The code graph was current at `afbd443`, and the findings below are from the source, not from that snapshot alone. I reviewed against the EF Core patterns skill. The tests are checked against the Testcontainers guidance: real PostgreSQL, a reused container, and cleanup. I did not rebuild or re-run the suite.

## What is already right

`RecognitionDbContext` turns tracking off in the constructor. `GetAsync` opts back in with `AsTracking()`. `FindAsync` and `GetActiveAsync` stay `AsNoTracking()`, so a decode cannot attach a row that a later save in the same scope would write. Inserts go through `Add`, which works with no-tracking. Synchronous `SaveChanges` throws. That is the pattern this service needs.

Save failures are classified in the order EF Core requires. `DbUpdateConcurrencyException` is a `DbUpdateException`, so it has to be caught first:

```40:58:Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Infrastructure/Persistence/RecognitionDbContext.cs
        try
        {
            return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
        }
        catch (DbUpdateConcurrencyException exception)
        {
            Detach(added: true, modified: true);
            throw new IndexConcurrencyException(exception);
        }
        catch (DbUpdateException exception) when (IsInboxPrimaryKey(exception))
        {
            Detach(added: true, modified: false);
            throw new InboxAlreadyProcessedException(exception);
        }
        catch (DbUpdateException exception) when (IsUniqueViolation(exception))
        {
            Detach(added: true, modified: false);
            throw new ConflictException(DuplicateSentence);
        }
```

`xmin` is configured the way Engagement configures it, and the migration lists the column because the model has the token. Npgsql does not create a user column named `xmin`. `SchemaTests` checks that: nothing in `information_schema.columns`, and the system attribute number is negative. Leave that migration as the CLI generated it.

The fixture uses PostgreSQL 16, either Testcontainers or a database named `rit` plus a GUID. It will not drop any other name. That is the right test. The EF in-memory provider would not enforce `pk_waveform_index`, the check constraints, or `xmin`.

The consumer opens one scope per delivery and resolves the use case from that scope. A duplicate inbox key is an ack. Cancellation and a database failure are a nack with requeue. Startup migration stays behind `Database:MigrateOnStartup`, and `/ready` only checks connectivity.

## Leave these alone

**No `EnableRetryOnFailure`.** The EF skill turns on an execution strategy for transient failures. This service should not. A lost `xmin` update has to surface as `IndexConcurrencyException` so the use case can reload the committed row. Replaying `SaveChanges` sends the same token again and fails the same way. The broker nack is the retry, which is the rule in `RecognitionPlan.md`.

**No separate migration host yet.** The skill’s dedicated migration worker belongs with the AppHost, and this phase does not add one. `ShouldMigrate` defaults to true. A second replica sets `Database:MigrateOnStartup` to false. `/ready` does not migrate.

**No global split queries.** Nothing here loads a collection navigation. Split queries would only add round trips.

## Improvements worth making

**1. Reject image dimensions before `Image.Load`.** This is the one security and reliability gap. The decoder detects the format, loads the full bitmap, and only then rejects a side outside 64..4096:

```31:46:Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Infrastructure/Imaging/ImageSharpWaveformDecoder.cs
            var format = Image.DetectFormat(bytes);
            if (format is not JpegFormat and not PngFormat)
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.ImageUnreadable);

            image = Image.Load<Rgba32>(bytes);
        }
        // ...
        using (image)
        {
            if (image.Width is < MinSide or > MaxSide || image.Height is < MinSide or > MaxSide)
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.Dimensions);
```

The HTTP ceiling is 8 MB compressed. A PNG or JPEG under that limit can name a pixel grid far past 4096, and `Load` allocates `width × height × 4` before the check. `OutOfMemoryException` is not in the catch list, so one request can take down the process. Call `Image.Identify` first. If the format is not JPEG or PNG, return `image_unreadable`. If either side is outside 64..4096, return `dimensions` and do not load. When you do load, pass `DecoderOptions` with `MaxFrames = 1`. A one-pixel PNG whose header claims a huge width is the test that locks this: the result is `dimensions`, and the test process stays up.

**2. Treat only `pk_inbox_messages` as “already processed”.** `IsInboxPrimaryKey` is true for unique violation `23505` when the constraint is `pk_inbox_messages` or the table is `inbox_messages`. Today the primary key is the only unique constraint on that table, so the tests and the plan still match. A later unique index on `inbox_messages` would take the same branch. The apply use case returns, and the consumer acks, which drops a message that was never stored. Match `ConstraintName` to `pk_inbox_messages`. Use the table name only when `ConstraintName` is empty. `Two_adds_of_the_same_event_id_keep_one_inbox_row` is the regression test.

**3. Prove the in-process `xmin` retry on one real context.** `A_lost_xmin_update_throws_and_keeps_the_first_write` uses two contexts and stops at the exception. The use case retries inside the context that lost. That works only because `Detach` removes the `Modified` row before `GetAsync`. An `AsTracking()` query returns the instance already in the identity map and does not replace it with the database row. If that entry were still tracked, all three attempts would write the stale token. The following delivery would still recover, because the consumer builds a new scope. One test through `ApplyWaveformRevokedUseCase` on the losing context would lock the detach contract.

On the inbox primary-key path, only `Added` entries are detached. The transaction has also rolled back any `Modified` index update. The consumer disposes the scope immediately, so those changes cannot be saved today. Detach `Modified` there as well. A later caller that catches `InboxAlreadyProcessedException` and calls `SaveChangesAsync` again on the same context would otherwise write the update Postgres already discarded.

`CountIndexAsync` loads every `waveform_code` and counts in memory. A `CountAsync` filtered by `WaveformCode.From(code)` stays in SQL and still proves a single row.

A concurrent first insert of the same code becomes `ConflictException`, and the consumer requeues it. The next delivery loads the winner and applies the domain rule. That converges. Mapping `pk_waveform_index` to `IndexConcurrencyException` would let the same scope reload immediately; the plan currently leaves that violation as `ConflictException`, and the queue already covers it.

---

**User**

apply this improvements and update @RecognitionPlan.md file. use dotnet-skill for better coding

---

**Cursor**

I’ll apply the three review fixes—image size before decode, inbox primary-key matching, and the same-context `xmin` retry—and update the plan to match. First I’m checking the coding skill and the current decoder, save path, and tests.

The EF and C# skills agree with the review: check the image header before allocating pixels, match only the inbox primary key, and drop every staged row after a rolled-back save. I’ll update those paths, the tests, and the plan.

The three review fixes are in the Recognition infrastructure, and `RecognitionPlan.md` now describes them.

The decoder reads the header with `Image.Identify` and `DecoderOptions.MaxFrames = 1` before it allocates pixels. A side outside 64..4096 returns `dimensions` and `Image.Load` is not called. A legal header is loaded with the same options, and the loaded frame is checked again.

A failed save detaches both `Added` and `Modified` entries. Postgres rolls the whole transaction back, so a later `SaveChangesAsync` on that context must not write the index update that was discarded. `InboxAlreadyProcessedException` is only the unique violation on `pk_inbox_messages`. If the driver omits the constraint name, the `inbox_messages` table name still counts. Any other unique index on that table stays a `ConflictException`.

The same-context `xmin` retry is covered by `A_lost_xmin_update_is_retried_by_the_revoke_use_case`. The losing context already tracks the stale row, so `GetAsync` would keep the old token. The use case reloads after the conflict and commits the later revoke. Index counts now stay in SQL with `CountAsync`.

`RecognitionPlan.md` sections 4.2, 5.12–5.14, 9.24, and 9.30 match this behavior.

**Tests**

- `LayoutV1DecodeTests`: 7 passed, including the PNG header whose width is 100000 and which has no pixel data.
- `IndexPersistenceTests`: 7 passed, including the new retry and the existing inbox primary-key case.

Docker is not on PATH, so the container path did not run. The persistence tests used a throwaway database on the local PostgreSQL server and dropped it. Nothing named `rit…` is left.

ImageSharp 3.1.12 still reports the existing NuGet advisories. The plan pins that version, so I left the package where it is. Slopwatch is not installed; the diff has no skipped tests, warning suppressions, or empty catches.

