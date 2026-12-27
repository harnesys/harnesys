---
title: "Hosts and fleet"
order: 2
description: "Fix worker invite and enrollment failures, unreachable relays, host doctor findings, SSH/SFTP errors, and disconnected workers."
---

# Hosts and fleet

The relay enrolls workers with one-time invite codes, connects to SSH hosts with per-connection host keys and Vault credentials, and tracks worker presence through WebSocket pings and HTTP heartbeats. Fleet host management is covered in [Hosts](/fleet/hosts/), [Host doctor](/fleet/doctor/), and [Relay](/fleet/relay/).

## Enrollment fails

A worker enrolls from **Settings → Hosts → Invite worker** or `harnesys host invite --org <orgId> --name <name> [--ttl <minutes>]`, then on the worker machine `harnesys host enroll <relayUrl> <code> --org <orgId> --name <name>`. The CLI uses the local host (`/api/discovery/pair`), so both commands require a session from `harnesys login <relayUrl>` and a reachable local host; the web UI issues invites from the relay's Hosts page.

| Error | Cause | Fix |
| --- | --- | --- |
| `no session — run: harnesys login <relayUrl>` | CLI has no stored session for the local host | Run [harnesys login](/cli/login/) against the local host origin. |
| `local host is not reachable at <origin>` / `host is not reachable at <origin>` | Local host is stopped, or `config.json` has a stale `host.publicOrigin`/`listen` | Start the host; check `config.json` under `HARNESYS_HOME` (`publicOrigin`, `listen`). |
| `enroll requires --org <orgId>` / `invite requires --org <orgId>` / `retarget` usage message | Missing or blank `--org` | Pass the organization id shown in **Settings → Hosts** / org URL. |
| `relayUrl must start with http:// or https://, got "<value>"` | `host enroll` (or `retarget`) was given a relay URL without a scheme | Use the full `http://` or `https://` relay URL. |
| `Invite is unknown, expired, or already used` (HTTP 401) | Code is wrong, expired, revoked, or consumed; codes are one-time, default TTL 15 minutes, max 1440 | Issue a new invite; check you copied the current code. |
| `Invite rate limit exceeded; try again later` | More than 10 invites issued for the org in 60 seconds | Wait a minute. |
| `Node name already taken: <name>` | Another worker in the org already uses that name | Choose a different `--name`. |
| `Organization is not a relay on this machine: <orgId>` | `host invite` was run on a machine whose org entry is a worker | Run invites on the relay machine (or use the relay's web UI). |
| `Already enrolled for org: <orgId>` | This machine already has an identity or org entry for that org | Use **Leave organization** / remove the existing worker registration before re-enrolling, or enroll to a different org. |
| `relay is not reachable at <relayUrl>` | Worker host could not reach `<relayUrl>/api/fleet/enroll` within 15 seconds | Check DNS, firewall, TLS, and the relay URL; see [Relay unreachable](#relay-unreachable). |
| `enroll failed with HTTP <status>: <body>` | Relay rejected the enroll request for another reason (for example `Organization is not a relay on this machine`, `Node name already taken`, or `nodeName is required`) | Read the body; match the fix above. |
| `unexpected enroll response` | Relay returned without `nodeId`, `token`, or `ticketKey` — usually a proxy returned an HTML error page with 200 | Verify the URL points at the Harnesys relay, not a captive portal/proxy. |

On success the worker writes its node token and ticket key to `HARNESYS_HOME/nodes/<orgId>.json` with mode `0600` and adds the org to `machine.json`. If the local host was already enrolled, remove the stale node from **Settings → Hosts** or use a fresh data home. The worker connects out to the relay (`/api/fleet/worker` WebSocket and `/api/fleet/heartbeat` HTTP), so the relay does not need to reach the worker except for SSH-provisioned hosts.

## Relay unreachable

Worker connectivity diagnostics:

1. **Check the relay URL the worker recorded.** `harnesys host doctor` probes `<relayUrl>/api/health` for every worker org in `machine.json` and warns `relay not reachable at <relayUrl> for org <orgId>`. Change it with `harnesys host retarget --org <orgId> <newRelayUrl>` on the worker, or edit the org's relay URL in the UI where offered. The relay hint shown by `host invite` comes from `PUBLIC_URL` (stripped of trailing slash), else `http://<host.listen>`, else `http://127.0.0.1:<port>`; if `PUBLIC_URL` points at an address the worker cannot reach, fix `PUBLIC_URL` or pass the reachable URL explicitly.
2. **Check the path end to end.** `curl -sS -o /dev/null -w "%{http_code}" <relayUrl>/api/health` should return 200. In Docker/split deployments the web proxy listens on `8080` by default while the host listens on `47474`; `PUBLIC_URL` should be the external origin that reaches the web proxy (or host-only origin), not an internal container name.
3. **Reverse proxy WebSockets.** The worker opens `ws://` or `wss://` at `/api/fleet/worker` (derived from `relayUrl`: `https` → `wss`, `http` → `ws`). A proxy that answers `/api/health` but drops `Upgrade`/`Connection` leaves the worker retrying forever. Allow WebSocket upgrades on `/api/*`; see [Deployment and networking](/troubleshooting/deploy/#websockets).
4. **Heartbeats and pings.** The worker dials the WebSocket and sends a `CONNECT` frame with `orgId`, `nodeId`, `token`, and Docker availability; the relay checks the token hash and node id and closes with `1008` `node unauthorized` on mismatch. The worker sends HTTP `POST /api/fleet/heartbeat` every 30 seconds and WebSocket `PING` every 25 seconds. Heartbeat failures are logged by the worker as `worker heartbeat failed`; rejects are `401 node token required` / `node unauthorized` or `403 heartbeat action is required for nodes`.
5. **Token rotation.** **Rotate token** (or the API) replaces the node token immediately and rotates the org ticket key; the old token stops working and the worker cannot reconnect until the new identity is delivered to that machine. Rotate only when you can update the worker.
6. **CLI session rejected.** `harnesys host doctor` calls `/api/health` with the stored access token; a `401` produces `relay rejected the session at <relayUrl> — run: harnesys login`. Re-run `harnesys login`.

## Host doctor failures

There are two different doctors:

- **SSH host doctor** — **Settings → Hosts → host card → Doctor** (or the **Preflight** stage of **Make fleet node**). It requires `fleet.manage`, a relay-role org, and an SSH connection; it runs a read-only script over SSH, then adds SFTP and GitHub release-asset probes, stores facts, and audits `host.doctor`. Every check, status, and fix hint is documented in [Host doctor](/fleet/doctor/). Common failures are summarized in [Host doctor common failures](/fleet/doctor/#common-failures): missing `curl`/`wget`/`tar`, no passwordless sudo (warning), no systemd/launchd service manager, disabled linger, missing SFTP subsystem, target cannot reach the relay (use a reverse tunnel), busy tunnel ports `42000`–`42009`, and missing release asset.
- **Local CLI doctor** — `harnesys host doctor` (see [host commands](/cli/host-cli/)). It is not an SSH check. It prints `home: <HARNESYS_HOME>`, checks that `config.json` exists and is mode `0600`, checks the session file, `machine.json`, and every `nodes/*.json` permission, verifies relay orgs have `orgs/<orgId>/org.db` and `data/orgs/<orgId>`, verifies worker orgs have `nodes/<orgId>.json` (valid JSON, `0600`) and a reachable relay, and probes `/api/health` with the session token. Warnings go to stderr and exit code is 1; with no warnings it prints `doctor: ok`.

If the host doctor request itself fails, the panel shows **Connection failed** with the SSH error code and actions **Edit credentials**, **Open Vault**, **Trust key**, or **Retry test**. A host with no SSH connection shows **No SSH connection** and notes that doctor checks run on SSH hosts. If the doctor script itself exits non-zero, the error is `The doctor script failed on <host>: <sanitized stderr or exit code>`; if facts cannot be parsed, `The host <host> did not return the expected system information.` SSH text is sanitized (paths and password/passphrase values removed) and limited to 300 characters per detail.

## SSH and SFTP

When saving or testing an SSH host, the relay scans host keys, requires at least one trusted fingerprint, then opens an SSH session. Failures return one of the codes below (the dialog shows the message plus a targeted action; the full table is in [SSH hosts](/fleet/hosts/#ssh-error-codes)):

| Code | Message / meaning | Fix |
| --- | --- | --- |
| `AUTH_FAILED` | `Authentication failed for <user>@<host>:<port>. Check the credentials in Vault.` | Check username, auth method, password/key secret. |
| `KEY_INVALID` | `The private key for <target> is invalid or unreadable.` or `Key file is not readable: <path>` | Fix the Vault key value or file permissions/path on the relay. |
| `PASSPHRASE_WRONG` | `The private key passphrase is incorrect.` | Update the Vault passphrase secret. |
| `SECRET_MISSING` | `A Vault secret is missing. Open Vault to add it.` / `Secret "<ref>" is missing.` | Create the named secret in **Settings → Secrets**; see [Vault secrets missing](/troubleshooting/approvals/#vault-secrets-missing). |
| `HOST_KEY_UNTRUSTED` | `The host key for <host> is not trusted. Trust the host key in Hosts.` | Scan and trust the fingerprint; compare it with the provider console. |
| `HOST_KEY_CHANGED` | `The host key for <host> has changed. Verify the new fingerprint in Hosts.` | Open Edit, compare the new key, and confirm trust (`confirmChanged`); the old SSH master is closed on trust. |
| `UNREACHABLE` | `Cannot reach <target>.` | Check address, port, firewall, routing, and that sshd is running. |
| `TIMEOUT` | `<target> did not answer within the SSH timeout.` | Check network/proxy jump; retry. |
| `SFTP_UNAVAILABLE` | `The SFTP subsystem is unavailable on <host>.` | Enable `Subsystem sftp` in the server sshd config; remote files and SSH content access need SFTP. |
| `SSH_BINARY_MISSING` | `The ssh client is not installed on this machine.` | Install OpenSSH client (`ssh`, `ssh-keyscan`, `ssh-keygen`) on the relay; the host Docker image includes `openssh-client`. |
| `TUNNEL_PORT_BUSY` | `The tunnel port is already in use on <host>.` | Choose another tunnel port or free the used port. |
| `UNKNOWN` | `SSH connection to <target> failed: <sanitized stderr>` | Read the detail; classify from stderr. |

Other SSH failure texts: `The host information command failed on <host>: <detail>` (non-zero facts command), `The host <host> did not return the expected system information.` (unparseable facts), or `Host key for ...` from trust validation: `Select at least one host key fingerprint to trust.` and `The selected fingerprints are not offered by <host>:<port>. Scan the host key again.` Changing the host's hostname or port requires scanning new keys; if the key set differs, confirm the change before saving. Host destinations are validated (hostname/IP characters, valid port, username not starting with `-`, proxy jump format); invalid values fail with a validation message such as `Host must ...` / `Use a hostname or IP address`.

SFTP errors from remote file browsing and source operations use codes `SFTP_NO_SUCH_FILE`, `SFTP_PERMISSION_DENIED`, `SFTP_FAILURE`, and `SFTP_EOF`. Check the remote path exists, the SSH user can read/write it, and the SFTP subsystem is enabled. A fleet worker that is offline returns an offline-host error (`Host is offline: <id>` / `HostOfflineException`) for remote browsing; reconnect the worker first.

## Worker disconnects

A worker is shown **Online** when its WebSocket/heartbeat is live and the relay has seen it within `90s` (`PRESENCE_OFFLINE_AFTER_MS`). The relay sweeps workers whose `lastSeenAt` is older than 90 seconds to **Offline**; a worker in `draining` state also becomes offline once stale. The local relay node itself is never marked offline by this sweep.

| Symptom | Check / cause | Fix |
| --- | --- | --- |
| Worker offline after a network blip | Worker reconnects with exponential backoff from `1s` to `30s`; a short outage recovers automatically. | Wait for reconnect; verify `/api/fleet/worker` WebSocket and `/api/fleet/heartbeat` are reachable. |
| Worker stays offline | Wrong relay URL or token, TLS/proxy failure, host process down, or relay unreachable | Run `harnesys host doctor` on the worker, check worker logs for `worker heartbeat failed` and `worker frame handling failed`, verify the invite/token was not rotated. |
| Worker shows **Draining** | **Disconnect** sets status `draining`, sends `NODE_DRAIN`, and detaches the live peer; active runs may finish, new work stops. | Click **Reconnect** on the host (or `POST /api/fleet/nodes/:nodeId/reconnect`) to set the node back to `online` and send `NODE_RESUME` to a live peer; draining workers are excluded from placement (`draining` reason). |
| `config sync` shows **Stale**, **Syncing**, or **Update required** | Worker is behind the org config revision or its version is incompatible (`incompatible`) | Wait for sync; if **Update required** / **Incompatible version**, update the worker (host action **Update worker** or reinstall) so versions match the relay. |
| Runs on the worker fail with `worker lease expired; history is preserved` | Relay reaps a run whose worker claim lease (`WORK_CLAIM_LEASE_SEC = 900` seconds) expired without completion, usually because the worker disconnected or died mid-run. | Inspect the run transcript; restart the worker and retry the run. Pending placements for a removed worker fail with `NODE_REMOVED`. |
| A run is stuck in **Waiting** with a placement reason | Placement queue; see [Agents and runs](/troubleshooting/agents/#stuck-runs) and [Execution](/agents/execution/). | Start an eligible host, add it to the profile, or free a capacity slot. |
| Removing a worker fails | Relay cannot be removed/disconnected (`400 CANNOT_REMOVE_RELAY`), or the worker is the local relay; pending placements may need cleanup. | Do not remove the relay from itself; remove pending placements or use the worker's own leave/uninstall flow. |
| Removing an SSH host fails with `HOST_HAS_SOURCES` | Sources are attached to the host | Detach the sources first. |
| Uninstall fails with `HOST_UNINSTALL_REQUIRED` | The host's worker must be uninstalled before deleting the connection | Run **Uninstall worker** from the host sheet. |

If a worker's host key or SSH credentials change, re-test the connection; the relay stores the last classified error on the connection (`connection.status.code`/`message`) and the host sheet shows the fingerprint warning for `HOST_KEY_CHANGED`. Logs for a linked fleet host are available from the host's **Fleet → Logs** action (`journalctl --user -fu harnesys-host` on Linux or `tail -f ~/.harnesys/logs/host.log` on macOS).
