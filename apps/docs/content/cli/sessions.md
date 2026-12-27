---
title: "Session files"
order: 6
description: "Location, JSON format, permissions, validation, organization handling, and resetting of the CLI session file."
---

# Session files

## Location

The CLI uses one session file per data home:

```text
<HARNESYS_HOME>/session.json
```

`HARNESYS_HOME` comes from the environment variable (trimmed, resolved with `path.resolve`), defaulting to `~/.harnesys`. The host uses the same resolution rule for its home; `host doctor` reads `session.json` from that location. The CLI creates the home directory recursively when writing a session.

Related files used by host commands live in the same home:

| Path | Written by | Purpose |
| --- | --- | --- |
| `config.json` | Host (`MachineConfigAdapter`) | Host identity `{ host: { id, name, listen, token, publicOrigin? } }`; determines the local origin used by host commands |
| `machine.json` | Host | Registered organizations, their `relay`/`worker` role, and `activeOrgId` |
| `nodes/<orgId>.json` | Host during enrollment/retarget | Worker identity (node id/name, role, relay URL, token, ticket key), mode `0600` |
| `session.json` | CLI `login` / refresh | Relay session used as the bearer token for host commands |

## Format

```json
{
  "relayUrl": "https://relay.example.com",
  "accessToken": "eyJ…",
  "accessExpiresAt": "2026-12-27T18:00:00.000Z",
  "refreshToken": "opaque-refresh-token"
}
```

The file is written with `JSON.stringify(session, null, 2)` plus a trailing newline, created with mode `0600` and then `chmod`ed to `0600` to defeat a permissive umask. `readSession` treats the session as absent (returns `undefined`) when the file is missing, unreadable, invalid JSON, or any of the four fields is not a string. A malformed file therefore produces the same `no session — run: harnesys login <relayUrl>` error as a missing one.

`refreshToken` is extracted from the relay's `Set-Cookie` response header `harnesys.refresh`. On access-token rotation (`POST /api/session/refresh`), the CLI updates `accessToken` and `accessExpiresAt`, replaces `refreshToken` only if the refresh response sets a new `harnesys.refresh` cookie, and rewrites the file with mode `0600`. `deleteSession` removes the file when it exists; it does not touch other files.

## Multiple organizations

The CLI stores one relay session per `HARNESYS_HOME`; there is no per-organization session profile. Organization scoping is per request:

- Fleet commands take `--org <orgId>` and send it either as the `x-org-id` header (`host invite`, `host promote` start) or in the JSON body (`host enroll`, `host promote --accept`, `host retarget`).
- A machine can hold several organizations as a relay (each has `orgs/<orgId>/org.db`) and enrolled worker identities for several organizations (`nodes/<orgId>.json`). `machine.json` lists them and tracks `activeOrgId`.
- `host doctor` iterates every `machine.json` entry and checks relay databases/data directories or worker identity files per organization.

To work with a different organization, pass its org id to the command; to switch the relay the session is issued by, run `harnesys login <relayUrl>` again (overwrites `session.json`) or retarget a worker organization.

## Resetting

- **Remove the CLI session:** delete `<HARNESYS_HOME>/session.json`, or run `harnesys login <relayUrl>` to overwrite it. There is no `logout` command. A failed refresh rotation also deletes the file automatically.
- **Re-pair a worker organization:** re-enroll with a fresh invite from the relay; the local host rewrites `nodes/<orgId>.json` and updates `machine.json`. `host doctor` reports a worker org as missing when its identity file is absent.
- **Fix permissions:** files must be `0600`. `host doctor` warns `<path> permissions are not 0600` for `config.json`, `machine.json`, `session.json`, and every `nodes/*.json`. Use `chmod 600 <path>`.
- **Switch local host origin:** edit `host.publicOrigin` or `host.listen` in `config.json` (or remove `publicOrigin` to use `listen`); the default fallback when `config.json` is absent or unreadable is `http://127.0.0.1:47474`.

Check the current state without changing it:

```sh
harnesys host doctor
```
