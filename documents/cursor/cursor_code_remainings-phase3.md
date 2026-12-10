# Code update and documentation
_Exported on 11/10/2026 at 12:20:29 GMT+3:30 from Cursor (3.29.15)_

---

**User**

look at the @Remainings.md file and do 3 phase with following this rules : @corerules.mdc  and @doingphases.mdc . use installed dotnet-skills for better, cleaner, safer code. you can use graphify to reduce token ussage. finally give ne detailed info about changes and update @Remainings.md  file with marking done jobs.

---

**Cursor**

I'll start by reading `Remainings.md` and the phase workflow so I can see what phase 3 covers before touching any code.

Phase 3 in `Remainings.md` is Engagement: the leftover `Class1` types are still in the tree, and hosting stays with the AppHost. I’ll confirm those files are unused before deleting them.

The three `Class1` files are empty templates and nothing else references them. I’ll check the Engagement tests so the deletion doesn’t break a reflection check, then remove them.

The three template files are gone. I’ll lock that with the same assembly check Content uses, then build Engagement and run its tests.

Engagement builds clean and the tests passed. I’ll mark section 3.1 done in `Remainings.md` and leave the AppHost wiring in 3.2 open.

Phase 3 of `Remainings.md` is done for the code that can land without the AppHost. The three unused Engagement `Class1` scaffolds are gone, and §3.2 (hosting inputs) stays open until the AppHost in §6 is wired.

## What changed

`Class1` was the empty project template in Domain, Application, and Infrastructure. Nothing referenced those types. Follow, play, and the counter path were left as they are: follow and play still write `counter_commands`, `CounterCommandDispatchService` still retries them, and production still registers `HttpContentCounters`. `NoOpContentCounters` stays the test double.

A regression check now matches the one Content already has. `EngagementHostTests.Template_types_are_not_compiled_into_engagement` loads the Domain, Application, and Infrastructure assemblies and fails if a type named `Class1` is compiled back in.

## Files

**Deleted**

- `Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Domain/Class1.cs`
- `Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Application/Class1.cs`
- `Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Infrastructure/Class1.cs`

**Modified**

- `Shenok.Back/tests/Engagement/Shenok.Back.EngagementService.Api.Tests/EngagementHostTests.cs`
- `Remainings.md` — §3.1 and ordered item 6 are marked done. The Engagement row in “Already in the tree” notes the removal. §3.2 records that this pass did not add an AppHost, a Dockerfile, or new Engagement settings.

## Why this shape

Those files were public types with no members, so they compiled into the service assemblies and showed up as real types even though no use case, repository, or DI registration used them. Deleting them is the whole behavior change. The assembly assertion is the lock: a future `dotnet new` scaffold dropped back into one of those projects fails the API tests instead of sitting unnoticed.

§3.2 is configuration the AppHost must emit (`ConnectionStrings:engagement`, `ContentCounters:BaseUrl`, the shared internal API key, `Database:MigrateOnStartup`). Engagement already refuses to boot when that counter URL is missing or relative. Adding those values now would mean creating the AppHost, which §6 owns.

## Verification

| Check | Result |
| :--- | :--- |
| `Shenok.Back.EngagementService.Api` build | 0 warnings, 0 errors |
| Engagement API test project build (`-warnaserror`) | 0 warnings, 0 errors |
| Domain tests | 30 passed |
| Application tests | 33 passed |
| Infrastructure tests | 24 passed |
| API tests | 43 passed, including the new template check |

The first API test run failed because the infrastructure test build had the Infrastructure DLL open. The rerun passed. No source change was required for that.

## Still open

§3.2 waits on the Aspire AppHost: Postgres database `engagement`, the Content counter base URL, the shared internal API key, and startup migration. The next ordered feature job is the scan saga correction (§5.1): a failed or archived playback must not unlock.

