---
title: "login"
order: 2
description: "Authenticating the CLI against a relay, stored session fields, refresh behavior, and relay switching."
---

# login

## Syntax

```text
harnesys login <relayUrl>
```

`relayUrl` is required and must start with `http://` or `https://`; trailing slashes are stripped before use. Missing or invalid URLs fail before any prompt with:

```text
harnesys: login requires a relayUrl starting with http:// or https://, got "<value>"
```

The CLI prompts interactively:

1. `login: ` — trimmed; empty input fails with `login must not be empty`.
2. `password: ` — empty input fails with `password must not be empty`. On a TTY the password is read in raw mode with no echo; Backspace deletes a character, Ctrl+C exits `1`. On non-TTY stdin it is read as a normal line.

It then sends:

```http
POST <relayUrl>/api/session/login
Content-Type: application/json

{ "login": "<login>", "password": "<password>" }
```

with a 10-second timeout. When the account has two-factor authentication, the response is `{ twoFactorRequired: true, challengeToken, challengeExpiresAt }` and the CLI prompts `authenticator code: ` (a 6-digit authenticator code or an 8-digit backup code), then `POST <relayUrl>/api/session/2fa/verify`. A connection failure or timeout prints `harnesys: relay is not reachable at <relayUrl>` and exits `1`. Non-2xx responses go through the HTTP error formatter: a JSON body with `errorCode` and `message` becomes `harnesys: login failed: <errorCode> — <message>` (with only `errorCode` it prints that code alone); a non-JSON body becomes `harnesys: login failed: HTTP <status> <first 160 chars>`. The host returns codes such as `INVALID_CREDENTIALS`, `ACCOUNT_LOCKED`, and `LOGIN_RATE_LIMITED`; lockout after repeated failures is described in [Accounts](/security/accounts/).

On success the response must contain string `accessToken` and `accessExpiresAt` fields (otherwise `harnesys: unexpected login response`), and the `Set-Cookie` headers must include a non-empty `harnesys.refresh` cookie (otherwise `harnesys: relay did not send the refresh cookie`). The CLI writes the session and prints:

```text
logged in as <login> at <relayUrl>
session saved to <HARNESYS_HOME>/session.json (access expires at <accessExpiresAt>)
```

## Session storage

The session file is `<HARNESYS_HOME>/session.json` with mode `0600`; the directory is created recursively if absent. `HARNESYS_HOME` defaults to `~/.harnesys`; a relative value is resolved against the working directory. The JSON shape is:

```json
{
  "relayUrl": "https://relay.example.com",
  "accessToken": "…",
  "accessExpiresAt": "2026-12-27T18:00:00.000Z",
  "refreshToken": "…"
}
```

`login` overwrites any existing session file. Only one relay session exists per `HARNESYS_HOME`; there is no multi-profile selector. Host commands accept `--org <orgId>` per invocation and read worker identities from `<HARNESYS_HOME>/nodes/<orgId>.json` instead of storing per-organization sessions. See [Session files](/cli/sessions/) for the exact reading rules, permission checks, and resetting.

When a host command receives HTTP `401`, the CLI calls `POST <relayUrl>/api/session/refresh` with header `cookie: harnesys.refresh=<refreshToken>` and a 10-second timeout. If rotation succeeds, the CLI writes the rotated `accessToken`, `accessExpiresAt`, and (when the response sets it) rotated refresh token back to `session.json` and retries the request once. If rotation fails, it deletes `session.json` and exits with `harnesys: session refresh failed — run: harnesys login <relayUrl>`. If the relay is unreachable during refresh it exits with `relay is not reachable at <url>` without deleting the session.

## Switching relays

Run `harnesys login <newRelayUrl>` with the new relay URL. The old `session.json` is replaced, so subsequent host commands use the new access token. If the local host has a stored `config.json` with `host.publicOrigin`, host commands still send requests to that local origin; `login` itself always sends to the URL argument. To point an enrolled worker organization at a different relay, use [host retarget](/cli/host-cli/#host-retarget) instead of re-login.

## Troubleshooting

| Message | Cause |
| --- | --- |
| `login requires a relayUrl starting with http:// or https://` | Missing or malformed URL argument |
| `relay is not reachable at <url>` | DNS, connection, TLS failure, or 10-second timeout during login/refresh |
| `login failed: INVALID_CREDENTIALS — Login or password is incorrect` | Wrong login or password |
| `login failed: ACCOUNT_LOCKED — Too many failed logins; try again later` | Account lockout; details include `retryAfterSec` in the API response, not the CLI line |
| `relay did not send the refresh cookie` | Relay/proxy stripped the `harnesys.refresh` cookie, or the host is not a relay session endpoint |
| `unexpected login response` | Response JSON lacked string `accessToken` / `accessExpiresAt` |
| `authenticator code must not be empty` | Two-factor prompt was left blank |
| `login failed: TWO_FACTOR_INVALID` | Wrong authenticator or backup code |
| `login failed: TWO_FACTOR_CHALLENGE_EXPIRED` | Challenge expired or too many wrong codes; run login again |
| `unexpected refresh response` | Refresh response JSON lacked string `accessToken` / `accessExpiresAt`; session file kept |
| `session refresh failed — run: harnesys login <relayUrl>` | Refresh token expired, revoked, or replayed; session file was removed |
| `no session — run: harnesys login <relayUrl>` | A `host` command ran without a readable `session.json` |

Verify a stored session with `harnesys host doctor`, which checks the session file permission (`0600`) and calls `<relayUrl>/api/health` with the bearer token; a `401` is reported as `relay rejected the session at <url> — run: harnesys login`.
