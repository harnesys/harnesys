---
title: "Fleet and workers"
order: 2
description: "Node roles, invite codes, enrolling and provisioning workers, fleet health, retargeting, and relay promotion."
---

## Node roles

Each organization on a machine has a role recorded in the machine org list:

- **Relay** — the machine that hosts the organization database, files, desk, run history, and all API state. Every organization has exactly one relay. The relay's own node has role `relay` in the fleet. A relay node is always online for itself, accepts work, and has configuration sync `ready`.
- **Worker** — a machine that runs `harnesys-host` and connects to a relay to execute placed runs. A worker has no organization database; it keeps its node identity (node id, node name, relay URL, node token, ticket key) in `$HARNESYS_HOME/nodes/<orgId>.json` with mode `0600` and a machine org entry with `role: "worker"` and the relay URL.

Node presence is per organization. A machine can be a worker for several organizations by pairing each one separately.

Promoting a relay turns the target worker into the new relay and leaves the old relay as a worker of the new one.

## Enrolling a worker

There are three paths to add a worker: invite from the UI, provision over SSH, or the CLI.

### Invite and join from the UI

1. On the relay, open **Settings → Hosts** and click **Invite worker** (or **Issue invite** in the **Worker invites** panel).
2. Enter the **Worker name** and click **Issue invite**.
3. The dialog shows a one-time join card: **Relay URL**, **Org ID**, and **Code**. Use **Copy join card** to copy all three.
4. On the other machine, open the app and choose **Join with invite** / **Join a relay**, then fill in **Relay URL**, **Organization ID**, **Invite code** (case does not matter), and **Name for this machine** (defaults to `worker`). Click **Join organization**.

Joining calls the local host's pair endpoint, which posts the code, node name, and this machine's node id to `<relayUrl>/api/fleet/enroll` with `X-Org-Id`. On success the machine writes its node identity and becomes a worker for that organization, and the desk redirects to the worker's relay link page. The relay stores the node with role `worker`, status `offline`, and a SHA-256 hash of a random 32-byte node token. The plaintext token and the organization ticket key are returned once and stored only on the worker.

Invites are single use and expire after 15 minutes by default (`ttlMin` accepts 1–1440 minutes; the UI issues the default). Codes are 8 characters from the alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Issuing is limited to 10 codes per organization per minute. Active codes are listed under **Worker invites** with their expiry and a **Revoke** button; a used code disappears from the list. Enrolling writes a `node_enrolled` audit row.

### Provision over SSH

If the relay can reach a machine over SSH, **Make fleet node** installs, configures, pairs, and links a worker without manual steps. To start, open an SSH host's sheet, go to the **Fleet** tab, and click **Make fleet node**. The wizard runs through:

1. **Preflight** — runs the [host doctor](/fleet/doctor/) on the target. Blocking failures must be fixed before continuing. Missing dependencies can be installed with the target's package manager; Docker can optionally be included.
2. **Connectivity** — choose **Direct** (the target connects outbound to the relay URL) or **Reverse tunnel** (the relay opens an SSH reverse tunnel to the target; the node is online only while the relay runs). For the tunnel, choose a remote tunnel port or leave it empty to use the doctor's suggested free port. A **Relay URL override** can replace the relay's default address hint.
3. **Download method** — **Download on the remote server** (the target downloads release assets from GitHub) or **Download here, then upload** (the relay downloads the release files and uploads them over SFTP, for targets without internet access).
4. **Review plan** — shows the steps in order. The server builds install scripts at run time and there is no script preview.
5. **Run** — starts a host job and streams step progress and logs.

The provisioning steps are:

| Step | What it does |
| --- | --- |
| `preflight` | Runs doctor checks over SSH and collects host facts. |
| `deps` | Installs missing packages (`curl`, `tar`, `git`, optional Docker, `ca-certificates`) with apt, dnf, apk, or pacman. |
| `install` | Downloads or uploads release assets and runs the installer with `HARNESYS_VERSION`, `HARNESYS_PREFIX`, `HARNESYS_HOME`, and `--no-path-hint`. Skipped when the target already reports the same version. |
| `configure` | Writes `~/.harnesys/host.env` with mode `0600` containing `HARNESYS_HOME`, `SERVER_HOST=127.0.0.1`, and `SERVER_PORT=47474`. |
| `service` | Installs `harnesys-host` as a systemd system unit (`/etc/systemd/system/harnesys-host.service`), systemd user unit, launchd agent (`com.harnesys.host`), or manual process. Root or passwordless sudo is needed for system installation and dependency installation. |
| `tunnel` | Only for reverse-tunnel connectivity: records the tunnel port and opens the SSH master tunnel. |
| `pair` | Issues a 15-minute invite for the host name and calls the worker's local `/api/discovery/pair` endpoint over SSH. |
| `await-node` | Waits up to 90 seconds for the new node to connect to the relay. |
| `link` | Links the SSH connection to the new node id and records fleet configuration (connectivity, tunnel port, service manager, prefix, version, download mode). |
| `migrate-sources` | Converts SSH sources on that connection into `host-bound` sources on the new node, creates materialization records, and sends `SOURCE_ATTACH` commands. Skipped when no SSH sources are attached. |

A host job has the kinds `provision`, `update`, `restart`, and `uninstall`. Only one job runs per host; starting another returns `HOST_JOB_ACTIVE` (HTTP 409) with the active job id. Finished steps are skipped on retry. The job detail endpoint `GET /api/orgs/:orgId/hosts/:hostId/jobs/:jobId?since=<seq>` returns the latest log tail or the chunks after a sequence number; each log chunk is capped at 16 KiB, error text at 500 characters, and SSH text is sanitized to remove paths and password/passphrase values. Jobs failed after a successful provision still show on the host until resolved.

Provisioning requires `fleet.manage`. Starting and finishing write `host.provision.started` and `host.provision.succeeded` / `host.provision.failed` audit rows.

### CLI flow

The CLI exposes the same operations against a local host after `harnesys login <relayUrl>`:

```sh
# on the relay: create an invite for a worker
harnesys host invite --org <orgId> --name <nodeName> --ttl 15

# on the worker: join using the code printed above
harnesys host enroll <relayUrl> <code> --org <orgId> --name <nodeName>

# on the worker later: point the identity at a new relay URL
harnesys host retarget --org <orgId> <newRelayUrl>

# move the relay role to a worker, then accept it on that worker
harnesys host promote --org <orgId> --target-node <nodeId> --relay-url <newRelayUrl>
harnesys host promote --org <orgId> --accept --from <sourceRelayUrl> --token <promoteToken>
```

The CLI prints a ready-to-run enroll command after issuing an invite and a ready-to-run accept command after starting a promotion. Exact flags and session handling are in [Host commands](/cli/host-cli/) and [CLI login](/cli/login/).

## Invite codes

Invites are stored per relay organization. Validation during enrollment requires the organization to be a relay, the normalized uppercase code to exist, not be used, and not be expired. The node name is required (falling back to the invite's name) and must be unique among nodes. Enrollment runs in a transaction that inserts the node and marks the invite used; a second attempt with the same code fails with `InviteInvalidException`. `GET /api/fleet/invites` lists only active invites; `DELETE /api/fleet/invites/:id` revokes one.

Enrollment (`POST /api/fleet/enroll`) and heartbeat are public routes authenticated by the invite code or node bearer token. Invite issuance/listing/revocation, fleet node listing, execution profiles, and promotion start require a user session plus org capabilities: invite endpoints require `fleet.invite` or `fleet.manage`, fleet/profiles reads require `fleet.read`, profile mutations and node control (`disconnect`/`rotate`/`remove`) require `fleet.manage`, and `POST /api/fleet/promote` requires `host.promote` (owner). All require membership in the org named by `X-Org-Id` or the path.

## Fleet nodes list

**Settings → Hosts** shows:

- the **This machine** card (relay or worker),
- cards for each SSH connection, linked or not,
- cards for workers enrolled by invite without an SSH connection,
- the fleet summary bar with live/paused state, relay URL and org id, counts of online/offline hosts, and last sync time,
- the **Worker invites** panel when active invites exist.

`GET /api/fleet/nodes` lists fleet nodes for the organization (relay only; workers throw `NotRelayOrgException`). Each node reports:

| Field | Meaning |
| --- | --- |
| `role` | `relay` or `worker`. |
| `status` | `online`, `offline`, or `draining`. |
| `lastSeenAt` | Last heartbeat time, or `null`. |
| `diskFreeBytes`, `diskTotalBytes` | Disk figures from heartbeats when reported. |
| `dockerAvailable` | Optional Docker availability reported for the node. |
| `activeClaims` | Number of active work claims held by the node. |
| `acceptsWork` | `true` for the relay or for an `online` worker; `false` for offline or draining workers. |
| `configSync` | `ready`, `syncing`, `stale`, `incompatible`, or `unknown`. |
| `acceptedRevision`, `targetRevision`, `syncReason` | Snapshot revision the node acknowledged vs. the organization's current revision. |

Workers send heartbeats with `Authorization: Bearer <nodeToken>` and optional disk figures. The relay finds the node by the token's hash and records presence. Online status is per organization. A node that stops heartbeating is swept offline after 90 seconds (`PRESENCE_OFFLINE_AFTER_MS`); the presence sweep runs every 30 seconds. A draining node stays draining on heartbeat.

## Health and jobs

Each host card and the host sheet show:

- **SSH connection status**: Not connected, Connecting, Connected, or Error, with last error message and check time. Use **Check connection** (or **Check** in the overview tab) to re-run the facts command and update the stored OS, distribution, architecture, shell, and home.
- **Fleet state**: **Not a fleet node**, **Provisioning**, **Linked**, or **Incompatible version**. The fleet tab shows role, status, installed version, config sync label, **Update available**, connectivity (`Reverse tunnel` or `Direct`), tunnel port and state, and active run count.
- **Update** (enabled when installed version differs from the relay version or config sync is incompatible), **Restart**, and **Logs** for linked hosts with an SSH connection. **Update** runs the `update` job: installs the relay's version, restarts the service, and waits for the node to reconnect. **Restart** restarts the service unit. **Logs** opens the service logs in a terminal.
- **Disconnect** (for non-self nodes) — marks the node `draining`, sends `NODE_DRAIN`, closes the live peer socket, and leaves the node in the fleet. The node stops accepting new work; existing runs may finish. It does not delete the node or its token.
- **Reconnect** (for non-relay nodes) — sets status back to `online` and sends `NODE_RESUME` when the node has a live peer (`POST /api/fleet/nodes/:nodeId/reconnect`).
- **Rotate token** — generates a new node token and rotates the organization ticket key. Both are shown once; only the token hash is stored on the relay. The old token stops working immediately and the worker must be updated with the new token and ticket key before it can reconnect. A `node_rotated` audit row is recorded.
- **Remove** — removes the node from the organization as described in [SSH hosts](/fleet/hosts/#removing-hosts).

Workers receive organization configuration through a versioned snapshot (`agents`, `sources`, `repositoryWorktrees`, `hosts`, `connections`, `providers`, `models`, `fileAccessRules`, and runtime settings, including `autoMode`). Workers evaluate the auto-mode classifier locally from that snapshot plus run secrets; the relay bumps the revision when snapshot content changes and broadcasts it; the fleet node list shows whether each worker has accepted the current revision (`ready`), is waiting (`syncing`), is offline with an older accepted revision (`stale`), rejected the snapshot (`incompatible` — shown as **Update required**), or has never acknowledged (`unknown`).

## Retargeting

A worker's relay address is stored in its local identity and machine org entry. To point an existing worker at another URL (for example, after the relay's public address changes), run on the worker:

```sh
harnesys host retarget --org <orgId> <newRelayUrl>
```

or call `POST /api/discovery/retarget` on the worker with `{ "orgId", "relayUrl" }`. The URL must start with `http://` or `https://`; trailing slashes are removed. The organization entry must have role `worker` and a local node identity, otherwise `NotWorkerOrgException` is returned. Retargeting changes only the address the worker uses; it does not move data or transfer the organization.

## Promoting a relay

Promotion moves the relay role from the current relay to an enrolled worker. It requires the target worker to be enrolled in the organization.

1. On the current relay, open **Settings → Hosts**, expand **Advanced → Promote relay**, select the **Target worker**, enter the **New relay URL** (the address the target will serve), and click **Start promote**. This calls `POST /api/fleet/promote`, which requires `host.promote`, creates a promotion session valid for 15 minutes, and returns a token shown in the panel. The current relay marks itself as `worker` with a fresh token and marks the target node as `relay`.
2. On the target worker, open **Settings → Hosts** (or its worker page, **Advanced → Accept promote**), enter the **Source relay URL** and the **Promote token**, and click **Accept promote**. The CLI equivalent is `harnesys host promote --org <orgId> --accept --from <sourceRelayUrl> --token <token>`.

When accepted, the target:

- fetches the organization database from `<sourceRelayUrl>/api/fleet/promote/<token>/org.db` and replaces its own organization database,
- imports the identity slice (users, password hashes, memberships) for the organization's members and revokes their existing session families,
- downloads and imports the organization data archive (`org-data.tgz`) subject to the organization's backup source selection,
- rotates the organization ticket key, removes its worker identity for the organization, and records itself with role `relay` in its machine org list.

The target then calls `<sourceRelayUrl>/api/fleet/promote/complete` with the token and new ticket key. The source relay consumes the token, revokes all session families for that organization's members, writes a worker identity pointing at the new relay URL with the new ticket key, and records itself as a `worker` organization. After completion, use the new relay URL to access the desk. For shared Postgres storage, the database import step is skipped in favor of the shared database, but the identity, data archive, ticket key, and role changes still run.

The promote export routes (`GET /api/fleet/promote/:token/org.db`, `/org-data.tgz`, `/identity-slice`, and `POST /api/fleet/promote/complete`) are public and authenticated only by the promote token and its 15-minute lifetime. The identity slice includes user records with password hashes and organization memberships.

## Security

- **Node tokens** are random 32-byte values; the relay stores only `sha256(token)`. The bearer token authorizes node actions enumerated by the node capability list: `heartbeat`, `work.claim`, `fleet.channel`, `source.materialize`, `run.execute`.
- **Ticket keys** are per organization. Node tickets are short-lived signed tokens: 30 seconds by default, 60 seconds for terminal actions. The ticket key is rotated on node removal, token rotation, promotion, and promotion acceptance.
- **Vault secrets** referenced by nodes are resolved only for active run lease ownership or a valid source operation grant; the relay does not send secrets in snapshots. See [Vault and secrets](/security/vault/) and [Boundaries and isolation](/security/boundaries/).
- **Worker identity files** (`nodes/<orgId>.json`), `machine.json`, and the CLI session file are written with mode `0600`. `harnesys host doctor` warns when any of them has broader permissions.
- **Removing a node** rotates the organization ticket key and invalidates its token; **rotating a token** invalidates the old token immediately.
- **Promotion** transfers the organization database, user password hashes, memberships, and source data archive between relays. Treat the promote token as a credential for that window: anyone holding it can fetch those export endpoints until it expires or is consumed.
- **Tunnel connectivity** keeps the worker reachable only while the relay runs; direct connectivity requires the worker to reach the relay's public URL.
