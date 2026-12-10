# Shenok — AppHost plan

This file is the build plan for [Remainings.md](Remainings.md) §6.1. The AppHost is in the tree at `Shenok.Back/src/AppHost/Shenok.Back.AppHost`. Sections 2–7 are done. The sections below stay as the spec the implementation followed.

§6.2 (Flows A–F) and §6.3 (status tables in the older plan documents) start after this host boots. They are listed at the end so they stay out of the host change.

The product contract stays [scope.md](scope.md). The Gateway stays the only public ingress. Service projects do not take a reference to Aspire. The AppHost turns resources into the configuration keys the APIs already bind (`ConnectionStrings__content`, `Messaging__Enabled`, and the same keys below). No service calls `AddServiceDiscovery`.

`appsettings.json` stays as it is, including `Messaging:Enabled` set to false. The AppHost supplies the local values as environment variables. The existing test hosts keep booting without a broker.

Checked against the source on 2026-11-10, and again on 2026-11-11 against the Graphify index of `mosdevs/Shenok.Back` at `feb4fb2`. Phase 1 and Phase 2 were finished on 2026-11-10. The corrections below are part of the plan and were followed. Sections 2–7 still match the working tree. Phases L, N, O, P, Q, R, S, V, W, X, and Y of section 8 are recorded below. Phase M was not walked. Phases T, U, and Z stay open.

---

## Status

Phase 1, Phase 2, Phase 4, and sections 2–7 are done. Phases L, N, O, P, Q, R, and S of section 8 are done for the 2026-11-11 boot. Phases V and W are done for the 2026-11-12 boot recorded below. Phases X and Y are done on 2026-11-12. Phase M was not walked. Phases T, U, and Z stay open. Z is not the backend exit: Remainings §7 is not yet true.

| Work | State |
| :--- | :--- |
| Phase 1 — investigate the services, the solution, and this plan | Done |
| Phase 2 — edge cases, regressions, and the corrections in this file | Done |
| Phase 4 — build, test, and review the host diff | Done on 2026-11-11 |
| §2 AppHost project | Done |
| §3 User secrets | Done. Values are in the AppHost user-secret store only |
| §4 Content image | Done. Container boot verified on 2026-11-11 |
| §5 `Program.cs` wiring | Done. The template entry point is `AppHost.cs` |
| §6 `/ready` on Identity and Content | Done |
| §7 Exit checks | Done on 2026-11-11. Details are in the verification note |
| §8 Flows A–F and the older plan documents | Phases L, N, O, P, Q, R, and S done on 2026-11-11. Phases V, W, X, and Y done on 2026-11-12. Phase M was not walked. Phases T, U, and Z are open. The older plan status tables now match the code |

Investigation snapshot, 2026-11-10: SDK `10.0.402`, Aspire CLI `13.6.4`, template `aspire-apphost` present and defaulting to `net10.0`. FFmpeg `9.0.2` is on `PATH`. Docker was not on `PATH` that morning. There is no `Directory.Packages.props`, no `global.json`, and no Aspire package on the five APIs.

### Implementation notes

- `aspire new` wrote `AppHost.cs`. The §5 wiring is in that file.
- `aspire add` required the package ids `Aspire.Hosting.PostgreSQL`, `Aspire.Hosting.RabbitMQ`, and `Aspire.Hosting.Azure.Storage`, pinned to `13.6.0` with `Aspire.AppHost.Sdk/13.6.0`. The CLI on this machine is `13.6.4`.
- The HTTPS launch profile is the one that starts. The HTTP profile requires `ASPIRE_ALLOW_UNSECURED_TRANSPORT`. That variable was left unset.
- Project resource names are `identity-api`, `content-api`, `engagement-api`, `recognition-api`, and `gateway`. Database resources keep the connection-string names `identity`, `content`, `engagement`, and `recognition`.
- Aspire 13.6 `WithHttpEndpoint` argument order is `(targetPort, port, name, env, isProxied)`. Calls use named arguments. `ExcludeLaunchProfile = true` leaves launchSettings ports `5203`, `5117`, `5217`, and `5000` unbound. The Gateway endpoint sets `port: 5080`.
- Content stays `AddDockerfile`, context `../../..`. DCP cancels an image build that is still running after 10 minutes (`context deadline exceeded`). On 2026-11-11 the `mcr.microsoft.com/dotnet/sdk:10.0` tag had moved, so the previous image was not a cache hit and the orchestrated build was canceled while that layer was still downloading. A direct `docker build` of the same Dockerfile and context finished and tagged `shenok-content:local`. The next AppHost start rebuilt from that cache in under a minute and the container reached Running. The §4 loopback check passed, so Content was left on `AddDockerfile`.

### Verified on 2026-11-11

HTTPS AppHost, Docker Engine 29.9.3. One live boot after the image cache was warm.

- `GET http://localhost:5080/health` returned 200 `Healthy`. Port `5080` is the Aspire proxy for the Gateway. The Gateway process listens on an ephemeral port behind that proxy.
- `/health` and `/ready` returned 200 `Healthy` on Identity, Content, Engagement, and Recognition. Content was also called at the Gateway's `Gateway__ContentBaseUrl` for this run (`http://localhost:56755`). The health response body is the default text `Healthy`. Recognition had `Messaging__Enabled=true`. Its `/ready` map includes the database check and `waveform-broker`, both tagged `ready`, so that 200 means the broker check passed.
- Content container connection strings: blobs host `storage.dev.internal`, RabbitMQ `amqp` at `rabbitmq.dev.internal:5672`, database host `postgres.dev.internal`. `Playback__GatewayBaseUrl` is `http://localhost:5080`. The image reports `ffmpeg version 6.1.1-3ubuntu5`.
- Recognition, a process, receives RabbitMQ as `amqp` at `localhost` on the published broker port.
- Gateway base URLs were ephemeral proxy ports. `Gateway__AllowFixtureDecoder` is `false`. Engagement `ContentCounters__BaseUrl` was the same Content proxy URL as `Gateway__ContentBaseUrl`. Ports `5203`, `5117`, `5217`, and `5000` were free.
- The AppHost rebuild used for this boot completed with 0 errors. Remaining warnings are NU1902 for transitive MessagePack `2.5.302` and the pre-existing Six Labors license warning on Recognition.
- `dotnet test Shenok.Back.slnx` passed on 2026-11-11 during phase 4: 687 passed, 0 failed, 0 skipped. The same command on 2026-11-10 reported 678 passed. The first phase 4 run was 647 passed and 40 failed. The phase 4 note records why.
- Aspire package references are only on the AppHost. `appsettings.json` signing keys are empty. No `secrets.json` is in the repo. Parameter values stay in the AppHost user-secret store, id `6a5fdd2a-7c29-4198-a3b3-4521cc2090a6`.

### Phase 4, 2026-11-11

The host source in `3bb02e8` matches sections 2–6. This pass did not change `AppHost.cs`, the Dockerfile, or the health maps, so the live boot above still stands.

- `dotnet build src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj`: 23 projects, 0 errors. The warnings are NU1902 for transitive MessagePack `2.5.302` and the existing Six Labors license warnings on Recognition.
- `dotnet test Shenok.Back.slnx`: 687 passed, 0 failed, 0 skipped. The test build's warnings are the same MessagePack and Six Labors warnings.

The 40 failures on the first run were one fixture error. Docker is running, so `InfrastructureFixture` starts Azurite `3.33.0` in a container. That image rejects blob API version `2026-10-06`, which `Azure.Storage.Blobs` 12.30.1 sends. The npx path, used when Docker is absent, already passes `--skipApiVersionCheck`. The container path now passes that flag too. Aspire 13.6 `RunAsEmulator` already adds the same flag for its Azurite `3.35.0` image, so the AppHost was not changed. MCR's newest Azurite tag is `3.37.0`. There is no `3.38.0` tag, and `3.38.0` is the release that implements `2026-10-06`, so the skip flag remains the compatible switch.

Some `obj` files under Content are still tracked even though `.gitignore` lists `obj/`. Builds rewrite them. They are not part of this fix.

### Corrections the implementation follows

1. **Dockerfile context is `../../..`.** The AppHost project directory is `src/AppHost/Shenok.Back.AppHost`. `../..` is `src`, so the Dockerfile's `dotnet publish src/Services/Content/...` would not exist. `../../..` is `Shenok.Back`, which is the tree the Dockerfile copies. The Dockerfile path inside that context stays `src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile`.

2. **The Dockerfile `RUN` continues with `\`, not `^`.** `^` is a Windows command continuation. The image shell does not treat it as one, and the Dockerfile parser does not either. A `^` line fails the build.

3. **Do not add ServiceDefaults.** `aspire-servicedefaults` and `aspire-starter` are installed templates, and a ServiceDefaults project calls `AddServiceDiscovery`. This solution does not. Hosting packages stay in the AppHost. The five APIs keep the packages they have. There is no central package management file; `aspire add` writes the hosting package versions onto the AppHost only. Do not add `Directory.Packages.props` or `global.json` for this change. Pass `-f net10.0` on `dotnet new` so a later template default cannot move the host off the services' target framework. Do not use `aspire-apphost-singlefile`.

4. **Development JSON is a live configuration source.** `ASPNETCORE_ENVIRONMENT=Development` loads `appsettings.Development.json` under the AppHost environment variables. A missing variable does not fall through to empty. It falls through to that file:
   - Gateway: `Gateway:IdentityBaseUrl=http://localhost:5203`, `ContentBaseUrl=http://localhost:5117`, `EngagementBaseUrl=http://localhost:5217`, `AllowFixtureDecoder=true`, playback URL `http://127.0.0.1:5080`, key `dev-internal-key`. `RecognitionBaseUrl` stays empty, so the fixture decoder is selected.
   - Engagement: `ContentCounters:BaseUrl=http://localhost:5117`. That URL is absolute, so `ContentCounterOptions.IsValid` accepts it. Engagement then calls the launchSettings port instead of the Content resource.
   - Content and Recognition: `Messaging:Enabled` stays false unless `Messaging__Enabled=true` is set. Recognition then never registers the inbox consumer or `waveform-broker`.
   - Content: `ConnectionStrings:blobs` stays `UseDevelopmentStorage=true` unless `ConnectionStrings__blobs` is set. Inside the Content container that is the container's own loopback.
   - The Development files that set `InternalAuth:ApiKey` use `dev-internal-key`. The parameter replaces it on every process, including Identity.

5. **Identity does not reject a blank API key during startup.** Content, Engagement, Recognition, and the Gateway throw `InternalAuth:ApiKey is required.` before they listen. Identity only checks the key inside `InternalApiKeyMiddleware`, on a request that is not `/health`, `/ready`, or `/swagger`. Leave that path as it is. Still set `InternalAuth__ApiKey` on Identity.

6. **Container endpoints are not host endpoints.** Aspire resolves `WithReference` per consumer. A project on the host receives `localhost` and the published port. The Content container receives the dependency's network host and the container port. Postgres stays a keyword string (`Host=...;Database=...`), which `UseNpgsql` accepts. RabbitMQ stays an `amqp://` URI, which `new Uri(...)` accepts. Azurite's blob connection string uses the endpoint's IPv4 host. Container-to-container, that host is the emulator's network name, not `127.0.0.1`. On first boot, read the values on the Content resource: `ConnectionStrings__blobs` must not use `127.0.0.1` or `localhost`, and `ConnectionStrings__rabbitmq` must be an absolute `amqp://` URI whose host is not loopback. If either value is loopback, keep the Dockerfile and run Content with `AddProject`. The same fallback covers a Content HTTP endpoint the Gateway process cannot reach. FFmpeg is already on this machine's `PATH`, so that fallback can package audio. The image remains the artifact §4 asks for. `docker` is not on `PATH` today, so the container boot waits until Docker is available.

7. **`/health` after the split still satisfies the current tests.** Content `PipelineTests` asserts HTTP 200 and a body containing `Healthy`, including a call with the wrong internal key. It does not assert a database entry. Tagging `AddDbContextCheck<ContentDbContext>` with `ready` and mapping `/health` with `check => !check.Tags.Contains("ready")` keeps that result: a filter that matches nothing is Healthy. Copy those predicates. `EngagementHost.Map` is `internal` to the Engagement assembly, so Identity and Content cannot call it. Add `using Microsoft.AspNetCore.Diagnostics.HealthChecks;`. Do not add a Content broker check. Content has none. Recognition already adds `waveform-broker` only when messaging is enabled. The Gateway stays on `/health` only.

8. **`dotnet sln add` may place the project at the solution root.** The existing APIs live under folder elements in `Shenok.Back.slnx`. After the CLI add, move the AppHost project into a `/src/AppHost/` folder if the CLI left it beside `Shenok.Back.WaveformCodec`.

9. **Playback URLs stay `http://localhost:5080`.** `PlaybackSigningSettings` rejects non-loopback `http`. `http://gateway` and a LAN address fail Content startup. The signature covers the resource path, not the host. A phone that is not this machine cannot open `localhost`. That constraint is already in the signing type. This host does not loosen it.

FFmpeg writes under `Path.GetTempPath()`, then `shenok-content`. The non-root user in the ASP.NET image can write there. The Debian `ffmpeg` package supplies both `ffmpeg` and `ffprobe` on `PATH`, which matches `PackagingOptions`.

§8 is unchanged and is still not part of the host change.

---

## 1. What this host must start

| Resource | How it runs | Configuration it must emit |
| :--- | :--- | :--- |
| Postgres | One container, four databases | `ConnectionStrings__identity`, `ConnectionStrings__content`, `ConnectionStrings__engagement`, `ConnectionStrings__recognition` |
| Azurite | Emulator container | `ConnectionStrings__blobs` on Content only |
| RabbitMQ | One container | `ConnectionStrings__rabbitmq` on Content and Recognition. The value is an absolute `amqp://` URI |
| Identity | Project process, Development | Database connection, `InternalAuth__ApiKey`, `Jwt__SigningKey`, `Database__MigrateOnStartup=true` |
| Content | Container image with FFmpeg | Database, blobs, RabbitMQ, playback signing key, `Playback__GatewayBaseUrl=http://localhost:5080`, internal API key, messaging enabled, migrate on startup |
| Engagement | Project process, Development | `ConnectionStrings__engagement`, `ContentCounters__BaseUrl` = Content's base URL, shared internal API key, migrate on startup |
| Recognition | Project process, Development | `ConnectionStrings__recognition`, RabbitMQ, messaging enabled, shared internal API key, migrate on startup |
| Gateway | Project process, Development, host port 5080 | The four base URLs, JWT signing key, internal API key, playback signing key, `Playback__GatewayBaseUrl=http://localhost:5080`, `Gateway__RecognitionBaseUrl` set, `Gateway__AllowFixtureDecoder=false` |

Identity, Engagement, Recognition, and the Gateway do not install FFmpeg or OpenCV. Content's image does.

---

## 2. Create the AppHost project

From `Shenok.Back`:

```powershell
dotnet new aspire-apphost -n Shenok.Back.AppHost -o src\AppHost\Shenok.Back.AppHost -f net10.0
dotnet sln Shenok.Back.slnx add src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj
dotnet add src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj reference `
  src\Services\Identity\Shenok.Back.IdentityService.Api\Shenok.Back.IdentityService.Api.csproj `
  src\Services\Content\Shenok.Back.ContentService.Api\Shenok.Back.ContentService.Api.csproj `
  src\Services\Engagement\Shenok.Back.EngagementService.Api\Shenok.Back.EngagementService.Api.csproj `
  src\Services\Recognition\Shenok.Back.RecognitionService.Api\Shenok.Back.RecognitionService.Api.csproj `
  src\Gateway\Shenok.Back.Gateway.Api\Shenok.Back.Gateway.Api.csproj
```

Use the `aspire-apphost` template only. The Aspire starter also creates ServiceDefaults and sample services. Those do not belong in this solution.

The five API projects are the only project references. Content is still referenced so the solution builds it. The local Content resource is the Dockerfile in §4, not `AddProject`.

From `src\AppHost\Shenok.Back.AppHost`:

```powershell
aspire add postgres
aspire add rabbitmq
aspire add azure-storage
```

That adds these packages to the AppHost only:

- `Aspire.Hosting.PostgreSQL`
- `Aspire.Hosting.RabbitMQ`
- `Aspire.Hosting.Azure.Storage`

Identity, Content, Engagement, Recognition, and the Gateway keep the packages they have. Hosting packages stay in the AppHost.

Confirm the empty host builds before wiring resources:

```powershell
dotnet build src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj
```

The generated `Projects` class turns each referenced project name into a type such as `Projects.Shenok_Back_IdentityService_Api`. Use the names the build generates.

---

## 3. Local secrets

Three values, shared by every process that reads them:

| Parameter | Environment key | Who reads it | Rule already in code |
| :--- | :--- | :--- | :--- |
| `internal-api-key` | `InternalAuth__ApiKey` | All five APIs | Content, Engagement, Recognition, and the Gateway throw `InternalAuth:ApiKey is required.` before they listen. Identity checks the key on a request. Set the variable on Identity anyway |
| `jwt-signing-key` | `Jwt__SigningKey` | Identity and Gateway | At least 32 characters. Issuer stays `shenok`. Audience stays `shenok-mobile` |
| `playback-signing-key` | `Playback__SigningKey` | Content and Gateway | At least 32 characters, no leading or trailing whitespace |

Generate them once. Base64 of 32 random bytes is long enough and has no spaces. Store them in the AppHost user-secrets file, which lives under the user profile, outside the repo. Give the AppHost csproj a `UserSecretsId` when the template did not.

```powershell
dotnet user-secrets set "Parameters:internal-api-key" "<generated>" --project src\AppHost\Shenok.Back.AppHost
dotnet user-secrets set "Parameters:jwt-signing-key" "<generated>" --project src\AppHost\Shenok.Back.AppHost
dotnet user-secrets set "Parameters:playback-signing-key" "<generated>" --project src\AppHost\Shenok.Back.AppHost
```

`AddParameter(..., secret: true)` reads `Parameters:<name>`. A missing parameter fails AppHost startup. A committed `appsettings.json` in the AppHost stays free of these values.

`Database__MigrateOnStartup=true` is an ordinary setting, not a secret. Set it on Identity, Content, Engagement, and Recognition.

Identity's [Program.cs](Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Api/Program.cs) migrates on every start and does not read `Database:MigrateOnStartup`. Set the variable anyway. Leave Identity's migrate path as it is.

---

## 4. Content image

`FfmpegAudioPackager` starts `ffmpeg` and `ffprobe`. [PackagingOptions](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Infrastructure/Packaging/PackagingOptions.cs) defaults both paths to those names on `PATH`. SDK container publish cannot run `apt-get`, so Content gets a Dockerfile.

Add [Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile). The build context is `Shenok.Back`, because the API references the shared projects.

```dockerfile
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish src/Services/Content/Shenok.Back.ContentService.Api/Shenok.Back.ContentService.Api.csproj \
    -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
USER $APP_UID
WORKDIR /app
COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "Shenok.Back.ContentService.Api.dll"]
```

The runtime image already switches to `$APP_UID`. `apt-get` runs as root, then the process returns to `$APP_UID`. The Debian `ffmpeg` package puts `ffmpeg` and `ffprobe` on `PATH`.

Add [Shenok.Back/.dockerignore](Shenok.Back/.dockerignore) so the context skips `bin`, `obj`, `.vs`, `.git`, and `TestResults`.

`AddDockerfile` uses that image as the local Content resource:

- Context path from the AppHost project: `../../..`
- Dockerfile path inside that context: `src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile`
- HTTP endpoint name `http`, `targetPort` 8080, `isProxied` true
- Leave the host `port` unset so Content does not take a fixed public port

Aspire's proxy still gives the Gateway process a localhost URL for that endpoint. The phone uses the Gateway, not that URL.

### Checkpoint

Boot once and call Content `/health` through the URL the Gateway received as `Gateway__ContentBaseUrl`. Also read `ConnectionStrings__blobs` and `ConnectionStrings__rabbitmq` on the Content resource. When the Gateway cannot reach the container, or either connection string uses `127.0.0.1` or `localhost`, keep the Dockerfile in the tree and run Content with `AddProject` for the local profile. This machine has FFmpeg 9.0.2 and ffprobe on `PATH`, which matches the default `Packaging:FfmpegPath` and `Packaging:FfprobePath`. The `docker` command is not on `PATH` yet, so that fallback is the boot this machine can run until Docker is installed. The image remains the artifact §6.1 step 4 asks for.

---

## 5. Wire `Program.cs`

The shape below is the wiring. Endpoint and reference calls follow the Aspire version installed with `aspire add`. Resource names are the connection-string names, and those names are fixed by the services.

### Infrastructure

```csharp
var builder = DistributedApplication.CreateBuilder(args);

var internalApiKey = builder.AddParameter("internal-api-key", secret: true);
var jwtSigningKey = builder.AddParameter("jwt-signing-key", secret: true);
var playbackSigningKey = builder.AddParameter("playback-signing-key", secret: true);

var postgres = builder.AddPostgres("postgres");
var identityDb = postgres.AddDatabase("identity");
var contentDb = postgres.AddDatabase("content");
var engagementDb = postgres.AddDatabase("engagement");
var recognitionDb = postgres.AddDatabase("recognition");

var blobs = builder.AddAzureStorage("storage").RunAsEmulator().AddBlobs("blobs");
var rabbit = builder.AddRabbitMQ("rabbitmq");
```

`WithReference` on a database named `content` emits `ConnectionStrings__content`. The same rule fixes `identity`, `engagement`, `recognition`, `blobs`, and `rabbitmq`.

[Content infrastructure](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Infrastructure/DependencyInjection.cs) passes `ConnectionStrings:blobs` straight to `BlobServiceClient`. Let `WithReference(blobs)` supply that string. The AppHost does not set `UseDevelopmentStorage=true`. Inside the Content container that value points at the container's own loopback, not at Azurite. `BlobStorage:ContainerName` stays `content` from Content's appsettings.

Content and Recognition both do `new ConnectionFactory { Uri = new Uri(connectionString) }`. `WithReference(rabbit)` must emit an absolute `amqp://` URI. A `host=;username=` string throws when the publisher or the consumer constructs the URI. On first boot, read the connection string in the dashboard and confirm the scheme is `amqp`.

### Identity

`AddProject` for [Shenok.Back.IdentityService.Api](Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Api/Shenok.Back.IdentityService.Api.csproj).

- `WithReference(identityDb)` and `WaitFor(identityDb)`
- `ASPNETCORE_ENVIRONMENT=Development`
- `InternalAuth__ApiKey`, `Jwt__SigningKey`
- `Database__MigrateOnStartup=true`

Development with an empty `Kavenegar:ApiKey` selects `InMemorySmsSender` and `InMemoryEmailSender`. Any other environment throws until `Kavenegar:ApiKey`, `Kavenegar:Template`, and `Email:WebhookUrl` are set. Leave those three empty.

Leave the launchSettings port 5203 unbound by the AppHost. Pass `GetEndpoint("http")` to the Gateway. A localhost URL that Aspire allocates for the orchestrator is an internal endpoint, not a second public ingress.

### Content

`AddDockerfile` as in §4.

- `WithReference` for `contentDb`, `blobs`, and `rabbit`
- `WaitFor` on those three
- `ASPNETCORE_ENVIRONMENT=Development`
- `InternalAuth__ApiKey`, `Playback__SigningKey`
- `Playback__GatewayBaseUrl=http://localhost:5080`
- `Messaging__Enabled=true`
- `Database__MigrateOnStartup=true`

[PlaybackSigningSettings](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Application/Playback/PlaybackSigningSettings.cs) is constructed at startup from `Playback:GatewayBaseUrl` and `Playback:SigningKey`. An empty URL, a non-loopback `http` URL, or a key shorter than 32 characters stops Content before it listens. `http://gateway` fails that rule. `http://localhost:5080` passes it. Content writes that origin into playlist URLs. It does not call the Gateway.

### Engagement

`AddProject` for [Shenok.Back.EngagementService.Api](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Api/Shenok.Back.EngagementService.Api.csproj).

- `WithReference(engagementDb)` and `WaitFor(engagementDb)`
- `WaitFor` the Content resource
- `ASPNETCORE_ENVIRONMENT=Development`
- `InternalAuth__ApiKey`
- `ContentCounters__BaseUrl` = Content's `http` endpoint
- `Database__MigrateOnStartup=true`

[ContentCounterOptions.IsValid](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Infrastructure/Counters/ContentCounterOptions.cs) rejects a missing or relative URL at startup. The infrastructure code appends a trailing slash before assigning `HttpClient.BaseAddress`. Leave `ContentCounters:TimeoutSeconds` and `DispatchSeconds` at the appsettings values (5 and 2). Both sit inside the allowed ranges. Leave `Engagement:AutoFollowOnScan` false.

Engagement does not get Azurite, FFmpeg, or RabbitMQ.

### Recognition

`AddProject` for [Shenok.Back.RecognitionService.Api](Shenok.Back/src/Services/Recognition/Shenok.Back.RecognitionService.Api/Shenok.Back.RecognitionService.Api.csproj).

- `WithReference(recognitionDb)` and `WithReference(rabbit)`
- `WaitFor` both
- `ASPNETCORE_ENVIRONMENT=Development`
- `InternalAuth__ApiKey`
- `Messaging__Enabled=true`
- `Database__MigrateOnStartup=true`

The inbox consumer and the `waveform-broker` ready check register only when messaging is enabled. A missing rabbit connection string then throws before the consumer is registered.

### Gateway

`AddProject` for [Shenok.Back.Gateway.Api](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Shenok.Back.Gateway.Api.csproj).

- `WithHttpEndpoint(port: 5080, name: "http")` so the only fixed host port is the one already in [launchSettings.json](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/Properties/launchSettings.json)
- `WaitFor` Identity, Content, Engagement, and Recognition
- `ASPNETCORE_ENVIRONMENT=Development`
- `InternalAuth__ApiKey`, `Jwt__SigningKey`, `Playback__SigningKey`
- `Playback__GatewayBaseUrl=http://localhost:5080`
- `Gateway__IdentityBaseUrl`, `Gateway__ContentBaseUrl`, `Gateway__EngagementBaseUrl`, and `Gateway__RecognitionBaseUrl` from each resource's `http` endpoint
- `Gateway__AllowFixtureDecoder=false`

[GatewaySettings](Shenok.Back/src/Gateway/Shenok.Back.Gateway.Api/GatewaySettings.cs) requires absolute `http` or `https` URLs with no user info, query, or fragment, and it appends a trailing slash. A set `Gateway:RecognitionBaseUrl` selects `HttpScanDecoder`. The fixture decoder stays off.

The Gateway has no database and no FFmpeg.

`builder.Build().Run()` is the last line.

---

## 6. Ready probes

`/health` and `/ready` already skip the internal API key in [InternalApiKeyMiddleware](Shenok.Back/src/Shared/Shenok.Back.Api.Shared/Security/InternalApiKeyMiddleware.cs). New ready routes need no middleware change.

Engagement and Recognition already split the probes. `/health` runs checks that lack the tag `ready`. `/ready` runs checks that have it. The database check carries the tag. Recognition adds `waveform-broker` with that tag only when messaging is enabled.

Identity and Content map only `/health`, and that single map includes the database check. §6.1 step 6 asks for `/ready` on all four services. Add the split in each `Program.cs`, using the tag `ready`:

- [Identity Program.cs](Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Api/Program.cs): tag `AddDbContextCheck<IdentityDbContext>`, then map `/health` and `/ready` with the same predicates as [EngagementHost.Map](Shenok.Back/src/Services/Engagement/Shenok.Back.EngagementService.Api/EngagementHost.cs). That method is `internal` to Engagement. Copy the two predicates. Add `using Microsoft.AspNetCore.Diagnostics.HealthChecks;`.
- [Content Program.cs](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Program.cs): the same split for `ContentDbContext`.

`/health` then has no tagged checks and still returns `200` with a `Healthy` body. That is what [Content PipelineTests](Shenok.Back/tests/Content/Shenok.Back.ContentService.Api.Tests/PipelineTests.cs) asserts, including a call with a wrong internal key. Keep those tests green. Leave Identity's unconditional `MigrateAsync` in place.

Content has no broker health check. Recognition's check reads `WaveformInboxConsumer.IsConnected`. The Content publisher does not expose a connection flag. This host does not add a second RabbitMQ client to invent one. Content `/ready` is the database check. Flow A is the proof that the publisher can reach the broker.

The Gateway stays on `/health` only. §6.1 does not ask for a Gateway ready probe.

---

## 7. Exit checks

Run these before calling the host done.

1. `dotnet build src\AppHost\Shenok.Back.AppHost\Shenok.Back.AppHost.csproj` succeeds.
2. `dotnet test Shenok.Back.slnx` passes. Content and Recognition test hosts still see `Messaging:Enabled` false and do not open a broker. The AppHost environment variables are not copied into those hosts.
3. No Aspire package appears on the five API projects. `git status` shows no user-secrets file and no filled signing key in `appsettings.json`.
4. Start the AppHost with Docker running. Confirm:
   - `GET http://localhost:5080/health` returns 200.
   - `/health` returns 200 on Identity, Content, Engagement, and Recognition, using the localhost URLs from the dashboard.
   - `/ready` returns healthy on those four. The body is the database check. Recognition's ready payload also includes `waveform-broker`, because messaging is enabled for that process.
   - Content's `ConnectionStrings__rabbitmq` is an absolute `amqp://` URI whose host is not `localhost` or `127.0.0.1` while Content runs as a container. Recognition, which is a process, receives a localhost `amqp://` URI for the same broker.
   - Content's `ConnectionStrings__blobs` does not use `127.0.0.1`, `localhost`, or `UseDevelopmentStorage=true` while Content runs as a container.
   - The dashboard shows port 5080 as the Gateway entry. The other four APIs have no fixed public port of their own.
   - The Gateway environment is not the Development file's ports `5203`, `5117`, and `5217`, and `Gateway__AllowFixtureDecoder` is false. Engagement's `ContentCounters__BaseUrl` is not `http://localhost:5117`.

A failed Content reachability check follows the checkpoint in §4. The rest of the wiring stays.

---

## 8. After the host boots

These are the next pass. They are not part of the host change above.

§6.2. Walk Flows A–F once through the Gateway as a verified user: register and OTP, internal `ContentCreator` grant, upload until packaging is `Ready`, publish, waveform register and revoke, scan, playlist and one segment, page read, follow, progress, then restart Recognition and redeliver the same waveform event id.

§6.3. Update the status tables in `scope.md`, `plan.md`, `ContentPlan.md`, `EngagementPlan.md`, `GatewayPlan.md`, and `RecognitionPlan.md` so the next change does not repeat finished work.

[Remainings.md](Remainings.md) §6.4 stays out of both passes: notification consumers, recommendations, a public catalog, Kubernetes, Kafka, MassTransit, OpenCV, a Gateway database, and Akka outside Content's packaging graph.

### Completion sequence

Phases A–K are the wiring in sections 2–7. That wiring is already in [AppHost.cs](Shenok.Back/src/AppHost/Shenok.Back.AppHost/AppHost.cs) and was verified on 2026-11-11. Do not recreate the AppHost, the Dockerfile, the secrets, or the `/ready` maps. Each of A–K is a check. If a check fails, fix that resource only.

Phases L, N, O, P, Q, R, S, V, W, X, and Y are done for the boots recorded under those letters. Phase M was not walked. Phases T, U, and Z are the open work. T and U are the rest of the [Remainings.md](Remainings.md) §6.2 walk. Y, which is §6.3, is done. Z is the §7 exit and is not marked, because T, U, the archive scan, and a dedicated OTP request step are still unrecorded. Run T and U against a live AppHost boot before marking Z. A new AppHost start allocates new proxy ports, so those letters do not reuse a stale URL list.

The only public call is `http://localhost:5080`. Identity, Content, Engagement, and Recognition stay on the Aspire proxy URLs from the dashboard. The `ContentCreator` grant is the one call that does not go through the Gateway: `POST {identity}/internal/users/{userId}/roles` with header `X-Internal-Key` and body `{ "role": "ContentCreator" }`.

```mermaid
flowchart LR
  subgraph closed [A to L closed]
    Host[AppHost]
    Pg[Postgres]
    Blob[Azurite]
    Bus[RabbitMQ]
    Id[Identity]
    Co[Content]
    En[Engagement]
    Re[Recognition]
    Gw[Gateway]
    Boot[Boot]
    Host --> Pg
    Host --> Blob
    Host --> Bus
    Host --> Id
    Host --> Co
    Host --> En
    Host --> Re
    Host --> Gw
    Gw --> Boot
  end
  subgraph open [M, T, U, and Z open]
    Walk[Flows]
    Docs[Plan docs]
    Walk --> Docs
  end
  Boot --> Walk
```

### A–K. Wiring already in the tree

- **A. AppHost project.** [Shenok.Back.AppHost.csproj](Shenok.Back/src/AppHost/Shenok.Back.AppHost/Shenok.Back.AppHost.csproj) is `net10.0`, lives under `/src/AppHost/` in the solution, and is the only project with Aspire hosting packages. No ServiceDefaults project.
- **B. Secrets.** Parameters `internal-api-key`, `jwt-signing-key`, and `playback-signing-key` are in the AppHost user-secret store. No secret file and no filled signing key in git.
- **C. Content image.** [Dockerfile](Shenok.Back/src/Services/Content/Shenok.Back.ContentService.Api/Dockerfile) context is `../../..`. The image has `ffmpeg` and `ffprobe`. Content is `AddDockerfile`, not `AddProject`.
- **D. Infrastructure.** One Postgres server emits `identity`, `content`, `engagement`, and `recognition`. Azurite emits `blobs` on Content only. RabbitMQ emits an absolute `amqp://` URI on Content and Recognition.
- **E. Identity.** `identity-api` gets the identity database, `InternalAuth__ApiKey`, `Jwt__SigningKey`, `Database__MigrateOnStartup=true`, and `ASPNETCORE_ENVIRONMENT=Development`. Kavenegar and the email webhook stay empty, so Development uses the in-memory senders.
- **F. Content.** Database, blobs, and RabbitMQ references, `Messaging__Enabled=true`, playback key, `Playback__GatewayBaseUrl=http://localhost:5080`, internal key, migrate on startup. Container connection strings must not use `localhost` or `127.0.0.1`.
- **G. Engagement.** Engagement database, `ContentCounters__BaseUrl` equal to Content's proxy URL, internal key, migrate on startup, `WaitFor` Content. No blobs, FFmpeg, or RabbitMQ. `Engagement:AutoFollowOnScan` stays false.
- **H. Recognition.** Recognition database, RabbitMQ, `Messaging__Enabled=true`, internal key, migrate on startup. `/ready` includes `waveform-broker`.
- **I. Gateway.** Fixed host port `5080`. The four base URLs come from each resource's `http` endpoint. `Gateway__AllowFixtureDecoder=false` and `Gateway__RecognitionBaseUrl` is set, so scan uses `HttpScanDecoder`. Shared JWT, internal, and playback keys. `WaitFor` all four services.
- **J. Ready probes.** Identity and Content split `/health` and `/ready` with the `ready` tag, matching Engagement and Recognition. Gateway stays on `/health` only. Content `/ready` is the database check and does not add a broker client.
- **K. Host exit.** `dotnet build` of the AppHost and `dotnet test Shenok.Back.slnx` stay green. Test hosts still boot with `Messaging:Enabled` false. `GET http://localhost:5080/health` is 200. The four service `/health` and `/ready` calls are 200. Ports `5203`, `5117`, `5217`, and `5000` stay free.

### L–Z. Recorded boot and the remaining walk

Do not add Kubernetes, Kafka, MassTransit, OpenCV, a Gateway database, notification consumers, or a public catalog while walking these letters.

- **L. Boot and record URLs.** Done on 2026-11-11. The check is to start the AppHost with Docker running, record the dashboard proxy URLs for Identity, Content, Engagement, and Recognition, and confirm the Gateway environment uses those proxy URLs. Engagement's counter URL is the Content proxy. The values are in the note below.

### Phase L, 2026-11-11

HTTPS AppHost, Docker Engine 29.9.3. Aspire CLI `13.6.4`, AppHost packages `13.6.0`. `aspire describe` reported every resource Running and Healthy. No service project changed.

Dashboard: `https://localhost:17250`. The only fixed public URL is `http://localhost:5080`.

| Resource | Proxy URL |
| :--- | :--- |
| `identity-api` | `http://localhost:63533` |
| `content-api` | `http://localhost:63532` |
| `engagement-api` | `http://localhost:63535` |
| `recognition-api` | `http://localhost:63534` |

These ports belong to this process. The Development files still contain `http://localhost:5203`, `http://localhost:5117`, `http://localhost:5217`, and `Gateway:AllowFixtureDecoder=true`. The running Gateway environment is:

| Key | Running value |
| :--- | :--- |
| `Gateway__IdentityBaseUrl` | `http://localhost:63533` |
| `Gateway__ContentBaseUrl` | `http://localhost:63532` |
| `Gateway__EngagementBaseUrl` | `http://localhost:63535` |
| `Gateway__RecognitionBaseUrl` | `http://localhost:63534` |
| `Gateway__AllowFixtureDecoder` | `false` |
| `Playback__GatewayBaseUrl` | `http://localhost:5080` |

Engagement `ContentCounters__BaseUrl` is `http://localhost:63532`, the same URL as `Gateway__ContentBaseUrl`.

`GET /health` on the Gateway returned 200 `Healthy`. `GET /health` and `GET /ready` on the four proxy URLs returned 200 `Healthy`. Ports `5203`, `5117`, `5217`, and `5000` were not listening. Content's blob host is `storage.dev.internal`. Content's RabbitMQ URI is absolute `amqp` at `rabbitmq.dev.internal`. Recognition's RabbitMQ URI is absolute `amqp` at `localhost`. `Messaging__Enabled=true` on Content and Recognition. `Database__MigrateOnStartup=true` on Identity, Content, Engagement, and Recognition.
- **M. Register and confirm OTP.** `POST /register`, then `POST /otp/request` with `purpose` `register`, then `POST /otp/confirm`. The code is not in the HTTP response. Identity stores only its hash in `otp_challenges`, and Development keeps it in `InMemorySmsSender` / `InMemoryEmailSender`. Read it from that process for this walk. Do not add an OTP route and do not log the code. An unverified token is 403 on every route except register, OTP, and login.
- **N. Grant ContentCreator.** Done on 2026-11-11. Identity's internal role route granted `ContentCreator`. The Gateway has no role route. Login again put the role on the token. The values are in the note below.
- **O. Draft, upload, package, publish.** Done on 2026-11-11. A draft page took one voice, publish while packaging was `Pending` was rejected, the voice reached `Ready`, order and publish succeeded, and a second publish was 409. The values are in the note below.

### Phase N and Phase O, 2026-11-11

Same HTTPS AppHost boot as Phase L. No service project changed. Identity stayed `http://localhost:63533`. Content stayed `http://localhost:63532`. The Gateway stayed `http://localhost:5080`.

Phase M was not walked. Register and OTP confirm ran only to produce the verified user that N grants a role to. Registration already delivers the code, so `POST /otp/request` was not called as its own step. The code was read from the Identity process (`InMemoryEmailSender`) and is not recorded here.

The confirmed token carried `verified=true` and only `Listener`. `POST http://localhost:5080/internal/users/a1be0889-61d5-4b16-ba04-b8afd24ea1b0/roles` returned 404. `POST http://localhost:63533/internal/users/a1be0889-61d5-4b16-ba04-b8afd24ea1b0/roles` with `X-Internal-Key` and `{ "role": "ContentCreator" }` returned 200 with roles `Listener` and `ContentCreator`. Login again returned `verified=true` and roles `Listener`, `ContentCreator`.

`POST /pages` created draft `46958f25-017f-4792-aa57-0233653254bd`. Multipart upload of a 44,144 byte `audio/wav` created voice `6a119898-ddd8-449a-8210-26f2ddb1f07e` with packaging `Pending`. Publish at that moment returned 400 `https://shenok.dev/problems/domain`: `Voice 6a119898-ddd8-449a-8210-26f2ddb1f07e is Pending and cannot be published.` Content `GET /voices/{voiceId}` then returned `Ready` with duration `1`. The Gateway page document does not include packaging status, so that read used the Content proxy. `PUT /pages/{pageId}/voices/order` returned 200, the page still `Draft`, the voice still `Ready`. `POST /pages/{pageId}/publish` returned 200 `Published` with `subscriberCount` 0. The second publish returned 409 `https://shenok.dev/problems/conflict`: `Page 46958f25-017f-4792-aa57-0233653254bd is already published.`

- **P. Register the waveform.** Done on 2026-11-11. `POST /waveforms` for the Phase O voice returned layout version 1 and 24 bar heights. Content `outbox_messages` had one published `WaveformRegistered` row. Recognition `waveform_index` had one `Active` row for that code, and `inbox_messages` had that event id. The values are in the note below.
- **Q. Revoke.** Done on 2026-11-11. `POST /waveforms/{waveformId}/revoke` returned `Revoked`. The index row for code `1` is `Revoked`, and no `Active` row remains for that code. Code `1` is kept for the later miss. The values are in the note below.

### Phase P and Phase Q, 2026-11-11

Same HTTPS AppHost boot as Phase L. No service project changed. Content stayed `http://localhost:63532`. Recognition stayed `http://localhost:63534`. The Gateway stayed `http://localhost:5080`.

The caller was the Phase N user `a1be0889-61d5-4b16-ba04-b8afd24ea1b0`, still verified, with roles `Listener` and `ContentCreator`. The target was voice `6a119898-ddd8-449a-8210-26f2ddb1f07e` on published page `46958f25-017f-4792-aa57-0233653254bd`.

`POST /waveforms` with `{ "targetType": "Voice", "targetId": "6a119898-ddd8-449a-8210-26f2ddb1f07e" }` returned 201. `Location` was `/waveforms/8abc193a-e2cf-46b7-9d8a-b35bc417ef56`. The response body had layout version `1`, code `1`, target `Voice`, and 24 bar heights `[0,4,0,0,0,0,0,0,0,0,0,0,0,0,2,6,7,2,5,7,3,5,5,4]`. The request does not carry the bars. Content allocates the code and returns the layout version 1 heights.

Content `outbox_messages` had one row. Its id was `2aa6a2b7-69d7-4343-8366-00a213e0abe5`, `message_type` was `WaveformRegistered`, and `published_on` was set. The payload matched that waveform id, code `1`, layout version `1`, target `Voice`, and the voice id. `waveform_mappings` had the same id, code, and layout, with status `Active`.

Recognition `waveform_index` had one row for code `1`: waveform `8abc193a-e2cf-46b7-9d8a-b35bc417ef56`, the same voice, layout version `1`, status `Active`, `source_event_id` `2aa6a2b7-69d7-4343-8366-00a213e0abe5`. `inbox_messages` had that event id with `message_type` `WaveformRegistered`.

`POST /waveforms/8abc193a-e2cf-46b7-9d8a-b35bc417ef56/revoke` returned 200 with status `Revoked`. Content `waveform_mappings` was then `Revoked`. `outbox_messages` kept the `WaveformRegistered` row and added one `WaveformRevoked` row, id `077e8acc-ea14-41b5-a336-3faa0800efd0`. The next Recognition read still had one `waveform_index` row for code `1`, now `Revoked`, with `source_event_id` `077e8acc-ea14-41b5-a336-3faa0800efd0`. Active rows for that code: 0. `inbox_messages` kept the register event id and added the revoke event id. Code `1` stays the revoked code for the later miss.

- **R. Scan.** Done on 2026-11-11. Code `1` stayed the revoked miss. A second waveform, code `2`, was the active card. `POST /scans` returned the voice, the page, `promptFollow: true`, `resumePositionSeconds: 0`, and an `audioUrl`. The same `scanId` kept that snapshot and one unlock. No token was 401. A damaged image, code `42`, and the revoked card were 404 `No waveform matched.` The values are in the note below.
- **S. Playlist and one segment.** Done on 2026-11-11. `GET` of the scan playlist with no bearer token returned `application/vnd.apple.mpegurl`. The one segment URI was a Gateway URL on port `5080` with `exp` and `sig`. `GET` of that segment returned `video/mp2t` bytes. A bad `sig` and a past `exp` were 403, and Azurite showed no blob read for those calls. The values are in the note below.

### Phase R and Phase S, 2026-11-11

Same HTTPS AppHost boot as Phase L. No service project changed. The Gateway stayed `http://localhost:5080`. Content stayed `http://localhost:63532`. Recognition stayed `http://localhost:63534`. Engagement stayed `http://localhost:63535`.

Code `1` was already `Revoked`, so it cannot be the hit. The domain allows more than one mapping on a voice. `POST /waveforms` for voice `6a119898-ddd8-449a-8210-26f2ddb1f07e` returned 201. `Location` was `/waveforms/f55e13f6-e566-4934-896c-f5db10d60ce6`. The body had code `2`, layout version `1`, target `Voice`, and 24 bar heights `[0,4,0,0,0,0,0,0,0,0,0,0,0,0,5,4,7,5,7,5,6,7,1,3]`. Content `outbox_messages` added one published `WaveformRegistered` row, id `014f59db-0234-4f87-ab1b-cadf6ade10ea`. `waveform_mappings` for that id is `Active`. Recognition `waveform_index` has code `2` `Active` with that `source_event_id`, and `inbox_messages` has that event id. Code `1` is still the only `Revoked` row.

The card PNGs came from `LayoutV1Card.Render` at 8 pixels per module, the same call `LayoutV1DecodeTests` uses, with `WaveformCodec.Encode` for codes `2`, `1`, and `42`. The damaged file is the code `2` PNG cut to one third of its bytes. The caller was the Phase N user `a1be0889-61d5-4b16-ba04-b8afd24ea1b0`.

`POST /scans` with `scanId` `scan-r-code2` and the code `2` PNG returned 200. Voice `6a119898-ddd8-449a-8210-26f2ddb1f07e`, title `Night Walk`, duration `1`. Page `46958f25-017f-4792-aa57-0233653254bd`, title `Night Walk`. `promptFollow` was `true`. `resumePositionSeconds` was `0`. `audioUrl` was `http://localhost:5080/audio/6a119898-ddd8-449a-8210-26f2ddb1f07e/playlist.m3u8` with `waveformId=f55e13f6-e566-4934-896c-f5db10d60ce6`, `exp=1794399491`, and a 64-character `sig`. Engagement `scan_receipts` had one row for `scan-r-code2`, `unlocked` true, `prompt_follow` true, `resume_position` 0, created `2026-11-11 12:08:12.313747+00`. `user_page_relationships` had one row, `unlocked_at` `2026-11-11 12:08:12.307162+00`, `is_following` false.

The same `scanId` and image returned 200 again. Voice, page, `promptFollow`, and `resumePositionSeconds` matched. The playlist link was issued again, so `exp` moved to `1794399493` and `sig` changed. The receipt stayed one row. `created_at` and `unlocked_at` did not move.

`POST /scans` with no token returned 401 `https://shenok.dev/problems/unauthorized`: `The access token is missing or invalid.` The damaged PNG, the code `42` card, and the code `1` card each returned 404 `https://shenok.dev/problems/not-found`: `No waveform matched.` After those four calls, `scan_receipts` was still the one `scan-r-code2` row and `unlocked_at` was still `2026-11-11 12:08:12.307162+00`. Azurite had playlist reads at `12:08:11` and `12:08:13` for the two accepted scans, and no blob read for the miss calls.

`GET` of the first `audioUrl` with no bearer token returned 200 `application/vnd.apple.mpegurl`. The body was `#EXTM3U`, version 6, target duration 1, VOD, one `#EXTINF:1.023322`, then one segment URI, then `#EXT-X-ENDLIST`. That URI was `http://localhost:5080/audio/6a119898-ddd8-449a-8210-26f2ddb1f07e/segments/seg_00000.ts` with `exp=1794399543` and a 64-character `sig`. `GET` of it returned 200 `video/mp2t`, 18424 bytes. Azurite recorded `HEAD` and `GET` of `packages/01a1ca60b2a07543aab0630a7f4d82bb/index.m3u8` at `12:09:03` and of `seg_00000.ts` at `12:09:04`.

`sig=00` on the segment and on the playlist, and `exp=1700000000` on each, returned 403 `https://shenok.dev/problems/forbidden`: `The playlist link is not valid.` Azurite has no blob line after `12:09:04`. Content was not asked to open the playlist or the segment for those four calls.

The Phase N user is now unlocked on this page. Phase T's owner read before any scan cannot use this same page. A later listener who has not unlocked it is still available for the stranger case.

- **T. Page read.** `GET /pages/{pageId}` as the owner before any scan, and as the listener after the scan. The voice list has duration, completion, and position, and no `audioUrl`. `subscriberCount` is present. A stranger who is not the owner and has not unlocked the page is 403, and the voice titles are absent.
- **U. Follow.** `POST /pages/{pageId}/follow`, then the same call again. `subscriberCount` moves by one. `DELETE` follow moves it back by one. A second unfollow stays at zero.
- **V. Progress.** Done on 2026-11-12. `POST /voices/{voiceId}/playback` as the unlocked listener returned a playlist URL. The first accepted progress report counted one play. A later tick of the same `playSessionId` did not. A smaller position without `isSeek` did not rewind. `completed: true` stayed true after a later `completed: false`. The values are in the note below.
- **W. Bus restart.** Done on 2026-11-12. Recognition was restarted and the same waveform event id was delivered again. `inbox_messages` still has one row for that id, and `waveform_index` still has one row for that code. The values are in the note below.

### Phase V and Phase W, 2026-11-12

A new HTTPS AppHost boot. The 2026-11-11 Night Walk rows are not in these databases. No service project changed. The Gateway stayed `http://localhost:5080`. Identity's internal role route for this walk was `http://localhost:23401`. Recognition listened on `http://localhost:23399` before the restart and again after it. The three AppHost parameters were missing from the user-secret store, so this boot stored new values there. Those values are not recorded here. Content ran from the local `shenok-content:local` image.

Register and OTP confirm ran only to produce a verified creator and a different verified listener. The codes were read from the Identity process and are not recorded here. `POST /internal/users/7e79259a-9e04-4a1b-a17b-0f8edc7ce5fa/roles` on Identity, with `X-Internal-Key` and `{ "role": "ContentCreator" }`, returned 200 with roles `Listener` and `ContentCreator`. Login again was 200. The listener `18745c14-1f1e-4546-a377-297f108af64a` (`walkvlistener79587`) was not granted `ContentCreator` and is not the page owner.

`POST /pages` created draft `83bd44cd-5895-4a31-853f-964c8679cd17`, title `Phase V Walk`, `subscriberCount` 0. Multipart upload of an 88278 byte `audio/wav` returned 201 voice `34d1b8d5-4602-4099-b06d-9bafd9a3aab1`, title `Phase V Voice`, packaging `Pending`. Packaging then reached `Ready` with duration `1`. `PUT /pages/{pageId}/voices/order` returned 200, the page still `Draft`. `POST /pages/{pageId}/publish` returned 200 `Published`. The page document still showed `playCount` 0.

`POST /waveforms` with `{ "targetType": "Voice", "targetId": "34d1b8d5-4602-4099-b06d-9bafd9a3aab1" }` returned 201. Waveform `49636f5c-dd8e-461e-930b-cffafd11f24d`, code `1`, layout version `1`, and 24 bar heights `[0,4,0,0,0,0,0,0,0,0,0,0,0,0,2,6,7,2,5,7,3,5,5,4]`. This code `1` is a new Active mapping. It is not the revoked code `1` from the 2026-11-11 boot. Content `outbox_messages` has one row, id `e20b6070-0fea-4b89-8c79-b0fcd242bee2`, `message_type` `WaveformRegistered`, `published_on` `2026-11-12 10:33:17.981387+00`. Recognition `inbox_messages` has that event id, received `2026-11-12 10:33:18.468541+00`. `waveform_index` has one row: code `1`, that waveform id, status `Active`, `source_event_id` `e20b6070-0fea-4b89-8c79-b0fcd242bee2`.

The card PNG came from `LayoutV1Card.Render` at 8 pixels per module, with `WaveformCodec.Encode` for code `1`. `POST /scans` as the listener returned 200. Voice `34d1b8d5-4602-4099-b06d-9bafd9a3aab1`, page `83bd44cd-5895-4a31-853f-964c8679cd17`, `promptFollow` true, `resumePositionSeconds` 0. Engagement `user_page_relationships` has one row for that listener, `unlocked_at` `2026-11-12 10:33:19.78131+00`, `is_following` false.

`POST /voices/34d1b8d5-4602-4099-b06d-9bafd9a3aab1/playback` as that listener returned 200. `audioUrl` was `http://localhost:5080/audio/34d1b8d5-4602-4099-b06d-9bafd9a3aab1/playlist.m3u8` with `exp=1794480200` and a 64-character `sig`. Duration `1`, `expiresUnixSeconds` `1794480200`. That playback URL has no `waveformId`.

`POST /voices/34d1b8d5-4602-4099-b06d-9bafd9a3aab1/progress` used `playSessionId` `play-v-1794479587` for every tick. Each response was 200 with an empty body.

| Tick | Position sent | `completed` | `isSeek` | Stored position | `is_completed` | Session counted | `play_count` | Receipts |
| :--- | ---: | :--- | :--- | ---: | :--- | :--- | ---: | ---: |
| First | 5 | false | false | 5 | false | true | 1 | 1 |
| Same session | 8 | false | false | 8 | false | true | 1 | 1 |
| Smaller | 3 | false | false | 8 | false | true | 1 | 1 |
| Complete | 8 | true | false | 8 | true | true | 1 | 1 |
| Clear complete | 9 | false | false | 9 | true | true | 1 | 1 |

The receipt `idempotency_key` is `play-v-1794479587`, `created_at` `2026-11-12 10:33:20.353729+00`. Listening `last_played_at` is `2026-11-12 10:33:23.154868+00`. The first accepted report opened the session and counted one play. The later tick of the same id updated the position and did not count again. Position `3` without `isSeek` left the stored position at `8`. `completed: true` stayed true after `completed: false`, while position `9` was stored.

Stopping the Recognition process left its DCP executable `Finished`. Aspire did not start a replacement on its own. The same executable was removed and created again with its spec. DCP started it, the resource reached `Running` and `Healthy`, and the process listened on `http://localhost:23399`. Startup applied no new migrations. The same `WaveformRegistered` payload was then published again with `MessageId` `e20b6070-0fea-4b89-8c79-b0fcd242bee2`. At `2026-11-12 10:44:38.718Z` the restarted consumer ran the inbox existence check for that event id and returned without a write. `inbox_messages` still has one row for that id. `waveform_index` still has one row for code `1`, still `Active`, with the same `source_event_id`.

This page has already been scanned, so Phase T's owner read before any scan cannot use it.

- **X. Tests after the walk.** Done on 2026-11-12. `dotnet test Shenok.Back.slnx` passed: 687 passed, 0 failed, 0 skipped. The AppHost environment was not copied into the test hosts. The values are in the note below.
- **Y. Correct the older plans.** Done on 2026-11-12, after the green solution run. The status tables in [scope.md](scope.md), [plan.md](plan.md), [ContentPlan.md](ContentPlan.md), [EngagementPlan.md](EngagementPlan.md), [GatewayPlan.md](GatewayPlan.md), and [RecognitionPlan.md](RecognitionPlan.md) now match the code: the AppHost is present, the counter routes apply the ledger, and the RabbitMQ publisher exists.
- **Z. Backend exit.** Not marked. Remainings §7 is not true yet. Register and confirm have run through the Gateway on the later boots, but Phase M's own `POST /otp/request` step was not walked. Creator upload, waveform register, one scan unlock, a revoked miss, the signed playlist and segment, the first progress report, and the solution tests are recorded. An archived page was not scanned. Phase T's page read and Phase U's follow, second follow, and unfollow were not walked, so `SubscriberCount` has not been shown to move once and then stop at zero. Do not call the backend complete until those walks are recorded.

### Phase X and Phase Y, 2026-11-12

No service project changed. The running AppHost from the Phase V boot was left up. Its processes held locks on the Identity, Gateway, Recognition, and Engagement output directories, so the first `dotnet test Shenok.Back.slnx` could not copy those assemblies and stopped with MSB3027. The same command was run again with `--artifacts-path` under the temp directory. That run did not write into the locked bins.

`dotnet test Shenok.Back.slnx` then passed: 687 passed, 0 failed, 0 skipped. The test process environment had no `Messaging__`, `ConnectionStrings__`, `Gateway__`, `Playback__`, `InternalAuth__`, or `ContentCounters__` variables. The test projects do not reference the AppHost. Aspire hosting packages stay on `Shenok.Back.AppHost.csproj`. `appsettings.json` keeps `Messaging:Enabled` false. Content and Recognition API fixtures build their own in-memory configuration and do not call the infrastructure registration that opens a broker.

Identity's integration tests open `SHENOK_POSTGRES_ADMIN`, or `Host=localhost;Port=5432` when that variable is unset. They do not read the AppHost connection string. The AppHost Postgres for this boot is published on `127.0.0.1:56707`, so port 5432 was closed and those 14 tests failed on the first complete run (673 passed, 14 failed). A separate `postgres:18.3` container, `shenok-phase-x-postgres`, was started on `127.0.0.1:5432` with user `postgres` for that rerun only. It was not the AppHost database. The container was removed after the green run. Port 5432 was closed again.

The empty Recognition scaffold directories `Domain/Services` and `Infrastructure/Matching` were removed. `Class1.cs` was already gone, and the decoder already lives under `Imaging/`.

Phase Y updated the six older plans. It did not mark Phase M, Phase T, Phase U, or this exit done. The counter routes are `POST /internal/pages/{pageId}/subscribers` and `POST /internal/voices/{voiceId}/plays`. HTTP 501 remains only for `CounterUpdateDeferredException`. Production Engagement registers `HttpContentCounters`. `NoOpContentCounters` stays in the tree and is not the production registration. The Gateway decoder is selected by `Gateway:RecognitionBaseUrl`, not by a `Recognition:Mode` key.

### Rules that stay in force

- Service projects do not reference Aspire and do not call `AddServiceDiscovery`.
- `appsettings.json` keeps `Messaging:Enabled` false. The AppHost supplies `true` as an environment variable.
- Playback URLs stay `http://localhost:5080`. A non-loopback `http` origin fails Content startup.
- Identity still migrates on every start and does not read `Database:MigrateOnStartup`. Leave that path as it is.
- A failed Content reachability check keeps the Dockerfile and falls back to `AddProject` for the local profile, as §4 already says. That fallback is not needed on the 2026-11-11 boot.
