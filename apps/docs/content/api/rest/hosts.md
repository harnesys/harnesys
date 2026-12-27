---
title: "Hosts, fleet, and execution API"
order: 9
description: "REST endpoints for SSH hosts, host keys, fleet nodes and invites, execution profiles, placement queues, provisioning jobs, diagnostics, and org backups."
---

# Hosts, fleet, and execution API

All paths below are relative to the API base (`/api` by default; configurable through `server.api.prefix`). Routes under `/orgs/:orgId/...` take the organization from the URL path; `X-Org-Id` is accepted only when it matches the path, otherwise the request fails with `403` ("X-Org-Id header does not match organization in path"). Fleet routes without an org path (`/fleet/...`, `/host/...`) require session authentication and read the organization from `X-Org-Id` unless noted otherwise.

Unless marked **Public**, routes pass through the global session guard: `Authorization: Bearer <access token>` is required (or a local-ops ticket on the specific ticket-eligible routes listed below). Host use cases additionally check `fleet.read` / `fleet.manage`; SSH key generation also checks `secret.write`. The owner and admin role presets include `fleet.manage`, operators include `fleet.read`, viewers include `fleet.read`. See [Authentication](/api/auth/) for tokens and local-ops credentials.

## Hosts

Host records combine an SSH connection, optional fleet node link, tunnel state, capabilities, and source count in one `HostView` (`id`, `kind`: `local` | `ssh` | `fleet-node`, `name`, `description`, `connection?`, `node?`, `fleet`: `none` | `provisioning` | `linked` | `incompatible`, `tunnel?`, `capabilities`: `{ terminal, files, agentRuns }`, `sourceCount`, version fields, optional `jobId`).

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/hosts` | `fleet.read` | — | `HostView[]` |
| GET | `/orgs/:orgId/hosts/ssh-config` | `fleet.manage` | — | `ImportedSshHost[]` parsed from the server host's SSH config (alias, hostName, port, username, identityFile, proxyJump) |
| POST | `/orgs/:orgId/hosts` | `fleet.manage` | `name` (1–80), `description?` (≤500), `transport` (SSH), `hostKeys` (≥1) | `201` `HostView` |
| GET | `/orgs/:orgId/hosts/:hostId` | `fleet.read` | — | `HostView` |
| PATCH | `/orgs/:orgId/hosts/:hostId` | `fleet.manage` | Any of `name`, `description`, `transport`, `hostKeys`, `confirmChanged` | `HostView` |
| DELETE | `/orgs/:orgId/hosts/:hostId` | `fleet.manage` | Query `mode=connection` (default) or `full` | `204` |
| POST | `/orgs/:orgId/hosts/:hostId/trust-key` | `fleet.manage` | `fingerprints` (non-empty array), `confirmChanged?` | `HostKeyEntry[]` |
| POST | `/orgs/:orgId/hosts/:hostId/check` | `fleet.manage` | — | `HostTestResult` (`status`, `facts`) |
| POST | `/orgs/:orgId/hosts/:hostId/doctor` | `fleet.manage` | — | `HostDoctorReport` (`collectedAt`, `checks[]` with `status`: `ok`/`warn`/`fail`/`info` and optional `fix`, `facts`) |

Deleting closes the SSH connection and removes the connection record and host jobs. `mode=full` is rejected when the host is still linked to a fleet node (`UninstallRequired`); uninstall the fleet node first. A host that has attached SSH sources cannot be deleted until those sources are detached.

## SSH credentials and host keys

The SSH transport is a discriminated object with `kind: "ssh"`: `host`, `port` (default 22), `username`, `auth`, optional `proxyJump`, `keepAliveSec` (default 15). Supported auth methods are `agent`, `password` (`passwordRef`), `key` (`keyRef`, optional `passphraseRef`), and `key-file` (`path`, optional `passphraseRef`). Vault references use `secret:<name>` and must already exist in the organization vault.

Host keys are `{ algorithm, fingerprint, publicKey }` where `fingerprint` matches `SHA256:...`. Host key errors are reported with connection codes such as `HOST_KEY_UNTRUSTED`, `HOST_KEY_CHANGED`, `AUTH_FAILED`, `UNREACHABLE`, `TIMEOUT`, `KEY_INVALID`, `PASSPHRASE_WRONG`, `SECRET_MISSING`, `SFTP_UNAVAILABLE`, `SSH_BINARY_MISSING`, and `TUNNEL_PORT_BUSY`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| POST | `/orgs/:orgId/hosts/scan-key` | `fleet.manage` | `host`, optional `port` (1–65535) | `HostKeyEntry[]` |
| POST | `/orgs/:orgId/hosts/test` | `fleet.manage` | `transport`, `hostKeys` (≥1) | `HostTestResult` |
| POST | `/orgs/:orgId/hosts/keys/generate` | `fleet.manage` + `secret.write` | `name` (1–48), optional `comment` (≤120) | `{ secretRef, publicKey }`; the private key is stored in the vault under `secretRef` |

## Host filesystem browser

Directory listing returns `{ path, parent, entries: [{ name, path, kind: "dir" | "file" }] }`. Directory creation returns `{ absolutePath }`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| POST | `/host/browse-dirs` | Session (local server folders belong to no org) | `path?` | Directory listing |
| POST | `/host/create-dir` | Session | `path` (non-empty) | `{ absolutePath }` |
| POST | `/orgs/:orgId/browse-dirs` | Session with `source.read`; or local-ops `X-Harnesys-Ticket` / `?ticket=` bound to `source.read` | `path?`, and either `hostId` or `connectionId` (not both) | Directory listing |
| POST | `/orgs/:orgId/create-dir` | Session with `source.write`; or ticket bound to `source.write` | `path`, and either `hostId` or `connectionId` (not both) | `{ absolutePath }` |

Ticket-bound requests cannot target an SSH connection and must match the ticket's `nodeId` when `hostId` is supplied; mismatches return `403`. The `/orgs/:orgId/browse-dirs` and `/orgs/:orgId/create-dir` routes are ticket-eligible in the session guard; `/host/browse-dirs` and `/host/create-dir` are not.

## Fleet nodes and relay

Fleet routes use `X-Org-Id` to identify the organization. Public node-facing routes are marked **Public** and rely on their own bearer/token or invite code.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/fleet/nodes` | Session + `X-Org-Id` + `fleet.read` | — | `{ nodes: FleetNode[] }` with id, name, role `relay`/`worker`, status `online`/`offline`/`draining`, lastSeenAt, disk bytes, activeClaims, acceptsWork, config sync state/revisions |
| GET | `/fleet/connect-info` | Session | — | `{ port, publicOrigin, lanAddresses[], relayUrlHint }` |
| POST | `/fleet/nodes/:nodeId/disconnect` | Session + `X-Org-Id` + `fleet.manage` | — | `204` |
| POST | `/fleet/nodes/:nodeId/reconnect` | Session + `X-Org-Id` + `fleet.manage` | — | `204` |
| POST | `/fleet/nodes/:nodeId/rotate` | `fleet.manage` | — | `{ nodeId, token, ticketKey }` (token rotated; ticket key returned once) |
| DELETE | `/fleet/nodes/:nodeId` | `fleet.manage` | — | `204` |
| GET | `/fleet/invites` | Session + `X-Org-Id` + `fleet.invite`/`fleet.manage` | — | `ActiveInvite[]` (`inviteId`, `nodeName`, `expiresAt`, `createdAt`) |
| POST | `/fleet/invites` | Session + `X-Org-Id` + `fleet.invite`/`fleet.manage` | `nodeName`, optional `ttlMin` (positive, max 1440; default 15) | `201` `{ inviteId, code, expiresAt, relayUrlHint }` |
| DELETE | `/fleet/invites/:id` | Session + `X-Org-Id` + `fleet.invite`/`fleet.manage` | — | `204` |
| POST | `/fleet/enroll` | **Public** | `X-Org-Id`, body `{ code, nodeName, nodeId? }` | `{ nodeId, token, ticketKey, orgId, orgName, description }` |
| POST | `/fleet/heartbeat` | **Public** (node bearer token) | `X-Org-Id`, `Authorization: Bearer <token>`, optional `diskFreeBytes`, `diskTotalBytes` | `{ ok: true, status }` |
| POST | `/fleet/promote` | Session + `X-Org-Id` + `host.promote` | `targetNodeId`, `newRelayUrl` | `201` `{ promoteToken, orgId, expiresAt, newRelayUrl }` |
| GET | `/fleet/promote/:token/org.db` | **Public** (promote token in path) | — | SQLite database download (`application/octet-stream`) |
| GET | `/fleet/promote/:token/org-data.tgz` | **Public** | — | gzip org-data archive, or `404` when no data exists |
| GET | `/fleet/promote/:token/identity-slice` | **Public** | — | `{ users[], memberships[] }` |
| POST | `/fleet/promote/complete` | **Public** | `promoteToken`, `ticketKey` | `{ ok: true, orgId, role: "worker", relayUrl }` |
| POST | `/fleet/proxy/:nodeId` | Session | `{ method, path, body?, contentType? }` | Proxied worker response stream |
| POST | `/fleet/secrets/resolve` | **Public** node token | `X-Org-Id`, bearer token, `ResolveFleetSecretsBody` | Resolved secrets for the node |
| POST | `/fleet/work/claim` | **Public** node token | `X-Org-Id`, bearer token, claim body | `ClaimWorkResponse` (task envelope or empty) |
| POST | `/fleet/worker/org-operation` | **Public** node token | `X-Org-Id`, bearer token, operation body | `WorkerOrgOperationResponse` |
| POST | `/fleet/runs/attachments/fetch` | **Public** node token | `X-Org-Id`, bearer token, attachment fetch body | Attachment bytes with original media type and filename |

`POST /fleet/proxy/:nodeId` forwards content requests to a worker node using `ProxyRequest` (`method`, `path`, optional `body` and `contentType`). Node-token routes authorize the node against the org header and bearer token inside their use cases (`heartbeat`, `work.claim`, `run.execute`, or secret allowlists); an invalid token returns the corresponding auth error.

## Profiles and placement

Execution profiles describe where agent runs execute. A profile has `id` (`uuid` or the system `local` profile), `name`, `system`, `nodeIds`, `isolation` (`host` default, or `container`), `dockerImage` (`null` unless container isolation), and `isDefault`. The detail response adds resolved `nodes` with `nodeId`, `nodeName`, `status`, and `role`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/fleet/profiles` | Session + `X-Org-Id` | — | `{ items, defaultProfileId }` |
| GET | `/fleet/profiles/:profileId` | Session + `X-Org-Id` | — | `ExecutionProfileDetail` |
| POST | `/fleet/profiles` | Session + `X-Org-Id` | `name` (trimmed, non-empty) | `201` `ExecutionProfile` |
| PATCH | `/fleet/profiles/:profileId` | Session + `X-Org-Id` | `name?`, `isolation?`, `dockerImage?`; container isolation requires non-null `dockerImage` | `ExecutionProfile` |
| PUT | `/fleet/profiles/:profileId/nodes` | Session + `X-Org-Id` | `nodeIds` (UUID array, no duplicates) | `ExecutionProfile` |
| PUT | `/fleet/profiles/default` | Session + `X-Org-Id` | `profileId` (`uuid` or `local`) | `204`/empty |
| DELETE | `/fleet/profiles/:profileId` | Session + `X-Org-Id` | — | `204` |
| GET | `/fleet/profiles/:profileId/queue` | Session + `X-Org-Id` | — | `{ items: PlacementQueueItem[] }` |

Each placement queue item reports `runId`, `threadId`, `profileId`, `createdAt`, `ageMs`, `priority` (1–4) and `effectivePriority`, `triggerKind` (`chat` | `issue` | `schedule` | `webhook` | `connector`), `triggerId`, `lastReason`, `attempt`, `expiresAt`, and `candidates[]` (`nodeId`, `eligible`, `reasons[]`, `activeClaims`).

## Provisioning jobs, doctor, and system skills

Provisioning and lifecycle operations are asynchronous: a `202` response returns a `HostJob` (`id`, `hostId`, `kind`: `provision` | `update` | `restart` | `uninstall`, `state`: `running` | `succeeded` | `failed`, `steps[]` with `state`: `pending`/`running`/`done`/`failed`/`skipped`, `logTail`, monotonic `seq`, optional `error`). Poll the job endpoint with `since` to fetch only newer log batches.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| POST | `/orgs/:orgId/hosts/:hostId/fleet/provision` | `fleet.manage` | `{ connectivity: "tunnel" (default) \| "direct", tunnelPort?, downloadMode: "remote" \| "upload", relayUrl?, serviceManager: "systemd-system" \| "systemd-user" \| "launchd" \| "manual", installPrefix?, docker? }` | `202` `HostJob` |
| POST | `/orgs/:orgId/hosts/:hostId/fleet/update` | `fleet.manage` | — | `202` `HostJob` |
| POST | `/orgs/:orgId/hosts/:hostId/fleet/restart` | `fleet.manage` | — | `202` `HostJob` |
| POST | `/orgs/:orgId/hosts/:hostId/fleet/uninstall` | `fleet.manage` | `{ removeData (default false), deleteConnection (default false) }` | `202` `HostJob` |
| GET | `/orgs/:orgId/hosts/:hostId/jobs/:jobId` | `fleet.read` | Query `since?` (non-negative integer seq) | `HostJob` |
| POST | `/host/system-skills/:name/restore` | Session or local-ops ticket (`source.write`) | Path `name` | `200` restore result for the named system skill |

## Backup and restore

Org backups are gzip archives with a manifest (`format: "harnesys-org-backup"`, version `2`) containing the org database digest and selected source data. Backup source selection is explicit: each source item lists `sourceId`, `name`, `hostId`, `path`, `kind` (`git`/`folder`/`cloud`), `layoutStatus` (`v2`/`legacy`/`missing`), `external`, `include`, `availableHere`, and `reason`.

| Method | Path | Access | Key inputs | Response |
| --- | --- | --- | --- | --- |
| GET | `/orgs/:orgId/backup` | `OrgAccessGuard` + `OrgUpdateGuard` (`org.update`) | — | gzip backup download (`Content-Disposition: attachment`) |
| GET | `/orgs/:orgId/backup/sources` | `OrgAccessGuard` + `OrgUpdateGuard` | — | `{ sources: SourceBackupSelection[] }` |
| PATCH | `/orgs/:orgId/backup/sources` | `OrgAccessGuard` + `OrgUpdateGuard` | `{ sources: [{ sourceId (uuid), include (boolean) }] }` (≥1) | `{ sources: SourceBackupSelection[] }` |
| GET | `/orgs/:orgId/database` | `OrgAccessGuard` + `OrgUpdateGuard` | — | SQLite org database download (`application/x-sqlite3`) |
| POST | `/orgs/restore` | Session (authenticated user) | Multipart form: `file` (backup archive bytes) or `archiveId` (staged upload), optional `externalRemap` JSON array of `{ from, to }` | `201` `MachineOrgEntry` |

`POST /orgs/restore` is not org-scoped; the authenticated user receives the imported organization entry. When source paths from another machine cannot be mapped automatically, the import fails with an external-path remap requirement and returns a staged `archiveId` that can be retried with `externalRemap`.

## Errors and validation

| Case | Status / code | Notes |
| --- | --- | --- |
| Missing or expired session | `401` | Global session guard rejects before the controller runs |
| Org header/path mismatch | `403` | `X-Org-Id header does not match organization in path` |
| Missing capability | `403` | Use cases raise `fleet.read`, `fleet.manage`, or `secret.write` capability errors |
| Org id missing on fleet/header route | `400`/org-id-required error | Raised by `OrgIdHeader`/`OrgIdRequiredException` |
| Invalid body/query | `400` validation error | Zod schemas reject bad names, ports, paths, UUIDs, host keys, duplicate node IDs, or container profiles without `dockerImage` |
| Missing host/route/token | `404` | Unknown host, job, node, invite, or promote token (`org-data.tgz` returns an empty `404`) |
| Ticket mismatch | `403` | Ticket org/action/host/node restrictions fail with explicit messages |
