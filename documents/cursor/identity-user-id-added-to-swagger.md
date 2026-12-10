# OTP request user status issue
_Exported on 11/9/2026 at 12:29:03 GMT+3:30 from Cursor (3.29.9)_

---

**User**

in the @Shenok.Back/src/Services/Identity/ we have a problem. We have a user who has registered and is verified. Currently, when we send an OTP request for that same user's phone number with the purpose set to 'register', an OTP code is sent. However, it should instead throw an exception indicating that the user is already registered—since OTP requests should only be permitted for users with a 'pending' status (or, for example, allowed 2 minutes after the initial request). Does this logic make sense? And how can this issue be resolved?

---

**Cursor**

The registration OTP path should reject a phone that already belongs to a verified user. I’ll trace how Identity handles OTP requests for the `register` purpose and where the user status is checked.

Yes. A `register` OTP is a verification resend for an account that has not finished signup. A verified phone should get the same "already registered" conflict that registration already returns, and the client should use login.

## Why a code is sent today

`RequestOtpUseCase` only checks status for login. A `register` request goes straight to `OtpIssuer`:

```33:40:Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Application/Auth/UseCases/RequestOtp/RequestOtp.cs
var purpose = request.Purpose == "login" ? OtpPurpose.Login : OtpPurpose.Register;
if (purpose == OtpPurpose.Login && user.VerificationStatus != VerificationStatus.Verified)
    throw new ForbiddenException("An unverified account cannot request a login code.");

var channel = OtpRouting.ResolveChannel(request.Email, request.PhoneNumber);
var pending = await otpIssuer.StageAsync(user, purpose, cancellationToken, channel);
```

`OtpIssuer.StageAsync` skips `MarkVerificationPending()` once the user is verified, then still creates and sends a challenge:

```24:29:Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Application/Auth/OtpIssuer.cs
if (user.VerificationStatus != VerificationStatus.Verified)
    user.MarkVerificationPending();

var pending = new List<PendingOtp>();
if ((channel is null or OtpChannel.Phone) && user.PhoneNumber is not null)
    pending.Add(await StageOneAsync(user, purpose, OtpChannel.Phone, user.PhoneNumber.Value, cancellationToken));
```

`MarkVerificationPending()` would throw `UserAlreadyVerifiedException` for a verified user, but that branch never runs for them. The status check there only protects the domain transition. It does not decide whether an OTP may be issued.

The normal lifecycle is:

1. `User.Register` creates the account as `Unverified`.
2. Registration immediately calls `OtpIssuer.StageAsync`, which moves it to `Pending` and sends the first code. The code lives for 2 minutes (`OtpCodeFactory.Lifetime`).
3. `ConfirmOtp` with purpose `register` calls `User.Verify()`, which moves it to `Verified`.
4. After that, login OTP is the allowed path. Another `register` OTP is not.

## Where the rule belongs

Put it in `RequestOtpUseCase`, and only for `OtpPurpose.Register`. `OtpIssuer` is also used by registration (first code, user still `Unverified`) and by login (verified user must still receive a code). A blanket "only `Pending`" check inside `StageAsync` would block both of those.

Suggested rule:

| Status | `purpose = register` | `purpose = login` |
|---|---|---|
| `Unverified` | Allow. `StageAsync` already moves the user to `Pending`. This state is not what a successful registration persists, but it is a valid recovery if the first code was never staged. | Already rejected. |
| `Pending` | Allow a resend. This is the user who registered and has not confirmed. | Already rejected. |
| `Verified` | Throw. The phone or email is already registered. | Allow. This is passwordless login. |

`Unverified` should stay allowed. If you reject it, that account cannot finish verification, and `RegisterUser` will also refuse the same phone with "Phone number is already registered."

Throw `Shenok.Back.Application.Abstractions.Exceptions.ConflictException`, the same type `RegisterUser` uses. The middleware maps it to HTTP 409. Reuse the existing messages so the client can handle both endpoints the same way: "Phone number is already registered." or "Email is already registered."

`UserAlreadyVerifiedException` is the wrong signal here. Its message includes the user id, and domain exceptions are mapped to HTTP 400.

```csharp
if (purpose == OtpPurpose.Register && user.VerificationStatus == VerificationStatus.Verified)
{
    var message = string.IsNullOrWhiteSpace(request.PhoneNumber)
        ? "Email is already registered."
        : "Phone number is already registered.";
    throw new ConflictException(message);
}
```

`RequestOtp.cs` already imports `Shenok.Back.Application.Abstractions.Exceptions`, so this resolves to the exception the middleware knows. There is a second `ConflictException` under `IdentityService.Application.Common.Exceptions`. That one is not mapped and would become a 500. Do not use it.

A matching guard in `ConfirmOtpUseCase` is worth adding: if purpose is `register` and the user is already `Verified`, throw the same conflict before matching the code. Today a valid register code on a verified user still issues a session, because `Verify()` is skipped and `TokenIssuer` still runs.

## The 2-minute part

Treat that as a resend cooldown for a `Pending` user, using the lifetime you already have.

- A live register challenge (`GetActiveAsync` finds one whose `ExpiresAt` is still in the future) means the previous code is inside its 2-minute window. Throw a conflict such as "A verification code was already sent."
- Once that challenge is expired or consumed and the user is still `Pending`, issue a new code. Otherwise the account is stuck: the phone is taken, so they cannot register again, and they can never receive another code.
- Registration's first send does not need this check. There is no previous challenge, and that path does not go through `RequestOtpUseCase`.

`GetActiveAsync` is enough for the cooldown. It already returns the newest unconsumed, unexpired challenge for that user, purpose, and destination. No schema change is required. `OtpChallenge` has no `IssuedAt`; `ExpiresAt` is `issuedAt + 2 minutes`.

Apply the cooldown only on the resend path in `RequestOtpUseCase`, after the verified check and before `StageAsync`. Login resend limiting is a separate decision.

---

**User**

Ok. do changes to correct that. give me the detailed result after that

---

**Cursor**

The register OTP path should reject a verified account and refuse a resend while a code is still active. I’ll apply that in the request and confirm use cases, then build and test it.

The check belongs in the OTP use cases: a verified account is already registered, and a pending account can get another register code only after the current one expires. I’ll add that guard and cover it with the identity API tests.

A verified account can no longer receive or confirm a register code. A pending account can request another register code only after the current one has expired.

## What happens now

`POST /otp/request` and `POST /otp/confirm` with `purpose = register` follow the account status:

| Status | Register OTP | Login OTP |
|---|---|---|
| `Unverified` | Allowed. The issuer moves the account to `Pending` and sends the code. | `403` — unchanged. |
| `Pending`, and a register code is still active | `409` — "A verification code was already sent." | `403` — unchanged. |
| `Pending`, and the previous code has expired or been consumed | A new code is sent. The code lifetime is still 2 minutes. | `403` — unchanged. |
| `Verified` | `409` — "Phone number is already registered." or "Email is already registered." | Allowed. This is passwordless login. |

The `409` body is the existing problem-details shape. The message matches registration, so the client can treat a duplicate signup and a register OTP for a finished account the same way.

Confirming a register code for a verified account returns that same `409` before the code is checked. A leftover register code cannot open a session.

## Why it is in the use cases

`OtpIssuer` is shared. Registration calls it for the first code, while the user is still `Unverified`, and login calls it for a verified user. The new rule is only in `RequestOtpUseCase` and `ConfirmOtpUseCase`, and only for `OtpPurpose.Register`.

The resend check uses `GetActiveAsync`. An active challenge is unconsumed, under the attempt limit, and not past `ExpiresAt`. That expiry is already `issuedAt + 2 minutes`, so no schema change was required. Registration's first send does not go through this check.

## Files

- `Shenok.Back.IdentityService.Application/Auth/UseCases/RequestOtp/RequestOtp.cs` — verified conflict, then the active-code conflict.
- `Shenok.Back.IdentityService.Application/Auth/UseCases/ConfirmOtp/ConfirmOtp.cs` — verified register confirmation returns the same conflict, then a pending account is verified.
- `tests/Identity/Shenok.Back.IdentityService.IntegrationTests/IdentityApiTests.cs` — the three cases below.

## Verification

`dotnet test` on `Shenok.Back.IdentityService.IntegrationTests` finished with exit code 0: **15 passed, 0 failed, 0 skipped**, in 18 seconds. The build of the Identity API succeeded. The new cases are:

- A pending phone gets `409` "A verification code was already sent." A request after that challenge is expired returns `200`, and the new code verifies the account.
- A verified phone gets `409` "Phone number is already registered." on both request and confirm. A login OTP for that phone still returns `200`.
- A verified email gets `409` "Email is already registered."

The project has no Slopwatch tool installed, so that check was not run. I reviewed the diff for skipped tests, suppressed warnings, and swallowed exceptions. The Identity test project still reports the existing `CS8604` nullable-client warnings; the new tests follow that same pattern.

---

**User**

the caller id is missing error when I call /users/me on patch and get methods. is that natural?

---

**Cursor**

A missing caller id on `/users/me` means the request never identified who is calling. I’ll trace how GET and PATCH resolve that id and when they reject the call.

Yes. `GET /users/me` and `PATCH /users/me` return `401` with detail `The caller id is missing.` whenever the request has no usable `X-User-Id`. Identity does not take the user id from the bearer token or from the body.

Both actions call `caller.GetRequired()` before loading or updating the profile:

```24:34:Shenok.Back/src/Services/Identity/Shenok.Back.IdentityService.Api/Controllers/UsersController.cs
[HttpGet("/users/me")]
public Task<UserProfileResponse> Me(CancellationToken cancellationToken) =>
    getMyProfile.ExecuteAsync(new GetMyProfileRequest(caller.GetRequired().UserId), cancellationToken);

[HttpPatch("/users/me")]
public Task<UserProfileResponse> Update(UpdateProfileBody body, CancellationToken cancellationToken)
{
    var userId = caller.GetRequired().UserId;
```

`GetRequired()` accepts only the `X-User-Id` header, and only when it parses as a non-empty GUID:

```17:21:Shenok.Back/src/Shared/Shenok.Back.Api.Shared/Security/CallerContextAccessor.cs
if (!context.Request.Headers.TryGetValue(InternalCaller.UserIdHeader, out var userHeader)
    || !Guid.TryParse(userHeader, out var userId)
    || userId == Guid.Empty)
{
    throw new Shenok.Back.Application.Abstractions.Exceptions.UnauthorizedException("The caller id is missing.");
}
```

`X-User-Id` is `InternalCaller.UserIdHeader`. A missing header, a blank value, a non-GUID, and `00000000-0000-0000-0000-000000000000` all produce this same `401`. An `Authorization: Bearer` access token does not satisfy it. Identity never reads that token on these routes.

You already got past the other gate. A missing `X-Internal-Key` is a different `401`: `The internal API key is missing.`

Calling Identity directly, the profile request needs both headers:

- `X-Internal-Key` — the configured internal API key
- `X-User-Id` — that user's GUID, the same value stored as `sub` in the access token

The intended public path is the Gateway. It is supposed to require a verified access token and copy `sub` into `X-User-Id` before it calls Identity. That proxy for `GET /users/me`, `PATCH /users/me`, and `POST /users/me/password` is still open as item 4.7 in `GatewayPlan.md`, so a call that only carries the bearer token never receives a caller id. `POST /users/me/password` uses the same accessor and fails the same way. `GET /users/{username}` does not; it looks the profile up by username.

---

**User**

how can I test this methods on swagger and dont catch this error?

---

**Cursor**

Swagger will hit the same caller check unless those headers are sent with the request. I’ll look at how Identity’s Swagger UI is set up so you can pass them there.

The Authorize button on Identity Swagger only sends `X-Internal-Key`. `GET /users/me` and `PATCH /users/me` also require `X-User-Id`, and that header is not on the Swagger page, so Try it out will keep returning `The caller id is missing.`

Content Swagger already has a second Authorize field for `X-User-Id`. Identity Swagger does not. There is no place in the current Identity UI to type the caller id.

## What the call needs

Run Identity with the Development profile (`http://localhost:5203/swagger`). Then each profile call needs both headers:

| Header | Value |
|---|---|
| `X-Internal-Key` | `dev-internal-key` |
| `X-User-Id` | the `userId` from `POST /register` |

`POST /register` returns that id directly:

```json
{ "userId": "…", "username": "…", "verificationStatus": "Pending" }
```

The account does not have to be verified. These two routes load the user by that GUID. Roles are not required. A wrong GUID gets past this error and returns `404` with `User was not found.`

For `PATCH /users/me`, the body still needs `username` and `displayName`.

## How to do it from Swagger

Add the same kind of security scheme Content already uses, in `IdentitySwagger.cs`, then restart the API:

```csharp
options.AddSecurityDefinition("UserId", new OpenApiSecurityScheme
{
    Name = InternalCaller.UserIdHeader,
    Type = SecuritySchemeType.ApiKey,
    In = ParameterLocation.Header,
    Description = "Caller id. Required for /users/me."
});

options.AddSecurityRequirement(document => new OpenApiSecurityRequirement
{
    [new OpenApiSecuritySchemeReference("InternalKey", document)] = [],
    [new OpenApiSecuritySchemeReference("UserId", document)] = []
});
```

After that, open Authorize and fill in both values:

1. `InternalKey` = `dev-internal-key`
2. `UserId` = the GUID from register

Then Try it out on `GET /users/me` or `PATCH /users/me`. Swagger will send both headers.

Until that scheme exists, Try it out cannot attach a caller id. A request from the same machine can:

```http
GET http://localhost:5203/users/me
X-Internal-Key: dev-internal-key
X-User-Id: <userId from POST /register>
```

I can add that Authorize field if you switch to Agent mode.

---

**User**

add plz

---

**Cursor**

Identity Swagger only offers the internal key, so I’ll add an Authorize field for `X-User-Id` the same way Content already does.

The Identity API is already running and has its build output locked, so I’ll compile and test into a separate folder. That still checks the Swagger change, and the running process needs a restart before the new Authorize field shows up.

Identity Swagger now has an Authorize field for `X-User-Id`. Restart the Identity API before you refresh the page — the process that is already running is still the old build.

Then, on `http://localhost:5203/swagger`:

1. Call `POST /register` and copy `userId` from the response.
2. Click **Authorize**.
3. Set `InternalKey` to `dev-internal-key`.
4. Set `UserId` to that GUID.
5. Try `GET /users/me` or `PATCH /users/me`.

Swagger sends both headers on every request. `PATCH` still needs `username` and `displayName` in the body. The account does not have to be verified.

The document check passed: `Swagger_documents_the_caller_id_header` — 1 passed, 0 failed.

