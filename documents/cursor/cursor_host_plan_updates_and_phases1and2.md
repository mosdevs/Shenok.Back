# Host plan updates and phases
_Exported on 11/10/2026 at 14:54:00 GMT+3:30 from Cursor (3.29.15)_

---

**User**

look at the @HostPlan.md file and do phase 1 and 2 with following this rules : @.cursor/rules/corerules.mdc  and @.cursor/rules/doingphases.mdc . use installed dotnet-skills (automatic choose best subskills depending on what work you do) for better, cleaner, safer code. you can use graphify to reduce token ussage. finally give ne detailed info about changes and update  @HostPlan.md  file with marking done jobs.

---

**Cursor**

I'll start with Phase 1 and Phase 2 only: read the host plan and the engineering rules, then investigate the current code before proposing anything.

The plan is an Aspire AppHost that is not in the tree yet. I’ll verify its claims against the services and the Aspire skills before marking anything done.

The plan and the Aspire skills disagree on ServiceDefaults. I’ll check the services’ real configuration and health checks before treating either as correct.

Graphify’s health query missed the host files, and the index is about an hour old. I’ll read the startup and settings code directly and check the AppHost path the plan assumes.

The source check found two plan errors that would break the image build, and several Development settings that would boot the stack against the wrong ports. I’ll record that in `HostPlan.md` and leave the implementation sections open.

Phase 1 and Phase 2 are done. The AppHost is still not in the tree. `HostPlan.md` now records what the source actually does, and sections 2–7 stay open.

No service project, Dockerfile, or solution file was created. Nothing was built or tested, because this pass does not change code.

## What the source already does

The five APIs bind ordinary configuration. There is no Aspire reference and no `AddServiceDiscovery` call. `Shenok.Back.slnx` has no AppHost. SDK `10.0.402` has the `aspire-apphost` template, defaulting to `net10.0`. The Aspire CLI on this machine is `13.6.4`.

| Resource | Key the code reads | Startup rule |
| :--- | :--- | :--- |
| Postgres | `ConnectionStrings:identity`, `content`, `engagement`, `recognition` | Missing value throws before the host listens. `UseNpgsql` takes a keyword string (`Host=...;Database=...`). |
| Azurite | `ConnectionStrings:blobs` on Content | Passed straight to `BlobServiceClient`. `BlobStorage:ContainerName` stays `content`. The container is created on first upload. |
| RabbitMQ | `ConnectionStrings:rabbitmq` on Content and Recognition | Both do `new Uri(connectionString)`, so the value has to be an absolute `amqp://` URI. The publisher and the inbox register only when `Messaging:Enabled` is true. |
| Playback | `Playback:GatewayBaseUrl`, `Playback:SigningKey` | Absolute `http` or `https`, no user info, query, or fragment. Plain `http` has to be loopback. The key is at least 32 characters with no surrounding whitespace. |
| Gateway downstream | `Gateway:IdentityBaseUrl`, `ContentBaseUrl`, `EngagementBaseUrl`, `RecognitionBaseUrl` | The same URL shape. A set recognition URL selects `HttpScanDecoder`. |
| Internal key | `InternalAuth:ApiKey` | Content, Engagement, Recognition, and the Gateway throw `InternalAuth:ApiKey is required.` before they listen. Identity checks the key in `InternalApiKeyMiddleware` on a request. |

`/health` and `/ready` already skip the internal key. Engagement and Recognition already split those routes on the tag `ready`. Identity and Content still map only `/health`, and that map includes the database check. Content has no broker check. Recognition adds `waveform-broker` only when messaging is enabled.

FFmpeg `9.0.2` is on `PATH`. `FfmpegAudioPackager` defaults to `ffmpeg` and `ffprobe`, and it writes under the temp directory. The `docker` command is not on `PATH`.

## Corrections written into the plan

1. **Image context is `../../..`.** From `src/AppHost/Shenok.Back.AppHost`, `../..` is `src`. The Dockerfile publishes `src/Services/Content/...`, which exists from the `Shenok.Back` root.
2. **The publish `RUN` continues with `\`, not `^`.** The `^` character does not continue a Dockerfile instruction, so the image would fail to parse.
3. **No ServiceDefaults project.** The installed `aspire-servicedefaults` template calls `AddServiceDiscovery`. This solution keeps Aspire hosting packages in the AppHost and leaves the five APIs on the packages they have. There is no `Directory.Packages.props`, so `aspire add` should write versions onto the AppHost only. `dotnet new` should pass `-f net10.0`.
4. **Development JSON is live under the AppHost.** `ASPNETCORE_ENVIRONMENT=Development` loads those files, and a missing environment variable keeps the file's value. The Gateway file points at ports `5203`, `5117`, and `5217` and sets `AllowFixtureDecoder` true. Engagement's file points `ContentCounters:BaseUrl` at `http://localhost:5117`, which passes validation and then calls the wrong port. Content's blob string is `UseDevelopmentStorage=true`. Messaging stays false unless the AppHost sets it.
5. **Content in a container must not receive a loopback connection string.** Aspire resolves `WithReference` per consumer: a process gets `localhost` and the published port, a container gets the dependency's network host and container port. The first boot has to read Content's blob and RabbitMQ values. A loopback host, or a Gateway that cannot reach the container, keeps the Dockerfile and runs Content with `AddProject`. FFmpeg is already on this machine, so that fallback can package audio. The container boot waits until Docker is available.
6. **The health split is the only service-code change.** Tag the Identity and Content database checks `ready`, and copy Engagement's two predicates. `EngagementHost.Map` is internal to that assembly. Content `PipelineTests` only requires HTTP 200 and a body containing `Healthy`, including a call with the wrong key. A `/health` filter that matches nothing stays Healthy.
7. **Playback stays `http://localhost:5080`.** A non-loopback `http` URL stops Content before it listens. The signature covers the path, not the host. A phone that is not this machine cannot open `localhost`. This host does not loosen that rule.

`dotnet sln add` may drop the project at the solution root. If it does, move it under `/src/AppHost/` so it matches the other folders in `Shenok.Back.slnx`.

## Skills

`aspire-configuration` matches this host: the AppHost emits explicit environment variables, and the services keep binding `IConfiguration`. `aspire-service-defaults` does not apply here, because it would add service discovery to the APIs. `project-structure` confirms this repo is an `.slnx` solution without central package management, so the host should not introduce `Directory.Packages.props`. `docker-build-strategies` is why the continuation character and the context path changed. The single `COPY . .` stays, because this repo has many project files and no central package list to restore ahead of the source. `microsoft-extensions-configuration` is already how these hosts fail at startup. This change does not add a second options layer.

Graphify's index for `mosdevs/Shenok.Back` is commit `a840432`. Its health query returned tests rather than the host files, so the startup paths were read from source after that.

## Files

| File | Change |
| :--- | :--- |
| `HostPlan.md` | Phase 1 and Phase 2 marked done. Sections 2–7 left not started. Context path, Dockerfile continuation, secret rule, checkpoint, health split, and exit checks corrected. |

No other file was created, modified, or deleted.

## Still open

Sections 2–7: the AppHost project, user secrets, the Content Dockerfile, `Program.cs`, the Identity and Content `/ready` split, and the exit checks. Section 8, Flows A–F and the older plan documents, stays out of the host change.

The boot in section 7 cannot pass on this machine until `docker` is available. Until then the planned Content path is `AddProject`, with the Dockerfile kept in the tree.

