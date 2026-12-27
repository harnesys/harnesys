---
title: "Backup and restore"
description: "Where Harnesys stores data, how organization backup archives and database exports work, restore rules and path remapping, migrations, and moving hosts."
order: 8
---

# Backup and restore

## What is stored where

The host stores state under `HARNESYS_HOME` (default `~/.harnesys`; `/data` in Docker). Files are
created with restrictive permissions (`0700` directories, `0600` secrets).

| Path | Contents |
| --- | --- |
| `config.json` | Host identity: `id`, `name`, `listen`, `token`, optional `publicOrigin` (`0600`). |
| `machine.json` | Local organization registry: `orgs[]` (org id, name, role `relay`/`worker`, optional relay URL, description, color) and `activeOrgId` (`0600`). |
| `machine.db` | Machine settings: system/user presets, EULA consent, plugins, and machine-level data (SQLite; Postgres in Postgres mode). |
| `identity.db` | Users, password hashes, login attempts, sessions/families, memberships and capabilities (SQLite; Postgres in Postgres mode). |
| `orgs/<orgId>/org.db` | Per-organization database: agents, threads, runs, issues, boards, workflows, automations, knowledge index metadata, vault entries, fleet nodes/invites, etc. |
| `orgs/<orgId>/settings.json` | Organization settings snapshot (cached/mirrored alongside the org DB). |
| `orgs/<orgId>/mcp.json`, `lsp.json`, `plugins/`, `plugins-data/`, `skills/`, `threads/<threadId>/` | Org-level MCP/LSP config, plugins and data, org skills, thread files. |
| `orgs/<orgId>/*.bak-*` | SQLite migration snapshots of `org.db` (newest three kept). |
| `data/orgs/<orgId>/sources/Workspace` | Default `Workspace` source files created with the organization. |
| `data/orgs/<orgId>/skills-staging/` | Staging area for skill installs. |
| `nodes/<orgId>.json` | Worker identity for this machine: relay URL, node id, node name, role, token, ticket key (`0600`). Relay machines do not have this file for their own orgs. |
| `master.key` | Generated 32-byte vault master key, base64, `0600`. Overridden by `HARNESYS_MASTER_KEY`. |
| `push-vapid.json` | Generated Web Push VAPID public/private keys (`0600`), unless provided by environment. |
| `marketplaces/` | Installed marketplace registry content. |
| `run/` | Runtime sockets (may fall back to a short temp directory if the home path is too deep for Unix socket paths). |
| `logs/` | Host/launcher logs; the Brix app log defaults to `logs/app.log` relative to the working directory with size rotation. |

In PostgreSQL mode (`STORAGE=postgres` + `DATABASE_URL`), identity, machine, and per-org tables
live in Postgres instead of `identity.db`, `machine.db`, and `org.db`; source files, workspaces,
add-on `data.db` files, skills, plugins, logs, and keys still live in `HARNESYS_HOME`.

## Organization backup

On a relay machine, a member with organization update permission can open **Settings → General →
Backup & restore** (the section appears for relay orgs when the user has `org.update`). It offers:

- **Download backup** — streams a `.tar.gz` named
  `harnesys-org-<slug>-<YYYYMMDD-HHMMSS>.tar.gz`. The archive is built from:
  - `manifest.json` with format `harnesys-org-backup`, version `2`, creation time, org id/name,
    origin host id, origin data directory, sizes and SHA-256 digests for `org.db` and `data.tgz`,
    and the included source entries (`sourceId`, `name`, `hostId`, `path`, `kind` git/folder/cloud,
    `include: true`, and listed worktrees);
  - `org.db` — a consistent snapshot of the organization database (SQLite snapshot; in Postgres
    mode the org DB is snapshotted into a SQLite artifact for the backup);
  - `data.tgz` — the packed source files from the included sources and worktrees materialized on
    this host (including the default `Workspace`), plus other organization data files under the
    org data directory that are not inside materialized source/worktree paths.
- **Backup sources** — a table of sources on the relay host. The default source is always
  included (`Always included`). Other sources available on this host can be toggled in the
  archive and changes saved with **Save** or discarded. Sources on another host or with `ssh`
  distribution are labeled `remote path — back up on the host` and cannot be included here; missing
  paths show **Path not found, back up on the host**. If the default workspace materialization is
  broken on this host, the row warns and offers **Retry** (repairs the workspace source).
  Sources are packed from their fully materialized local paths on the host running the backup.
- **Download database** — downloads only a database snapshot named
  `harnesys-org-db-<slug>-<YYYYMMDD-HHMMSS>.db` (no source files or manifest). The snapshot is a
  SQLite artifact (in Postgres mode it is exported from the org tables). This is for inspection
  or manual SQLite tooling; the UI restore flow expects a full backup archive.

API equivalents under `/api/orgs/:orgId` (guarded by organization access and update checks):
`GET /backup`, `GET /backup/sources`, `PATCH /backup/sources` with
`{ sources: [{ sourceId, include }] }`, `GET /database`, and `POST /api/orgs/restore` (multipart
form with `file` or staged `archiveId`, plus optional `externalRemap` JSON array of
`{ from, to }`).

**Secrets:** the organization database holds encrypted vault entries, but the encryption key is
the machine master key, not part of the archive. Restoring on another machine requires the same
`master.key` (or `HARNESYS_MASTER_KEY`), or vault secrets will remain undecryptable. Back up the
master key securely alongside archives if you intend to restore elsewhere.

**Archive temp cleanup:** export work directories are scheduled for cleanup roughly two minutes
after the request (`scheduleCleanup` with a 120 s timer); download the archive when prompted.

## Restoring

In **Settings → General → Backup & restore**, click **Restore from archive** and choose a
`.tar.gz`/`.tgz` archive. After confirmation, the server runs `POST /api/orgs/restore`:

1. **Validation.** The server extracts the archive into a temporary directory, requires
   `manifest.json`, rejects manifest versions other than `2` (older backups report a legacy
   unsupported error), validates the manifest against the Zod schema, checks `org.db` size and
   SHA-256 against the manifest, verifies `data.tgz` the same way, and checks that the org id is
   not already registered or present on disk. The database is opened and checked for readable
   organization row (exactly one), SQLite `integrity_check`, and foreign-key checks; the org id
   inside must match the manifest id. Missing `data.tgz` is rejected.
2. **Registration.** The restored org is registered as a new local organization with its
   original id and name (role `relay`), the current user is added as owner, the local default
   execution profile is created, and the default workspace source is ensured. The restoration is
   aborted and files discarded if any step fails.
3. **Path rebinding.** If source paths in the archive were outside the org data directory or
   belonged to another host/origin, restore reports `ExternalPathRemapRequiredException` and
   stages the uploaded archive by a SHA-256 archive id in the host home (`restore-staging`). The
   UI opens a remap dialog asking you to map old paths to new paths; resubmitting with
   `externalRemap` retries using the staged archive id. Staged archives are removed after a
   successful restore.
4. **Index rebuild.** Vector knowledge sources are reindexed after restore.

If an organization with the same id already exists on the machine, the restore conflicts; delete
or rename the existing org first (the UI confirm dialog states this). Restoring does not overwrite
an existing organization.

## Upgrading and migrations

- **SQLite:** schema migrations run when an organization database is opened. Migrations that
  change schema call `backupOrgDatabase`, which executes `VACUUM INTO 'org.db.bak-<timestamp>'`
  in the same directory and prunes older snapshots beyond three. Add-on database migrations create
  a backup in the add-on's `backups/` directory and restore it if a migration fails. Keep these
  `.bak-*` files out of source-control or client sync; they are host-side recovery points.
- **PostgreSQL:** identity, machine, and org migrations are applied through a migration ledger at
  startup; migration failures abort startup for that schema. Use standard Postgres backups
  (`pg_dump`/volume snapshots) for this data.
- **Backup format:** archives are versioned (`ORG_BACKUP_VERSION = 2`). Legacy backups are rejected
  with `LegacyBackupUnsupportedException`; there is no in-app converter.
- **Upgrade order:** back up first (organization archives plus host volume/DB snapshot and master
  key), update the binaries/images/desktop app, then start the new host to apply migrations.
  Downgrade migrations are not provided — restore the pre-upgrade backup to go back. See
  [Updates](/install/updates/) and [Versioning](/reference/versioning/).

## Moving hosts

**Move the whole host** (all organizations, accounts, settings, keys):

1. Stop the host (quit the desktop app, stop the service/container).
2. Copy the entire `HARNESYS_HOME` (or Docker `/data` mount) including `master.key`,
   `push-vapid.json`, `config.json`, `machine.json`, databases, and workspaces. Keep permissions
   (`0600` on secrets).
3. If using PostgreSQL, dump/restore the database (`pg_dump`/`pg_restore` or volume snapshot) and
   point `DATABASE_URL` at the new server; keep the same host data directory alongside it.
4. Start the host on the destination and verify with `harnesys host doctor` (checks permissions,
   org DB presence, worker identities, relay reachability) and health endpoints.

**Move one organization** to a new machine with the UI archive:

1. Download the organization backup on the source relay.
2. On the destination host, copy the same `master.key` (or set the same `HARNESYS_MASTER_KEY`) if
   encrypted secrets should be usable, then use **Restore from archive** in the UI. The restored
   org keeps its original id and name; you become its owner.
3. Sources that lived on other hosts or at external paths trigger the remap dialog; point them
   at the destination locations or keep them as external paths. Remote/SSH sources are not packed
   into the archive and must be reattached on their hosts.
4. Worker identities (`nodes/<orgId>.json`) are local to each worker and are not part of the
   organization archive. Re-pair workers with a fresh invite, or use relay promotion/retarget
   flows if you are moving the relay role rather than creating a copy. See
   [Pairing workers](/install/server/#pairing-workers) and [Fleet](/fleet/relay/).
