---
title: "host commands"
order: 4
description: "Fleet invite, enroll, retarget, promote, and diagnostic commands and the host APIs they call."
---

# host commands

All `host` subcommands resolve the local host origin from `<HARNESYS_HOME>/config.json` (`host.publicOrigin`, else `http://<host.listen>`, else `http://127.0.0.1:47474`) and, except for `doctor`, require a stored relay session. On a `401` from the local host they rotate the session once and retry (see [login](/cli/login/)). `--org <orgId>` is required by every fleet-changing subcommand. `host` with no subcommand prints the top-level help.

Common flags parsed after the subcommand:

| Flag | Type | Applies to | Default |
| --- | --- | --- | --- |
| `--org <orgId>` | string | invite, enroll, retarget, promote | required |
| `--name <nodeName>` | string | invite, enroll | `worker` |
| `--ttl <minutes>` | integer | invite | omitted; server default 15, max 1440 |
| `--accept` | boolean | promote | false |
| `--target-node <nodeId>` | string | promote (start) | required for start |
| `--relay-url <url>` | string | promote (start) | required for start |
| `--from <sourceRelayUrl>` | string | promote (`--accept`) | required with `--accept` |
| `--token <promoteToken>` | string | promote (`--accept`) | required with `--accept` |

Any token other than `--accept` and the value flags above is treated as positional, so flag order matters only in that a value flag consumes the next token.

## host invite

```text
harnesys host invite --org <orgId> --name <nodeName> [--ttl <minutes>]
```

Issues a one-time worker invite code on the relay for `--org`.

- Requires `session.json`; without it: `no session — run: harnesys login <relayUrl>`.
- Empty `--org`: `invite requires --org <orgId>`.
- Request: `POST <localOrigin>/api/fleet/invites` with headers `authorization: Bearer <accessToken>`, `content-type: application/json`, `x-org-id: <orgId>` and body `{ "nodeName": "<name>", "ttlMin": <number|omitted> }`. Timeout 5 seconds. Unreachable host: `host is not reachable at <origin>`.
- Success response fields: string `code`, string `expiresAt`, optional string `relayUrlHint`. The command prints:

```text
invite code: <code>
expires at <expiresAt>
worker: harnesys host enroll <relayUrlHint or local origin> <code> --name <name> --org <orgId>
```

The invite code alphabet is `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (8 characters). The server rejects `ttlMin` above 1440, applies its default 15 minutes when omitted, and rate-limits invite issuance. Keep the code single-use; see [Relay](/fleet/relay/) and [Fleet](/fleet/fleet/) for the UI flow.

## host enroll

```text
harnesys host enroll <relayUrl> <code> --org <orgId> --name <nodeName>
```

Pairs this local host as a worker of the relay organization using an invite code. Both `<relayUrl>` and `<code>` are positional. The relay URL is trimmed of trailing slashes and must start with `http://` or `https://`.

- Requires `session.json`; empty `--org` fails `enroll requires --org <orgId>`.
- Request: `POST <localOrigin>/api/discovery/pair` with JSON `{ "relayUrl": "<relayUrl>", "inviteCode": "<code>", "nodeName": "<name>", "orgId": "<orgId>" }`. Timeout 20 seconds.
- The local host performs the pairing (it calls the relay's enroll endpoint with the code), writes the worker identity to `<HARNESYS_HOME>/nodes/<orgId>.json` with mode `0600`, and adds the organization to `machine.json`.
- Unreachable local host: `local host is not reachable at <origin> — start it first`.
- Success output:

```text
enrolled as <name> (<nodeId>) for org <orgId>
identity (node token + ticket key) written to <HARNESYS_HOME>/nodes/<orgId>.json (0600)
```

The identity file fields are `orgId`, `nodeId`, `nodeName`, `role: "worker"`, `relayUrl`, `token`, and `ticketKey`. The invite is consumed; an unknown, expired, or already-used code fails with the fleet error `Invite is unknown, expired, or already used` (HTTP 401, code `UNAUTHORIZED`), reported through the standard HTTP error formatter as `enroll failed: UNAUTHORIZED — Invite is unknown, expired, or already used`.

## host retarget

```text
harnesys host retarget --org <orgId> <newRelayUrl>
```

Points an already enrolled worker organization at a new relay URL. `<newRelayUrl>` is positional and trimmed of trailing slashes; both values are required (`usage: harnesys host retarget --org <orgId> <newRelayUrl>`).

- Requires `session.json`.
- Request: `POST <localOrigin>/api/discovery/retarget` with JSON `{ "orgId": "<orgId>", "relayUrl": "<newRelayUrl>" }`. Timeout 5 seconds.
- The local host rewrites `relayUrl` in `<HARNESYS_HOME>/nodes/<orgId>.json` and updates the machine registry entry; the CLI only prints `nodes/<orgId>.json relayUrl set to <newRelayUrl>`.
- Only valid for a worker organization on this machine; relays and unknown organizations are rejected by the host (`NotWorkerOrgException` / `Organization is not a worker on this machine`).

## host promote

Promotion moves the relay role for an organization from the current relay to a target worker. It has two invocation forms.

**Start (on the current relay):**

```text
harnesys host promote --org <orgId> --target-node <nodeId> --relay-url <newRelayUrl>
```

- Requires `--org`, `--target-node`, and `--relay-url`; otherwise prints the two usage lines and exits `1`.
- Request: `POST <localOrigin>/api/fleet/promote` with headers `x-org-id: <orgId>` and JSON `{ "targetNodeId": "<nodeId>", "newRelayUrl": "<newRelayUrl>" }`. Timeout 10 seconds; failures are labeled `promote start failed`.
- Response fields `promoteToken`, `expiresAt`, `newRelayUrl`; the CLI prints the token, expiry, and the exact accept command for the target using the current local origin as `--from`.

**Accept (on the target node):**

```text
harnesys host promote --org <orgId> --accept --from <sourceRelayUrl> --token <promoteToken>
```

- Requires `--org`, `--accept`, `--from`, and `--token`; otherwise `promote accept requires --from <sourceRelayUrl> --token <promoteToken>`.
- Request: `POST <localOrigin>/api/discovery/promote/accept` with JSON `{ "orgId": "<orgId>", "sourceRelayUrl": "<from>", "promoteToken": "<token>" }`. Timeout 90 seconds because the target copies the organization database and data from the source relay. Failures are labeled `promote accept failed`.
- Success prints `promote accepted — this host is now relay for <orgId>`.
- The promote token is single-use and expires (`Promote token is unknown or expired`); the target must be a worker of the organization and reachable at the relay URL used in `--from`.

## host doctor

```text
harnesys host doctor
```

Runs local consistency and health checks and prints `home: <HARNESYS_HOME>` to stdout. It does not require a session, but a missing/invalid session is reported as a warning. Checks, in order:

1. `config.json` exists and has mode `0600`.
2. `session.json`, if present, has mode `0600`.
3. `machine.json`, if present, has mode `0600`; prints `machine orgs: <n>, activeOrgId: <id|null>` and each entry `- <orgId> <name> role=<role>`. If absent, prints `machine.json absent: no orgs registered on this machine` without a warning. For each org:
   - `relay`: requires `<home>/orgs/<orgId>/org.db` and `<home>/data/orgs/<orgId>`; missing data dir warns `org <orgId>: <dir> missing (promote may not have copied mirrors)`.
   - `worker`: requires `<home>/nodes/<orgId>.json` with mode `0600` and valid JSON; if the identity has a `relayUrl`, probes `<relayUrl>/api/health` (3-second timeout) and warns when unreachable.
4. Every `*.json` file in `<home>/nodes/` has mode `0600`.
5. Session health: if a session exists, calls `GET <relayUrl>/api/health` with `authorization: Bearer <accessToken>` and a 3-second timeout. `401` warns `relay rejected the session at <relayUrl> — run: harnesys login`; other non-2xx warns `relay health check HTTP <status> at <relayUrl>`; connection errors warn `relay not reachable at <relayUrl>`. Without a session it warns `no session — run: harnesys login <relayUrl>`.

Warnings are written to stderr as `warning: <message>`. With any warning the command exits `1`; with none it prints `doctor: ok` and exits `0`. The desktop/fleet UI exposes richer host diagnostics in [Fleet doctor](/fleet/doctor/).

## Flags

Value flags are consumed as `--flag <value>`; a missing value leaves the field undefined (except `--ttl`, which parses with `Number.parseInt(value, 10)`). `--accept` is a bare switch. `--name` defaults to `worker` for `invite` and `enroll`. `--ttl` is only sent when present. The CLI never reads fleet flags from environment variables. See the [command reference](/cli/reference/) for every syntax line and default in one table.
