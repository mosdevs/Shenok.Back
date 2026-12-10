# Phase L completion details
_Exported on 11/11/2026 at 14:32:01 GMT+3:30 from Cursor (3.29.15)_

---

**User**

including @HostPlan.md and @c:\Users\Rivas\.cursor\plans\host_completion_phases_54cf3f43.plan.md  , do phase L completely with following this rules: 1: @.cursor/rules/corerules.mdc 2: @.cursor/rules/doingphases.mdc  . use graphify when you need to understand current state of the whole application context. finally give me detailed info about phase L completing result and what are changes.

---

**Cursor**

I'll complete Phase L from the host plan and the phase plan, starting by reading both documents and the engineering rules so the work stays inside the existing architecture.

Phase L is a boot-and-record check: start the AppHost with Docker, capture the proxy URLs, and confirm Gateway and Engagement are not using the Development-file ports. I’ll inspect the host wiring and whether anything is already running before I start it.

Docker is up and the host ports are free. Phase L only boots the existing AppHost and records the proxy URLs, so I’m starting that host next and will read the live endpoints once the resources are healthy.

The host is up and the proxy URLs are in the live environment. I’ll record that boot in the plan so phases M–Z keep using this same process.

Phase L passed. The AppHost is still running from this boot, and the proxy URLs below belong to that process.

## Recorded URLs

Dashboard: `https://localhost:17250`  
Login for this process: `https://localhost:17250/login?t=829dac4e552b814b2793521552480ff3`

Docker Engine 29.9.3. Aspire CLI 13.6.4, AppHost packages 13.6.0. `aspire describe` reported every resource Running and Healthy. Content is a container.

| Resource | Proxy URL |
| :--- | :--- |
| Gateway (fixed public port) | `http://localhost:5080` |
| `identity-api` | `http://localhost:63533` |
| `content-api` | `http://localhost:63532` |
| `engagement-api` | `http://localhost:63535` |
| `recognition-api` | `http://localhost:63534` |

## Gateway and Engagement environment

These values were read from the running resources. The Development files were left as they are.

| Key | Running value | Development file |
| :--- | :--- | :--- |
| `Gateway__IdentityBaseUrl` | `http://localhost:63533` | `http://localhost:5203` |
| `Gateway__ContentBaseUrl` | `http://localhost:63532` | `http://localhost:5117` |
| `Gateway__EngagementBaseUrl` | `http://localhost:63535` | `http://localhost:5217` |
| `Gateway__RecognitionBaseUrl` | `http://localhost:63534` | empty |
| `Gateway__AllowFixtureDecoder` | `false` | `true` |
| `Playback__GatewayBaseUrl` | `http://localhost:5080` | `http://127.0.0.1:5080` |
| Engagement `ContentCounters__BaseUrl` | `http://localhost:63532` | `http://localhost:5117` |

Engagement’s counter URL is the Content proxy, the same value as `Gateway__ContentBaseUrl`. Ports `5203`, `5117`, `5217`, and `5000` were not listening.

`GET /health` on the Gateway returned 200 `Healthy`. `GET /health` and `GET /ready` on all four proxy URLs returned 200 `Healthy`. Content’s blob host is `storage.dev.internal`. Content’s RabbitMQ URI is absolute `amqp` at `rabbitmq.dev.internal`. Recognition’s RabbitMQ URI is absolute `amqp` at `localhost`. `Messaging__Enabled=true` on Content and Recognition, so Recognition’s ready-tagged `waveform-broker` check is registered and the 200 means it passed.

## What changed

No service project, Dockerfile, secret, or `/ready` map was changed. `AppHost.cs` was left as it is.

`HostPlan.md` now records Phase L: the status table, the A–L diagram, and the URL note under section 8. Phases M–Z stay open. That file sits in the workspace root, which is not the `Shenok.Back` git repository.

The `Shenok.Back` working tree shows only the already-tracked Content `obj` files rewritten by this launch build. Those are the build artifacts the plan already calls out. They are not part of Phase L.

## Verification and limits

The launch build completed and the host is running. The log shows the existing NU1902 MessagePack warning and the Six Labors license warning on Recognition. I did not run `dotnet test Shenok.Back.slnx`. That run is Phase X.

Graphify’s index of `mosdevs/Shenok.Back` at `feb4fb2` contains the AppHost project. A wiring query returned Gateway URL normalization in `GatewaySettings`, so the endpoint wiring was confirmed from the current `AppHost.cs` on disk.

These proxy ports die with this process. Phases M–W have to use this same boot. A new `dotnet run` allocates new ports.

