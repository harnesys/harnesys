---
title: "Data paths"
order: 0
description: "Filesystem layout of HARNESYS_HOME: host config, databases, organization data, skills, plugins, logs, caches, keys, and backups."
---

# Data paths

Every host and CLI path is rooted at `HARNESYS_HOME`. The host resolves `HARNESYS_HOME` (trimmed, `path.resolve`) and falls back to `~/.harnesys`; the CLI and browser pack use the same rule. Docker images set `HARNESYS_HOME=/data` and mount a volume or host directory there. The dev stand uses `~/.harnesys-dev` by default via `DEV_HARNEYSYS_HOME` (spelled `DEV_HARNEYSYS_HOME` in the scripts). The desktop sidecar uses `~/.harnesys` unless `HARNESYS_HOME` is set.

Directories created by the host use mode `0700`; secret/identity files use `0600`. Organization and registry IDs are checked for `..`, `/`, and `\` before being joined into paths.

## HARNESYS_HOME layout

```text
~/.harnesys/
├── config.json                  # host identity (0600)
├── machine.json                 # local organization registry (0600)
├── machine.db                   # machine settings, presets, EULA (SQLite / Postgres)
├── identity.db                  # users, sessions, memberships, capability grants
├── master.key                   # vault master key, base64 32 bytes (0600)
├── push-vapid.json              # generated Web Push VAPID keys (0600)
├── session.json                 # CLI relay session (0600)
├── version                      # written by install.sh when HARNESYS_VERSION is set
├── orgs/<orgId>/
│   ├── org.db                   # organization database (+ org.db.bak-* migration snapshots)
│   ├── settings.json            # legacy org settings snapshot
│   ├── mcp.json                 # org MCP servers
│   ├── lsp.json                 # org LSP configuration
│   ├── skills/                  # org skills, one directory per skill with SKILL.md
│   ├── plugins/                 # org plugins
│   ├── plugins-data/            # plugin data directories
│   └── threads/<threadId>/      # per-thread files, attachments, tool-outputs, .runtime
├── data/orgs/<orgId>/
│   ├── sources/Workspace/       # default Workspace source
│   ├── skills-staging/          # skill install staging
│   └── addons/<addonId>/        # data.db, files/, logs/
├── nodes/<orgId>.json           # enrolled worker identity (0600)
├── add-ons/
│   ├── <addonId>/<version>/     # installed add-on packages
│   ├── addons.lock.json         # package lock
│   ├── .staging/, .extract/     # install staging/extraction
│   └── ...
├── marketplaces/<registryId>/   # synced plugin marketplace checkouts
├── skills/                      # system skills seeded from bundled assets
├── presets/agents/, presets/modes/  # seeded system presets
├── run/                         # runtime dir (SSH control sockets); may fall back to temp
├── logs/                        # service/host log directory
├── tools/                       # managed agent-browser CLI and browser credential plugins
├── engines/                     # managed browser engine installs and allowlist
├── browser-profiles/<engineId>/ # headed browser profiles
└── browser-artifacts/<session>/ # browser screenshots/downloads (auto-deleted after 7 days)
```

`config.json` shape: `{ "host": { "id", "name", "listen", "token", "publicOrigin"? } }`. `listen` is derived from the configured server port as `127.0.0.1:<SERVER_PORT>`; `publicOrigin` comes from `PUBLIC_URL` or an existing value, with trailing slashes stripped. Missing/corrupt files are recreated with defaults (random UUID id/token, hostname name).

`machine.json` shape: `{ "version": 1, "orgs": [{ "orgId", "name", "description", "color?", "role": "relay" | "worker", "relayUrl"? }], "activeOrgId": <uuid|null> }`. Writes are atomic (`.tmp` then rename) with mode `0600`.

`nodes/<orgId>.json` worker identity: `{ "orgId", "nodeId", "nodeName", "role": "worker", "relayUrl", "token", "ticketKey" }`. A relay organization on its own machine has no identity file for that org.

`session.json` is the CLI relay session documented in [Session files](/cli/sessions/). `master.key` holds a base64-encoded 32-byte key; `HARNESYS_MASTER_KEY` (base64) overrides it. If absent, the server generates a key on first use with mode `0600`. `push-vapid.json` holds generated VAPID keys unless `HARNESYS_VAPID_PUBLIC_KEY` and `HARNESYS_VAPID_PRIVATE_KEY` are set.

## Organization data

Each organization has two directories:

- **`orgs/<orgId>/`** — configuration and metadata: `org.db` (or Postgres tables in Postgres mode), legacy `settings.json`, `mcp.json` (`{ "mcpServers": { ... } }`), `lsp.json`, `skills/<skill>/SKILL.md` plus supporting files, `skill-history/<skill>/<version>.json` version snapshots, `skill-proposals/<id>.json` pending/reviewed skill update proposals, `plugins/` and `plugins-data/`, and `threads/<threadId>/`. Thread directories hold `attachments/<attachmentId>/<file>`, `tool-outputs/`, and `.runtime/`; file access rules treat attachments and tool-outputs as read-only and `.runtime` as denied.
- **`data/orgs/<orgId>/`** — mutable data: `sources/Workspace` is the default source created with the organization (unless an existing folder was chosen); `skills-staging/` is used during skill installs; `addons/<addonId>/` holds each installed add-on's `data.db`, `files/`, and `logs/`. Add-on data quotas are declared per manifest (`data.quotaMb`).

Source materializations for attached folders or git worktrees may live outside the org data dir (at the source path), and are recorded as external paths in backups. Two source paths name the same root when their identity keys match: Unicode NFC, `\` folded to `/`, then lowercased, so `C:\Users\Mike\Repo` and `c:/users/mike/repo` are one source root. Temporary org backup/export work directories are created under the OS temp directory (`harnesys-org-backup-*`, `harnesys-org-db-*`) and cleaned after about two minutes. See [Backup and restore](/install/backup/) for archive format, source selection, restore rules, and path remapping.

## SQLite databases

In the default SQLite mode (`STORAGE=sqlite` or neither `STORAGE` nor `DATABASE_URL` set), the host keeps three SQLite families:

| File | Scope | Contents |
| --- | --- | --- |
| `identity.db` | machine | Users, password hashes, login attempts, sessions/refresh families, invites, identity links, memberships, capability grants |
| `machine.db` | machine | Machine settings, system/user presets, EULA consent, plugins, machine-level data |
| `orgs/<orgId>/org.db` | per organization | Agents, threads, runs, issues, boards, workflows, automations, knowledge index metadata, vault entries, fleet nodes/invites, add-ons, usage, etc. |

SQLite connections run with `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`, `cache_size=-8000` (about 8 MiB), `mmap_size=268435456`, and `wal_autocheckpoint=1000`. Before destructive org migrations the host snapshots `org.db` with `VACUUM INTO org.db.bak-<ISO timestamp>` and keeps the newest `ORG_MIGRATION_BACKUP_KEEP = 3` snapshots. Organization databases are migrated on open; failures raise `ORG_MIGRATION_BACKUP_FAILED` / migration errors.

In PostgreSQL mode (`STORAGE=postgres` with `DATABASE_URL`), identity, machine, and per-org tables are stored in Postgres instead of the three SQLite files. Source files, workspaces, add-on `data.db` files, skills, plugins, logs, and keys remain under `HARNESYS_HOME`. `STORAGE=sqlite` always wins over `DATABASE_URL`; `STORAGE=postgres` without `DATABASE_URL` is a boot error.

## Skills and plugins

- **System skills:** seeded from bundled `assets/skills` into `<home>/skills`; the seed syncs/removes system entries by version hash. Bundled assets resolve from `HARNESYS_BUNDLED_ASSETS`, else `<execDir>/assets`, else the source `apps/server/assets`.
- **Host-agent skills:** read from `~/.agents/skills`.
- **Org skills:** `<home>/orgs/<orgId>/skills/<name>/SKILL.md`; installs from git are staged/sidecar-tracked and visible with origin `org`. Skill versions live under `orgs/<orgId>/skill-history/<name>/<version>.json` and skill update proposals under `orgs/<orgId>/skill-proposals/<id>.json`.
- **Source skills:** discovered under attached source roots (`SKILL.md` directories); origins include `source`, `host`, `plugin`, `system`, and `org`.
- **Plugins:** org plugins live under `orgs/<orgId>/plugins/` with data under `orgs/<orgId>/plugins-data/`; plugin marketplaces are cloned to `<home>/marketplaces/<registryId>`. Plugin manifests may declare `HARNESYS_STUDIO_EXTENSION_DIR = com.harnesys.studio` namespaces.
- **Add-ons:** packages are installed under `<home>/add-ons/<id>/<version>/` with a lock at `add-ons/addons.lock.json`; bundled add-ons are served from `HARNESYS_ADDONS_DIR` (or `<bundled assets>/add-ons`, or the source `add-ons/` directory) and copied into the same package layout when installed. Org-level data is under `data/orgs/<orgId>/addons/<addonId>/`.
- **Presets:** system presets are seeded under `<home>/presets/agents` and `<home>/presets/modes`; user presets are stored in `machine.db` / Postgres.

## Logs and caches

- **Application log:** `logging.file.path` in `application.yml` is `logs/app.log`, resolved relative to the process working directory (not automatically under `HARNESYS_HOME`). It rotates at `maxSizeBytes` (10 MiB) keeping `maxFiles` (5) files as `logs/app.log.1` … `logs/app.log.4`; console output goes to stdout with pretty formatting unless `NODE_ENV=production` (JSON lines). `logging.level` defaults to `info` (`silent` when `NODE_ENV=test`).
- **Service logs:** SSH-provisioned/installer-managed host services write `<host home>/.harnesys/logs/host.log` and environment `<host home>/.harnesys/host.env`; systemd unit `harnesys-host.service` or launchd label `com.harnesys.host`.
- **Add-on logs:** `<home>/data/orgs/<orgId>/addons/<addonId>/logs/`.
- **Runtime sockets:** `<home>/run/` contains SSH control sockets. If the joined path would exceed the 100-byte Unix socket limit, the host uses `/tmp/harnesys-<uid>-<sha1(home)[0..7]>/run` (or `os.tmpdir()` if `/tmp` is absent) and logs a warning; if that is also too long, startup fails and asks for a shorter `HARNESYS_HOME`.
- **Browser pack caches:** all browser caches follow `HARNESYS_HOME` (default `~/.harnesys`): agent-browser CLI and credential plugins under `<home>/tools/`, managed engines under `<home>/engines/`, headed profiles under `<home>/browser-profiles/<engineId>/`, and screenshots/downloads under `<home>/browser-artifacts/<session>/`.
- **Ripgrep staging:** the dev/desktop scripts cache ripgrep under `<repo>/.cache/ripgrep/<version>/<target>/` unless `HARNESYS_RIPGREP_CACHE` overrides it; `HARNESYS_RIPGREP_BIN` overrides the binary path at runtime.
- **Thread job output:** shell job outputs are written to `<cwd>/.harnesys/job-outputs` in the run workspace and capped at 64 MiB per output file. `.harnesys` is also the project metadata directory excluded from grep and blocked by path rules.
- **Desktop window state:** the Tauri app stores `window-state.json` in its OS app config directory (identifier `com.mikestotik.harnesys`), not in `HARNESYS_HOME`.
- **Desktop sidecar log:** the Tauri shell writes `host-sidecar.log` in the OS app log directory for `com.mikestotik.harnesys` (macOS: `~/Library/Logs/com.mikestotik.harnesys/host-sidecar.log`), reset on each sidecar spawn. It is surfaced in the unreachable screen and **Settings → Updates → Host log**.

## Backups

- **Organization backup archive:** downloaded from `GET /api/orgs/:orgId/backup` as `harnesys-org-<slug>-<YYYYMMDD-HHMMSS>.tar.gz`, built from `manifest.json`, `org.db`, and `data.tgz` in a temp directory. The manifest has `format: "harnesys-org-backup"`, `version: 2`, origin host id and data dir, SHA-256 digests/sizes for `org.db` and `data.tgz`, and included sources with worktree lists. `GET /api/orgs/:orgId/database` exports only `harnesys-org-db-<slug>-<YYYYMMDD-HHMMSS>.db`.
- **Migration snapshots:** `orgs/<orgId>/org.db.bak-<timestamp>`, newest 3 retained.
- **Vault key:** `master.key` (or `HARNESYS_MASTER_KEY`) is not included in exports. Restoring encrypted vault entries on another host requires the same key.
- **Fleet promote transfer:** promotion fetches `org.db` and `org-data.tgz` from the source relay (`GET /api/fleet/promote/:token/org.db` and `/org-data.tgz`); the target must retain both the organization database and `data/orgs/<orgId>` (doctor flags a relay org whose data dir is missing).

The full backup and restore workflow, UI labels, and restore validation are documented in [Backup and restore](/install/backup/).
