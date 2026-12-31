---
title: "Versioning and compatibility"
order: 9
description: "How Harnesys versions releases and packages, what API and add-on compatibility means, how data migrations run, and how deprecations are signaled."
---

# Versioning and compatibility

## Release versioning

The application release version is synchronized across `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/Cargo.toml` (package `desktop`), `apps/server/package.json`, `apps/webui/package.json`, and `apps/cli/package.json` — currently `0.43.2`. Additional workspace packages version independently:

| Package | Version | Published by |
| --- | --- | --- |
| `@harnesys/sdk` | `1.8.0` | `sdk-v*` tag → npm public (`sdk-publish.yml`) |
| `@harnesys/create-addon` | `1.1.0` | `create-addon-v*` tag → npm public (`create-addon-publish.yml`) |
| `@harnesys/contracts` | `0.1.0` | Private workspace package (no separate release) |
| `@harnesys/brix` | `0.1.0` | Private workspace package |
| `harnesys` engine package | `0.3.0` | Private workspace package |
| `@harnesys/studio-shared` | `0.0.1` | Private workspace package |

Add-on packages carry their own semantic `version` (`^\d+\.\d+\.\d+$`) and `platform` major. Built-in add-ons use independent versions (for example `harnesys.github` `1.2.0`, `harnesys.notify-webhook` `1.1.0`).

**Release procedure (`bun run release <semver> [--dry-run]`):**

1. Rejects invalid semver (`X.Y.Z` or `X.Y.Z-prerelease`), a dirty working tree, an existing `v<version>` tag, stale user docs (`bun run docs:site`), or failing pre-release gates (`bun run gates --plain`) before any rewrite, so a failed check leaves version files and tags untouched.
2. Rewrites the five JSON files and the `version` key in `[package]` of `apps/desktop/src-tauri/Cargo.toml`, updates literal occurrences of the previous version in `apps/docs/content` to the new version, and validates docs structurally (the version bump is mechanical). The docs files, version files, and `Cargo.lock` are committed together; a validation failure restores all rewritten files.
3. Builds release notes in `.git/HARNESYS_TAG_EDITMSG` from `git log --no-merges` since the previous tag (`## What's Changed`, skipping `- release v…` commits, plus `Other improvements to the stability and security of the app.`).
4. Without `--dry-run`, opens the notes in `$EDITOR` (empty notes abort and restore files), runs `cargo update -p desktop` in `apps/desktop/src-tauri`, commits `release v<version>` with `HARNESYS_RELEASE_COMMIT=1` so the pre-commit hook does not rerun the full gate preflight it just passed, creates annotated tag `v<version>` with the notes, and pushes `HEAD` and the tag. Any failure before the release commit restores and unstages the version files. `--dry-run` prints notes/plan and restores files.

**Package releases (`bun run release:sdk <semver>`, `bun run release:create-addon <semver>`):**

`bun run release:sdk 1.8.0` bumps `packages/sdk/package.json`, updates the version row in this page, commits `release(sdk): 1.8.0`, creates annotated tag `sdk-v1.8.0`, and pushes `HEAD` and the tag to trigger `sdk-publish.yml`; `bun run release:create-addon <semver>` does the same for `@harnesys/create-addon` with `create-addon-v*` tags (`create-addon-publish.yml`). Both accept `--message <text>` to append a description, `--dry-run` to print the plan and restore files, and `--no-push` to commit and tag locally without pushing.

Run `bun run gates` without `--force` (or let `bun run release` run it as a preflight): it runs
the same checks as CI (lint, typecheck, tests, docs freshness/build, tool/skill checks and build
smoke), skips gates whose content fingerprint is fresh, and reruns only stale ones. Release-only
version fields in `package.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock` are normalized
out of fingerprints so committing a version bump does not invalidate every gate on the next run.
While editing, use scoped gates (`bun run gates --affected`, `--since <ref>`, `--scope <path>`,
`--only <selectors>`, or `plan --affected`) instead of the full suite; full gates are for the
operator before pushing/releasing and for CI. The pre-commit docs/catalog guard is installed
automatically by `bun install` (`postinstall`); `bun run docs:site:hooks` reinstalls it manually.

Pushing a `v*` tag triggers two workflows:

- **release.yml** builds server binaries + assets + `harnesys-SHA256SUMS` for `darwin`/`linux` × `x64`/`arm64`, desktop bundles (macOS `.app`/`.dmg`, Windows NSIS, Linux `.AppImage`/`.deb`), creates the GitHub release with generated notes, and uploads `latest.json` for the Tauri updater (platforms `darwin-aarch64`, `darwin-x86_64`, `windows-x86_64`, `windows-aarch64`, `linux-x86_64`, with signatures and download URLs).
- **docker-publish.yml** builds and pushes the multi-arch unified image `deploy/unified.Dockerfile` to `ghcr.io/harnesys/harnesys` and the split images `deploy/host.Dockerfile` / `deploy/web.Dockerfile` to `ghcr.io/harnesys/host` and `ghcr.io/harnesys/web` for `linux/amd64` and `linux/arm64`, each tagged `latest` and the semver version.

Security policy says fixes land in the latest release only and `latest`/newest `v*` tag are supported channels (`SECURITY.md`). Installation, update flows, and channel usage are in [Updates](/install/updates/) and [update](/cli/update/).

## API compatibility

- **No URL version prefix.** The host mounts routes under `/api` (`server.api.prefix: api`, `server.api.version` empty in `application.yml`), so the API is not versioned by path. Server, WebUI, and CLI are released as one application version; mismatched clients are not negotiated at the API layer.
- **Schemas are the contract.** `packages/contracts` defines the request/response Zod schemas used by both server and WebUI; the Brix OpenAPI generator exposes `/openapi.json`. Contract shape and validation errors are documented in [Contracts package](/api/contracts/) and [Errors](/api/errors/).
- **Error envelope is stable:** `statusCode`, `errorCode`, `message`, `path`, `timestamp`, optional `traceId`/`details` (see [Error code reference](/reference/error-codes/)).
- **Add-on compatibility (`checkCompatibility`):** host supports platform major `1` (`HOST_PLATFORM_MAJOR`). A package is rejected with `platform_unsupported:<n>` for other majors, `feature_missing:<feature>` for any manifest `features` not in host features, `family_unknown:<family>/<id>` for non-optional unknown families, and `descriptor_version_unsupported:<family>/<id>@<v>` for unsupported descriptor versions. Optional contributions with unknown families or versions are listed in `skipped` instead of rejecting. Handshake `initialize` passes `platform`, `host.version`, `host.features`, `experimental[]`, and `deprecations[]` to the add-on.
- **Plugin formats:** Agent Plugins manifests declare `$schema: https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`; a different declared schema fails with `unsupported_schema_version`. Claude-compatible plugins use `.claude-plugin/plugin.json` / `.mcp.json` with the compatibility layering and diagnostics described in [Plugins](/integrations/plugins/).
- **SDK:** `@harnesys/sdk` is published independently under MIT with its own `sdk-v*` release workflow; its protocol platform constant is `1` (`PROTOCOL_PLATFORM`). Use the SDK version matching the add-on platform/host you target.
- **Desktop updater:** requires semver release tags; builds without `TAURI_SIGNING_PRIVATE_KEY` (or `keys/updater.key`) disable updater artifacts and cannot auto-update.

## Data migrations

### Organization database (SQLite)

Each organization's `org.db` has an `org_schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT)` ledger. On open:

1. `assertOrgSchemaSupported` compares the lexicographically greatest applied version to the greatest known version; a newer stored version fails with HTTP 503 `ORG_SCHEMA_VERSION_UNSUPPORTED` (`Org <id> uses schema version X, newer than this server supports Y. Update Harnesys or restore this org's backup before serving it.`). This blocks older binaries from serving a newer database.
2. Pending migrations from `ORG_SQLITE_MIGRATIONS` (versions like `0042_actors` through current `0101_feeds_archive` entries) run in order inside `BEGIN IMMEDIATE`; migrations marked `destructive` disable foreign keys during the step, may have a `prepare` phase, and are validated with `PRAGMA foreign_key_check` before recording the version. A failure rolls back the transaction.
3. Before destructive migrations, `backupOrgDatabase` runs `VACUUM INTO org.db.bak-<timestamp>` and keeps the newest `ORG_MIGRATION_BACKUP_KEEP = 3` backups. Backup failure aborts with `503 ORG_MIGRATION_BACKUP_FAILED`.

Machine and identity SQLite databases also run idempotent schema migrations on open (column/table checks in `machine-sqlite`/`identity-sqlite`).

### Organization database (PostgreSQL)

`runPostgresMigrations` uses a per-database ledger table (`version`, `applied_at`), takes a transaction-scoped advisory lock (`pg_advisory_xact_lock`), checks the stored newest version against the newest supported one (same `503 ORG_SCHEMA_VERSION_UNSUPPORTED` behavior), and applies pending migrations in order within the transaction. Migration sets cover identity, machine, core org, add-ons, fleet, workflows, eval, feeds, notifications, etc. (`postgres-*-migrations.ts`).

### Add-on data migrations

An add-on declaring `data: { migrations: "<dir>" }` gets per-org `data.db` migrated by the host. Migration files match `^(\d{4})_[a-zA-Z0-9_-]+\.sql$`, apply in numeric order, and update `PRAGMA user_version`. If the database's `user_version` is newer than the package's last migration, migration fails before any backup with `migration_failed` (HTTP 409, message starts `database schema is newer than the addon package`); if a pending migration fails, the host restores the pre-migration backup and throws `migration_failed` (HTTP 500). Backups are stored in `<org data>/addons/<addonId>/backups/<timestamp>.db` (default keep 3). Add-on upgrades that expand permissions stop for consent (`needs_consent`, 409) before running new code.

### Presets, boards, plugins, workflows

- Agent presets: `preset.json` has `formatVersion: 1`, `kind: "harnesys.agent-preset"`; board presets have `formatVersion: 1`, `kind: "harnesys.board-preset"`; board import documents are `harnesys.board` version `1` or `2` (v2 adds embedded workflow snapshots). Unsupported versions fail validation.
- Workflow definitions store immutable published versions; runs pin a version id/number. Amendments are recorded as amendments and can be saved as a new version.
- Plugin manifests track `declaredSchema`; plugin supported schema versions `1.0.0` for Agent Plugins and the Claude compatibility schema handled by `schema-loader`.

## Deprecations

There is no separate API deprecation header or sunset policy in the code. Deprecation is signaled per surface:

- **Add-on handshake:** `initialize.params.deprecations` is a string array passed from the host to the add-on; `experimental[]` lists experimental host features.
- **Hook events:** `UNSUPPORTED_HOOK_EVENTS` lists Claude/plugin hook events recognized in plugin files but not executable natively (`FileChanged`, `Setup`, `UserPromptExpansion`, `MessageDisplay`, `TeammateIdle`, `TaskCreated`, `TaskCompleted`, `WorktreeCreate`, `WorktreeRemove`, `ConfigChange`, `CwdChanged`, `DirectoryAdded`, `InstructionsLoaded`, `StopFailure`, `PreModelSwitch`, `PostModelSwitch`, `Elicitation`, `ElicitationResult`); native agent hooks are limited to the 19 `HOOK_EVENT_NAMES` in [Events](/reference/events/).
- **Tool parameters:** `wait`'s legacy signal mode is marked `DEPRECATED` in tool text in favor of event subscriptions/background reports; `assigneeAgentId` is a deprecated alias for canonical `assigneeActorId` on issue tools; `agents_spawn_legacy` exists only as a compatibility tool name for the current spawn contract and is unavailable in placed/fleet runs.
- **Legacy fields and formats:** legacy source layout/backup formats are rejected with explicit codes (`LEGACY_LAYOUT_UNSUPPORTED`, `LEGACY_BACKUP_UNSUPPORTED`); permissions with legacy operation keys are rejected rather than migrated.
- **Runtime config compatibility:** old stored config keys are read alongside new ones where the code supports both (for example compaction `compaction`/`compactionJson`, skill frontmatter `when_to_use`/`whenToUse` and `disable-model-invocation`/`disableModelInvocation`). Prefer the current names documented in [File formats](/reference/formats/).
