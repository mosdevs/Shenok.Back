# Phase 4 implementation details
_Exported on 11/10/2026 at 12:36:09 GMT+3:30 from Cursor (3.29.15)_

---

**User**

look at the @Remainings.md file and do phase 4 with following this rules : @.cursor/rules/corerules.mdc  and @.cursor/rules/doingphases.mdc . use installed dotnet-skills for better, cleaner, safer code. you can use graphify to reduce token ussage. finally give ne detailed info about changes and update @Remainings.md  file with marking done jobs.

---

**Cursor**

I'll start by reading `Remainings.md` and the phase rules so I can see exactly what phase 4 covers before touching any code.

Phase 4 in the remaining-work list is the Gateway identity proxy. I’ll check what is already in the tree and in recent work so I don’t redo finished pieces.

Section 4 is Recognition: the feature work is described as already written, and what remains is the hosting contract. I’ll verify that against the code before changing anything.

Recognition already binds the hosting keys, and the AppHost is still a later job. What’s missing is the same startup contract Content and Engagement already lock with tests: messaging stays off unless enabled, a down broker does not block decode, and `/ready` includes the broker only then. I’ll add those checks and keep `ScanWaveformUseCase` unchanged.

The hosting contract is locked in tests, and the AppHost is still later work. I’ll mark that in `Remainings.md` without treating the AppHost as done.

Section 4 of `Remainings.md` is the Recognition hosting contract. The service already bound those keys. What was missing was the same startup proof Content and Engagement already have. That contract is now locked by tests. The AppHost that injects the values is still section 6.

`ScanWaveformUseCase` is unchanged. A Recognition miss is still HTTP 404 with detail `No waveform matched.` The ordered-list item 4, the Gateway identity proxy, is still open in section 5.2.

## Why this shape

Recognition already fails startup when `ConnectionStrings:recognition` or `InternalAuth:ApiKey` is missing, and it registers `WaveformInboxConsumer` only when `Messaging:Enabled` is true. The consumer retries on its own thread, so a down broker does not take the process with it. Decode reads the index through `FindAsync` and never touches the inbox.

The hole was that none of that was pinned. A later edit could register the consumer whenever the host starts, and the test suite would still pass because `appsettings.json` leaves messaging off. The new tests fail that edit at registration time, before a socket opens.

The `/ready` tag lived as the literal `"ready"` in two projects. `RecognitionHost.ReadyTag` now uses `DependencyInjection.ReadyTag`, and the broker check is registered as `waveform-broker`. The filter and the check stay the same string.

## What changed

`AddRecognitionInfrastructure` still throws `ConnectionStrings:recognition is required.` before it registers anything when the connection string is missing or blank. With messaging on, a missing rabbit connection string throws `ConnectionStrings:rabbitmq is required.` before the consumer is registered. With messaging off, the consumer and the broker health check are absent, and the host starts without a broker.

`/ready` is the database check. `waveform-broker` is added to that same tag only when messaging is enabled. `/health` stays the process check. A blank `InternalAuth:ApiKey` still stops startup before any service is registered. `Database:MigrateOnStartup` still defaults to true.

With messaging on and the broker aimed at a closed port, the host stays up, the broker check is `Unhealthy` with detail `The waveform broker is not connected.`, and `POST /internal/decode` still returns the hit from the index port.

## Files

Created:

- `Shenok.Back/tests/Recognition/Shenok.Back.RecognitionService.Infrastructure.Tests/Hosting/RecognitionHostingTests.cs`
- `Shenok.Back/tests/Recognition/Shenok.Back.RecognitionService.Api.Tests/RecognitionHostTests.cs`

Modified:

- `Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Infrastructure/DependencyInjection.cs`
- `Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Api/RecognitionHost.cs`
- `Remainings.md`

## Decisions

The AppHost stays in section 6. Wiring Postgres, Azurite, and RabbitMQ for one service now would get ahead of the Gateway proxies. Service projects still do not reference Aspire. Development `appsettings.json` still has empty connection strings and `Messaging:Enabled` false, so the existing test hosts keep booting without a broker.

The decode test uses the production consumer and an index double. Opening Postgres on that path would turn a hosting test into a Docker test, and a refused connection on port 1 would sit on the database health check. `IndexPersistenceTests` still covers a stored row when Docker is available.

`Gateway:RecognitionBaseUrl` already selects `HttpScanDecoder` in `DownstreamClients`. Setting that URL is AppHost work. `Gateway:AllowFixtureDecoder` stays false outside Development.

## Build and tests

`Shenok.Back.RecognitionService.Api` builds with 0 C# warnings and 0 errors. The only build warning is the existing SixLabors license notice from the ImageSharp package targets. No linter issues on the edited files.

| Project | Result |
| :--- | :--- |
| Domain tests | 21 passed, 0 warnings |
| Application tests | 24 passed, 0 warnings |
| Infrastructure tests | 14 passed, 9 skipped |
| API tests | 13 passed |

The 9 skipped infrastructure tests are the existing Postgres and RabbitMQ facts. Docker was not available, so those facts skipped themselves. They were not run, and they were not changed.

## Still open

The AppHost is not created, so nothing emits `ConnectionStrings__recognition`, `ConnectionStrings__rabbitmq`, or `Messaging__Enabled=true` yet. `RecognitionPlan.md` §1.4 and §1.4c are still unchecked even though the tree matches them, and §10 is still the AppHost slice. Section 6.3 is the pass that updates the plan documents. The next Gateway job in the ordered list is the scan saga, then page-list playback, then the identity proxy.

