---
title: "Updates"
description: "How the desktop app, Docker deployments, and CLI updates work, what release artifacts and tags are published, and upgrade compatibility rules."
order: 7
---

# Updates

## Desktop auto-update

The desktop app checks the Tauri updater endpoint
`https://github.com/harnesys/harnesys/releases/latest/download/latest.json`. The release workflow
generates `latest.json` with `version`, `notes`, `pub_date`, and signed platform entries for
`darwin-aarch64`, `darwin-x86_64`, `windows-x86_64`, `windows-aarch64`, and `linux-x86_64`.

- **Auto update toggle:** **Settings → Updates → Auto update**. Default on; stored in
  `localStorage` (`harnesys.app-update.auto`). When off, the app does not check on startup, but
  **Check for updates** works manually.
- **Install flow:** when a newer version is available, a toast shows the release preview; open
  **Settings → Updates** or click **Update**. The app invokes `stop_host` to stop the sidecar,
  then downloads and installs through the updater plugin, showing progress. When ready it shows
  **Restart to update**; **Restart** relaunches the app.
- **Signing:** artifacts are signed with the updater signing key; the matching public key is
  embedded in `tauri.conf.json`. Builds created without `TAURI_SIGNING_PRIVATE_KEY` (or
  `keys/updater.key`) disable updater artifacts and cannot auto-update.
- **Platform note:** `latest.json` lists AppImage for `linux-x86_64`; the `.deb` package has no
  updater entry and must be upgraded by installing the new package. The desktop updater replaces
  the app and its bundled `harnesys-host` sidecar; your `~/.harnesys` data stays in place and
  migrations run when the new host boots.

See [Desktop app](/install/desktop/) for downloads and data locations.

## Docker updates

Images are published on `v*` tags with `latest` and the semver version (without `v`) for
linux/amd64 and linux/arm64: the unified image `ghcr.io/harnesys/harnesys`, and the split images
`ghcr.io/harnesys/host` and `ghcr.io/harnesys/web`.

```bash
docker compose -f deploy/docker-compose.unified.yml pull
docker compose -f deploy/docker-compose.unified.yml up -d
```

For the source-built split stack (`deploy/docker-compose.yml`), rebuild and recreate:

```bash
docker compose -f deploy/docker-compose.yml build --pull
docker compose -f deploy/docker-compose.yml up -d
```

For `deploy/docker-compose.host.yml` (also built from source) run
`docker compose -f deploy/docker-compose.host.yml build --pull && docker compose -f
deploy/docker-compose.host.yml up -d`. The unified Compose service sets `pull_policy: always`;
pinning `ghcr.io/harnesys/harnesys:<version>` makes updates explicit. `deploy/docker-compose.image.yml`
uses the published `ghcr.io/harnesys/host:latest` and `ghcr.io/harnesys/web:latest` images; pull
them with `docker compose -f deploy/docker-compose.image.yml pull && docker compose -f
deploy/docker-compose.image.yml up -d`.

Data survives recreation through the `/data` volume or `HARNESYS_DATA_DIR` bind mount and the
`harnesys-postgres` volume. Keep the same volumes and master key (`/data/master.key` or
`HARNESYS_MASTER_KEY`) across updates. Back up before upgrading; see
[Docker upgrades](/install/docker/#upgrades).

Server installs (Docker or binaries) do not self-update from the browser. The desk shows a
persistent toast and release notes when a newer GitHub release exists (the host announces it over
SSE; the desk also reads the latest GitHub releases for the Updates pane) and tells you to use
`docker compose pull && docker compose up -d` or `harnesys update`.

## CLI self-update

The CLI exposes:

```bash
harnesys update [--repo <owner/name>]
```

Behavior as implemented in `apps/cli/src/update.ts`:

1. **Binary location.** It only runs from a compiled install (a Bun compiled binary, detected by
   `$bunfs` in `Bun.main`) or when `HARNESYS_BIN_DIR` is set; otherwise it exits with *not a
   compiled install*. It updates whichever of `harnesys`, `harnesys-host`, and `harnesys-web`
   exist in that directory (including the running CLI binary itself); if none exist it exits with
   *nothing to update*.
2. **Release lookup.** Repository precedence is `--repo`, then `HARNESYS_REPO`, then
   `harnesys/harnesys`. It queries `GET /repos/<repo>/releases/latest` on the GitHub API with a
   15-second timeout. A 404 reports no releases published.
3. **Version comparison.** Current CLI package version is compared as numeric semver against the
   release `tag_name`; if the latest is not newer, it prints
   `harnesys: already on the latest version (<version>)`.
4. **Download and verify.** It requires the release `harnesys-SHA256SUMS` asset and verifies every
   downloaded binary, `harnesys-assets-<os>-<arch>.tar.gz`, and `client-dist.tar.gz` against it.
   A missing checksum file or missing entry aborts the update without verifying only a subset.
   It requires the matching `harnesys-<os>-<arch>`, `harnesys-host-<os>-<arch>`,
   `harnesys-web-<os>-<arch>` assets for the binaries present, plus the assets archive and the
   WebUI archive; the archives must contain `assets/add-ons/` and `dist/index.html`
   respectively. Any error cleans up staging and leaves binaries untouched.
5. **Swap.** Staged binaries are chmod `0755` and renamed over the targets (this includes the
   running `harnesys` CLI binary on Linux/macOS); `assets/` and `web/` are replaced with a
   backup-and-restore swap (`<dir>.backup-<pid>`) so a failed swap restores the old directory.
6. **Restart.** On Linux, if `systemctl --user` exists and `harnesys-host.service` and/or
   `harnesys-web.service` are active, it restarts them; a failed restart exits with an error.
   Otherwise it prints the manual commands (`systemctl --user restart harnesys-host harnesys-web`
   or `docker compose pull && docker compose up -d`).

The command replaces the `harnesys` CLI binary, `harnesys-host`, `harnesys-web`, the bundled
`assets/` payload, and the WebUI in `<binDir>/web/dist`. Updates run as the user who owns the
install directory. Docker deployments update by pulling images instead.

## Release channels

- **Source and release tags:** releases are created from `v*` tags; `bun run release <semver>`
  bumps the version in desktop/server/webui/cli packages, `tauri.conf.json`, and
  `Cargo.toml`, commits and tags. The workflow publishes server binaries for four targets, the
  desktop installers, `client-dist.tar.gz`, `harnesys-SHA256SUMS`, and `latest.json`.
- **Desktop channel:** Tauri updater points at the **latest** GitHub release's `latest.json`.
- **Container channel:** `ghcr.io/harnesys/harnesys:latest` (unified) plus `ghcr.io/harnesys/host:latest` and
  `ghcr.io/harnesys/web:latest` (split) track the latest `v*` tag; semver tags pin versions.
- **No separate beta/nightly channel** is defined in the repository configuration; prerelease
  tags are not used by the desktop endpoint (it fetches `releases/latest`, which GitHub treats as
  the latest non-prerelease) or the CLI update endpoint.

## Upgrade compatibility

- **SQLite migrations:** applied when a database is opened. Org migrations that rewrite schema
  snapshot the database first with `VACUUM INTO` to `org.db.bak-<timestamp>` in the org
  directory and keep the three most recent backups. Add-on migrations similarly back up an add-on
  database into a `backups/` directory and restore it if a migration fails.
- **PostgreSQL migrations:** tracked in a migrations ledger and run at host startup for identity,
  machine, and org schemas. The bundled database is `pgvector/pgvector:pg18`; upgrading the
  PostgreSQL major version requires a proper dump/restore, not just swapping the image tag.
- **Backups across versions:** organization backup format is `harnesys-org-backup` version `2`.
  Restore rejects older or unknown manifest versions with a legacy/unsupported error. Take a fresh
  backup with the version you are running before upgrading if you might need to restore an old
  archive.
- **No downgrade migrations.** Migrations are forward-only. To go back to an older release, restore
  a pre-upgrade backup or keep the previous volume/binary snapshot. The desktop app stops the
  sidecar before replacing it.
- **Configuration quirks:** `OWNER_PASSWORD` is honored only while no users exist; after that it is
  ignored. `STORAGE=sqlite` always wins over `DATABASE_URL`; unknown `STORAGE` values fail boot.
  Vault entries remain tied to the master key: moving or restoring data requires the same
  `master.key`/`HARNESYS_MASTER_KEY`, or secrets cannot be decrypted.
- **Version notes:** release notes are taken from the annotated tag body; the Updates pane shows
  release notes for the current/new version from GitHub releases. See
  [Versioning and compatibility](/reference/versioning/) for the long-form reference.
