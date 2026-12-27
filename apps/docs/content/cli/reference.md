---
title: "Command reference"
order: 7
description: "Complete syntax, flags, defaults, endpoints, and exit behavior for every harnesys CLI command."
---

# Command reference

## Global flags

The CLI has no global options other than these top-level forms:

| Invocation | Behavior |
| --- | --- |
| `harnesys`, `harnesys help`, `harnesys --help`, `harnesys -h` | Print usage block and exit `0` |
| `harnesys --version`, `harnesys -V`, `harnesys version` | Print CLI version (from `apps/cli/package.json`) and exit `0` |
| `harnesys <unknown>` / `harnesys owner <other>` / `harnesys host <other>` | Print `unknown command: <detail>` plus usage to stderr; exit `1` |

Environment variables read by the CLI:

| Variable | Used by | Default |
| --- | --- | --- |
| `HARNESYS_HOME` | session file, host origin, doctor | `~/.harnesys` |
| `HARNESYS_REPO` | `update` when `--repo` omitted | `harnesys/harnesys` |
| `HARNESYS_BIN_DIR` | `update` | `dirname(process.execPath)` when compiled |

## login

```text
harnesys login <relayUrl>
```

Prompts `login: ` and `password: `; requires `relayUrl` matching `^https?://`, trailing slashes stripped. Calls `POST <relayUrl>/api/session/login` with `{ login, password }`, 10 s timeout; expects `accessToken`, `accessExpiresAt`, and `harnesys.refresh` cookie. Writes `<HARNESYS_HOME>/session.json` (`0600`). See [login](/cli/login/).

## owner init

```text
harnesys owner init
```

Prompts `login: `, `name: `, `password: `. Calls `POST <localOrigin>/api/session/owner/init` with `{ login, name, password }`, 10 s timeout; HTTP 409 means `owner already exists`. No session file is written. See [owner init](/cli/owner/).

## host *

All host commands except `doctor` require `session.json` and rotate it on `401` via `POST <relayUrl>/api/session/refresh`. `<localOrigin>` resolves from `config.json` `host.publicOrigin` → `http://<host.listen>` → `http://127.0.0.1:47474`.

| Command | Required arguments / flags | Defaults | Local host endpoint | Timeout |
| --- | --- | --- | --- | --- |
| `host invite --org <orgId> --name <nodeName> [--ttl <minutes>]` | `--org` | `--name worker`; `--ttl` omitted (server default 15, max 1440) | `POST /api/fleet/invites`, `x-org-id`, body `{ nodeName, ttlMin? }` | 5 s |
| `host enroll <relayUrl> <code> --org <orgId> --name <nodeName>` | positional `relayUrl`, `code`; `--org` | `--name worker` | `POST /api/discovery/pair`, body `{ relayUrl, inviteCode, nodeName, orgId }` | 20 s |
| `host retarget --org <orgId> <newRelayUrl>` | `--org`, positional URL | — | `POST /api/discovery/retarget`, body `{ orgId, relayUrl }` | 5 s |
| `host promote --org <orgId> --target-node <nodeId> --relay-url <url>` | all three flags | — | `POST /api/fleet/promote`, `x-org-id`, body `{ targetNodeId, newRelayUrl }` | 10 s |
| `host promote --org <orgId> --accept --from <url> --token <token>` | all four flags/switch | — | `POST /api/discovery/promote/accept`, body `{ orgId, sourceRelayUrl, promoteToken }` | 90 s |
| `host doctor` | none | — | `GET <relayUrl>/api/health` (session and worker probes) | 3 s per probe |

`host promote` chooses accept mode whenever `--accept` is present; otherwise it requires `--target-node` and `--relay-url`. See [host commands](/cli/host-cli/) for outputs and validation errors.

## update

```text
harnesys update [--repo <owner/name>]
```

Reads `HARNESYS_BIN_DIR` or the compiled binary directory; updates whichever of `harnesys`, `harnesys-host`, `harnesys-web` exist there plus `<binDir>/assets` and `<binDir>/web/dist` from the latest GitHub release, verifying every asset against `harnesys-SHA256SUMS`. Per-request timeouts: 15 s GitHub API and checksums download, 120 s asset downloads. Restarts active user systemd units (`harnesys-host.service`, `harnesys-web.service`) on Linux. Prints restart instructions otherwise. See [update](/cli/update/).

## Exit codes

| Exit code | When |
| --- | --- |
| `0` | Success; `help`/`version`; `update` when already on the latest version; `host doctor` with zero warnings |
| `1` | Any validation failure, unreachable endpoint, HTTP error, malformed/unexpected response, failed session refresh, failed checksum/asset update, `systemctl` restart failure, Ctrl+C at a hidden password prompt, unknown command, or `host doctor` with one or more warnings |

Error lines always go to stderr with the prefix `harnesys: `; normal command output goes to stdout. There are no other exit codes. For HTTP failures, the helper reads the body and formats JSON `{ errorCode, message }` as `<context>: <errorCode> — <message>` (using the code alone when `message` is absent), or non-JSON bodies as `<context>: HTTP <status> <first 160 characters>`.
