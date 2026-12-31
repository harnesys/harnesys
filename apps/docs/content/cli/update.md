---
title: "update"
order: 5
description: "How harnesys update locates binaries, downloads release assets, verifies checksums, swaps assets and WebUI, and restarts services."
---

# update

## Syntax

```text
harnesys update [--repo <owner/name>]
```

The repository is resolved as: `--repo` value (trimmed) → `HARNESYS_REPO` environment variable (trimmed) → `harnesys/harnesys`. `--repo` is read by scanning the argument list for the flag; any other arguments are ignored.

`update` runs only from a compiled installation:

- If `HARNESYS_BIN_DIR` is set (non-empty after trim), that directory is the binary directory.
- Otherwise, if `Bun.main` contains `$bunfs` (a Bun compiled binary), the directory is `dirname(process.execPath)`.
- Otherwise the command fails with `not a compiled install — run \`harnesys update\` from the release binary or set HARNESYS_BIN_DIR` and exits `1`.

It looks for `harnesys`, `harnesys-host`, and `harnesys-web` in that directory and updates whichever exist (`targets`), including the running CLI binary itself. If none exist it exits `1` with `no harnesys / harnesys-host / harnesys-web found in <dir> — nothing to update`.

## Release lookup

`update` calls `GET https://api.github.com/repos/<repo>/releases/latest` with `accept: application/vnd.github+json`, `user-agent: harnesys-cli`, and a 15-second timeout.

| Condition | Error |
| --- | --- |
| Network/TLS failure or timeout | `cannot reach https://api.github.com: <detail>` |
| HTTP 404 | `no releases published in <repo> yet` |
| Other non-2xx | `GitHub API error <status> for <repo>` |
| Missing `assets` array or `tag_name` | `release in <repo> has no assets` |

The CLI compares its own compiled `CLI_VERSION` (`apps/cli/package.json`, `0.43.2` in this tree) to the release `tag_name` using a numeric `v?major.minor.patch` parser. If the release is not newer (or either version does not parse as a triple), it prints `harnesys: already on the latest version (<CLI_VERSION>)` and exits `0`. There are no pre-release or channel flags; the latest stable GitHub release is the only source.

## Release channels

There is one channel: the latest stable GitHub release in the selected repository. Release assets are produced for `darwin` and `linux` on `x64` and `arm64`; `update` builds the expected asset names from `process.platform` and `process.arch`:

- binary assets: `harnesys-<platform>-<arch>`, `harnesys-host-<platform>-<arch>`, `harnesys-web-<platform>-<arch>`
- assets archive: `harnesys-assets-<platform>-<arch>.tar.gz`
- WebUI archive: `client-dist.tar.gz`
- checksums: `harnesys-SHA256SUMS`

On any other platform/arch the slug becomes `unknown` and the release lookup fails with `no asset "<name>" in the latest release — available: <comma-separated asset names or "none">` (or the assets archive name). Each required asset must exist in the release; a missing asset aborts the whole update before files are replaced in place. The assets archive must extract to a top-level `assets/` directory containing `add-ons/`, and `client-dist.tar.gz` must extract to `dist/index.html`; malformed archives fail with `<archive> is malformed: ...`.

## Self-update behavior

1. **Download and verify.** Download `harnesys-SHA256SUMS` (15-second timeout) and parse its `<hex>  <asset>` lines. A missing checksum asset fails with `no asset "harnesys-SHA256SUMS" in the latest release`; an unreachable or non-2xx checksum download fails update. For each existing target binary, download the asset from `browser_download_url` with `user-agent: harnesys-cli` and a 120-second timeout. Progress is printed every 25% (`downloading <asset> <pct>% (<received>/<total> MiB)`, carriage-return on a TTY, newline otherwise). Every binary, the assets archive, and `client-dist.tar.gz` must have an entry in `harnesys-SHA256SUMS` and match its SHA-256; a missing entry fails with `harnesys-SHA256SUMS has no entry for <asset> — refusing an unverified update`, and a mismatch fails with `sha256 mismatch for <asset> — download corrupted or tampered`. Verification is never skipped. Staged files are written as `<target>.update-<pid>`, chmod `0755`.
2. **Stage the assets payload.** Download and checksum `harnesys-assets-<platform>-<arch>.tar.gz`, write it to `<binDir>/assets.update-<pid>.tar.gz`, extract with `tar -xzf` into `<binDir>/assets.update-<pid>`, and require `assets/add-ons` inside.
3. **Stage the WebUI.** Download and checksum `client-dist.tar.gz`, write it to `<binDir>/web.update-<pid>.tar.gz`, extract with `tar -xzf` into `<binDir>/web.update-<pid>`, and require `dist/index.html` inside.
4. **Atomic-ish commit.** Any failure during checksum download, asset download, checksum verification, or extraction removes all staged binaries and assets/web temp paths and exits `1` with `update aborted, binaries untouched: <error>`; existing binaries, `assets/`, and `web/` are not changed.
5. **Replace binaries.** Each staged binary (including `harnesys` itself) is renamed over its target (`renameSync`); the CLI prints `updated <assetName> → <target> (<MiB> MiB)`. On Linux/macOS the running process keeps the old inode and continues normally.
6. **Swap assets and WebUI.** `<binDir>/assets` and `<binDir>/web` are each moved to `<dir>.backup-<pid>` (if they existed), the staged payloads are moved into place, and the backups and staging directories are removed. If a swap fails after moving the old directory, the old directory is restored and the command errors. Prints `updated <assetName> → <assetsTargetDir>` and `updated client-dist.tar.gz → <binDir>/web/dist`.
7. **Restart services.** On Linux when `systemctl` is available, `update` checks `systemctl --user is-active harnesys-host.service` and `harnesys-web.service`. Each active unit is restarted with `systemctl --user restart <unit>`; a failed restart exits `1` with `systemctl --user restart <unit> failed — restart it manually`. If any units restarted, it prints `restarted (systemd): <units>`. Otherwise it prints:

```text
restart the services to apply: `systemctl --user restart harnesys-host harnesys-web` or `docker compose pull && docker compose up -d`
```

The update replaces the CLI binary, host, web proxy, `assets/`, and `<binDir>/web/dist`. It does not restart Docker containers or a desktop sidecar by itself. Docker deployments should follow [Updates](/install/updates/) (`docker compose pull && docker compose up -d`); the desktop app updates itself through the Tauri updater and replaces its bundled `harnesys-host`. `harnesys-web` serves `<binDir>/web/dist` by default when `HARNESYS_WEB_STATIC` is unset.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `not a compiled install` | Running from source (`bun apps/cli/src/index.ts`); set `HARNESYS_BIN_DIR` to a directory containing the release binaries or use the release binary |
| `no harnesys / harnesys-host / harnesys-web found` | `HARNESYS_BIN_DIR` or the binary directory has no release binaries |
| `already on the latest version` | Running CLI version is equal to or newer than the latest release, or the tag is not `v?X.Y.Z` |
| `no asset "<name>" in the latest release` | Release lacks the asset for this platform/arch, the checksums file, or `client-dist.tar.gz`; check `HARNESYS_REPO`, platform and architecture |
| `update aborted, binaries untouched: harnesys-SHA256SUMS has no entry for ...` | Partial checksum file; use a complete release |
| `update aborted, binaries untouched: sha256 mismatch for <asset> — download corrupted or tampered` | Downloaded bytes did not match the checksum; retry; existing files remain |
| `update aborted, binaries untouched: ... is malformed` | Assets or WebUI archive is incomplete; use a complete release |
| `systemctl --user restart <unit> failed` | systemd user unit restart failed; restart manually |
