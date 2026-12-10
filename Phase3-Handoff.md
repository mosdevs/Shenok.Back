# Phase 3 handoff — 2026-11-10

This file is the pause point for [HostPlan.md](HostPlan.md) Phase 3. The computer was shut down before the AppHost boot checks finished. [HostPlan.md](HostPlan.md) is not updated yet. Do not mark §7 done until the checks below pass.

No signing keys are in this file. They live only in the AppHost user-secrets store on the machine that generated them.

## Where the work stopped

Sections 2 through 6 of HostPlan are implemented in the tree. Section 7 is partly checked.

The AppHost is not running. It was stopped on purpose before shutdown. Postgres, Azurite, and RabbitMQ had already started once, then were stopped with the host.

The Content image exists on this machine's Docker Desktop as `shenok-content:local`. That image does not travel with the git tree. Another laptop has to build it again.

## What is already in the tree

Created:

- `Shenok.Back/src/AppHost/Shenok.Back.AppHost/` from `dotnet new aspire-apphost -n Shenok.Back.AppHost -o src\AppHost\Shenok.Back.AppHost -f net10.0`
- The template entry point is `AppHost.cs`, not `Program.cs`. The wiring is in that file.
- `Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile` (the Dockerfile from HostPlan §4, backslash continuations)
- `Shenok.Back/.dockerignore` (bin, obj, .vs, .git, TestResults)

Modified:

- `Shenok.Back/Shenok.Back.slnx` — project is under folder `/src/AppHost/`
- `Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Api/Program.cs` — `/health` excludes tag `ready`, `/ready` includes it, `AddDbContextCheck<IdentityDbContext>` carries the tag
- `Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Program.cs` — the same split for `ContentDbContext`
- AppHost csproj references the five API projects and these packages, all `13.6.0`, matching `Aspire.AppHost.Sdk/13.6.0`:
  - `Aspire.Hosting.PostgreSQL`
  - `Aspire.Hosting.RabbitMQ`
  - `Aspire.Hosting.Azure.Storage`

`UserSecretsId` on the AppHost is `6a5fdd2a-7c29-4198-a3b3-4521cc2090a6`.

The five API projects do not reference Aspire. There is still no `Directory.Packages.props` and no `global.json`. ServiceDefaults was not added.

Nothing was committed.

## Wiring choices

`AppHost.cs` follows HostPlan §5, with these facts from the Aspire 13.6.0 packages:

- Database resource names are `identity`, `content`, `engagement`, and `recognition`, so `WithReference` emits `ConnectionStrings__identity` and the matching keys.
- Project resource names are `identity-api`, `content-api`, `engagement-api`, `recognition-api`, and `gateway`. Those names stay off the database names. A second resource named `identity` or `content` would collide.
- Each API uses `ExcludeLaunchProfile = true`, then `WithHttpEndpoint(name: "http")`. That leaves launchSettings ports 5203, 5117, 5217, and 5000 unbound. `ASPNETCORE_ENVIRONMENT=Development` is set on each process because the launch profile is excluded.
- Gateway uses `WithHttpEndpoint(port: 5080, name: "http")`.
- Content is `AddDockerfile("content-api", "../../..", "src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile")` with `WithHttpEndpoint(targetPort: 8080, name: "http", isProxied: true)`.
- In Aspire 13.6, `WithHttpEndpoint` argument order is `targetPort`, then `port`. The calls use named arguments.
- RabbitMQ `ConnectionStringExpression` is the `amqp://` URI. Postgres `ConnectionStringExpression` is a `Host=;Port=;Username=;Password=;Database=` string. Azurite `ConnectionStringExpression` is the `DefaultEndpointsProtocol=http;...;BlobEndpoint=` string. `WithReference` is the right call for all three.
- `AddDatabase` creates the database when Postgres is ready.
- Secrets are `AddParameter(..., secret: true)` for `internal-api-key`, `jwt-signing-key`, and `playback-signing-key`. On this machine they are set and each value is 44 characters. Another laptop must run `dotnet user-secrets set` again. Do not copy the values into the repo.

## Commands that already ran

From `Shenok.Back`:

```powershell
dotnet new aspire-apphost -n Shenok.Back.AppHost -o src\AppHost\Shenok.Back.AppHost -f net10.0
dotnet sln Shenok.Back.slnx add src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj --solution-folder src/AppHost
dotnet add src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj reference <the five API projects>
aspire add Aspire.Hosting.PostgreSQL --version 13.6.0 --apphost src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj --non-interactive
aspire add Aspire.Hosting.RabbitMQ --version 13.6.0 --apphost <same> --non-interactive
aspire add Aspire.Hosting.Azure.Storage --version 13.6.0 --apphost <same> --non-interactive
dotnet build src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj
dotnet test Shenok.Back.slnx
```

`aspire add postgres` fails in non-interactive mode. CLI 13.6.4 requires the package id. The friendly names in HostPlan §2 are not exact matches.

Template package on this machine was `Aspire.ProjectTemplates` 13.6.0. The CLI is 13.6.4. Hosting packages were pinned to 13.6.0 so they match the generated AppHost SDK. An update notice said template 13.6.4 is available. It was not installed.

## Verification already done

- `dotnet build` of the AppHost: 0 errors. Warnings: `NU1902` on transitive `MessagePack` 2.5.302 from the Aspire host, and the existing Six Labors license warning on Recognition. Neither was suppressed.
- `dotnet test Shenok.Back.slnx`: 678 tests passed.
- One live boot, HTTPS launch profile, Docker on `PATH`:
  - Parameters, Postgres, the four databases, RabbitMQ, Azurite, and the `blobs` resource reached Running.
  - Identity listened on `127.0.0.1:10094`. `GET /health` and `GET /ready` returned `200` and body `Healthy`.
  - Recognition listened on `127.0.0.1:10092`. `GET /health` and `GET /ready` returned `200` and body `Healthy`. Messaging was enabled, so a healthy `/ready` means the database check and `waveform-broker` both passed. The default health writer does not print check names.
  - Gateway's proxy held port 5080, owned by `dcp`. `GET http://127.0.0.1:5080/health` timed out because the Gateway project had not started. It waits for Content, and Content had not started.
  - Content's orchestrated image build was canceled. State went from `Building` to `FailedToStart` at about 10 minutes, with `ERROR: failed to build: failed to solve: Canceled: context canceled`, immediately after the SDK base layer finished. The runtime stage had already installed `ffmpeg`.
- After that host was stopped, this command succeeded from `Shenok.Back` in about 6 minutes:

```powershell
docker build -f src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile -t shenok-content:local .
```

`ffmpeg` in that image is the Ubuntu package `7:6.1.1-3ubuntu5`. The image id at export was `sha256:fab177e07529fdc6fcb343711351358bc2845b8849f32c628e124161901ae98e`.

## What the next session must do

1. Start Docker Desktop and confirm `docker version` works in the same terminal that will start the host. Docker Desktop's CLI is `C:\Users\Rivas\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe`. A terminal opened before the install does not see it. The first AppHost attempt failed with `Container runtime 'docker' could not be found` for that reason. Refresh `PATH` from Machine + User before `aspire run`.
2. On this same machine, `shenok-content:local` and the SDK/aspnet/ffmpeg build cache are present, so the next `AddDockerfile` build should be a cache hit and should finish inside the window that canceled the first build. On another laptop, run the `docker build` command above before `aspire run`. Do not rely on the tag. Aspire builds its own tag. The cache is what matters.
3. From `Shenok.Back`, start:

```powershell
aspire run --apphost src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj --launch-profile https --non-interactive --nologo
```

The `http` launch profile crashes: `applicationUrl` must be https unless `ASPIRE_ALLOW_UNSECURED_TRANSPORT=true`. That variable was not added. The https profile is the one that booted. Dashboard was `https://localhost:17250`.

4. Read Content's environment, not the dashboard login URL. `ConnectionStrings__blobs` must not contain `127.0.0.1`, `localhost`, or `UseDevelopmentStorage`. `ConnectionStrings__rabbitmq` must be an absolute `amqp://` URI whose host is not loopback. Do not print the password or the API keys. If either value is loopback, keep the Dockerfile and switch Content to `AddProject`, as HostPlan correction 6 says. This machine has FFmpeg on `PATH`, so that fallback can package audio.
5. Then call:
   - `GET http://localhost:5080/health` and expect 200
   - `/health` and `/ready` on Identity, Content, Engagement, and Recognition, using the localhost URLs from the dashboard
   - Recognition `/ready` healthy, which covers `waveform-broker`
   - Confirm Gateway is the only fixed public port (5080)
   - Confirm Gateway's base URLs are not `5203`, `5117`, or `5217`, `Gateway__AllowFixtureDecoder` is false, and Engagement's `ContentCounters__BaseUrl` is not `http://localhost:5117`
6. Update the status table in [HostPlan.md](HostPlan.md). Record the `AppHost.cs` filename, the package ids required by `aspire add --non-interactive`, the https launch profile, and the container-boot result. Do not mark a check done unless it was actually run.
7. Stop the AppHost when finished (`dcp`, `Aspire.Dashboard`, and `Shenok.Back.AppHost`) so ports 5080 and 17250 are free.

## Do not redo

- Do not add ServiceDefaults, `AddServiceDiscovery`, `Directory.Packages.props`, or `global.json`.
- Do not put hosting packages on the five APIs.
- Do not change Identity's unconditional `MigrateAsync`.
- Do not add a Content RabbitMQ health check.
- Do not change the Gateway to add `/ready`.
- Do not loosen playback URLs away from `http://localhost:5080`.
- The Content API test fixture maps its own `/health` and does not use `Program.cs`. The solution tests already passed after the probe split.
