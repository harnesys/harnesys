---
title: "Installing the CLI"
order: 1
description: "Release assets, supported platforms, install.sh options, checksum verification, and first-run checks."
---

# Installing the CLI

## Releases

Pushing a `v*` tag runs `.github/workflows/release.yml`. It compiles three binaries on `ubuntu-24.04` for each target `bun-linux-x64`, `bun-linux-arm64`, `bun-darwin-x64`, and `bun-darwin-arm64`:

- `harnesys-<os>-<arch>` from `apps/cli/src/index.ts`,
- `harnesys-host-<os>-<arch>` from `apps/server/src/main.ts`,
- `harnesys-web-<os>-<arch>` from `apps/webui/server/index.ts`,
- `harnesys-assets-<os>-<arch>.tar.gz` containing the `assets/` directory (server assets, bundled add-ons, staged ripgrep),
- `client-dist.tar.gz` containing the built WebUI `dist/` directory.

The release job flattens desktop artifacts and writes `harnesys-SHA256SUMS` with sorted `sha256sum` lines (`<hex>  <asset>`) for all server assets including `client-dist.tar.gz`. Desktop builds (`.dmg`, NSIS installers, `.AppImage`, `.deb`, and updater `.app.tar.gz`) are published from the same tag; the server assets are for headless host installs.

`scripts/install.sh` is the shell installer:

```sh
curl -fsSL https://raw.githubusercontent.com/harnesys/harnesys/main/scripts/install.sh | sh
```

It accepts only `--no-path-hint` and `--help`/`-h`; any other argument exits with an error. It never prompts.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `HARNESYS_REPO` | `harnesys/harnesys` | GitHub `owner/name` to download from |
| `HARNESYS_PREFIX` | `$HOME/.local/bin` | Install directory for `harnesys`, `harnesys-host`, `harnesys-web`, `assets/`, and `web/` |
| `HARNESYS_VERSION` | latest release | Release tag without the leading `v`; downloads from `/releases/download/v<version>/` |
| `HARNESYS_LOCAL_DIR` | unset | Directory with pre-downloaded files; no network is used |
| `HARNESYS_HOME` | `$HOME/.harnesys` | Home where the installer writes `version` when `HARNESYS_VERSION` is set |

With `HARNESYS_LOCAL_DIR`, the installer expects `harnesys`, `harnesys-host`, `harnesys-web`, `harnesys-assets-<os>-<arch>.tar.gz`, `client-dist.tar.gz`, and optionally `harnesys-SHA256SUMS`, all under their plain names. `HARNESYS_VERSION` also adds a pinned-version download URL.

## Platforms

| Platform | `os` slug | Architectures (`arch`) |
| --- | --- | --- |
| macOS (`Darwin`) | `darwin` | `x64` (Intel), `arm64` (Apple silicon) |
| Linux | `linux` | `x64` (`x86_64`/`amd64`), `arm64` (`aarch64`) |

Any other `uname -s` or `uname -m` value is rejected with an error. The installer needs `curl` or `wget` to download, `tar` to extract, and `sha256sum` or `shasum` to verify checksums. It stages downloads inside `HARNESYS_PREFIX` (`mktemp -d "${PREFIX}/.tmp.XXXXXXXX"`) so the final moves are same-filesystem renames.

Checksum behavior:

- When remote mode runs and `harnesys-SHA256SUMS` exists, every downloaded binary, the assets archive, and `client-dist.tar.gz` must have a valid 64-hex entry; missing or malformed entries and mismatched hashes abort the install. If the sums file is not published (optional fetch fails), the installer prints `no harnesys-SHA256SUMS published for this release; skipping checksum verification`.
- In `HARNESYS_LOCAL_DIR` mode, checksums are verified only when `harnesys-SHA256SUMS` is present in that directory.
- The assets archive is extracted and checked for `assets/add-ons`, and `client-dist.tar.gz` for `dist/index.html`; malformed archives are rejected so bundled add-ons or the WebUI are not silently missing.

The installer then chmods the three binaries to `0755`, replaces `<prefix>/assets` with the extracted payload and `<prefix>/web` with the WebUI payload, and, when `HARNESYS_VERSION` was set, writes `<HARNESYS_HOME>/version` atomically. If `ssh` or `ssh-keyscan` is missing it prints a warning that SSH hosts stay disabled until OpenSSH client tools are installed. Unless `--no-path-hint` is passed, it prints an `export PATH=...` hint when the prefix is not already in `PATH`. `harnesys-web` uses `<prefix>/web/dist` by default when `HARNESYS_WEB_STATIC` is unset. See [update](/cli/update/).

## First run

```sh
harnesys --version
harnesys help
```

`--version` prints the CLI version from `apps/cli/package.json`. The CLI reads `HARNESYS_HOME` for its session and host config. Typical headless flow:

1. `harnesys-host` runs on the local machine (default listener `0.0.0.0:47474`; configure `SERVER_HOST` / `SERVER_PORT` or the host `config.json`). `harnesys-web` serves the WebUI and proxies `/api/*` to the host when you need the browser UI.
2. `harnesys owner init` creates the first owner on the local host if no users exist yet.
3. `harnesys login <relayUrl>` stores a relay session under `HARNESYS_HOME`.
4. `harnesys host doctor` verifies config/session permissions and health.

Building from a checkout instead of installing release assets:

```sh
bun install
bun run build:client
bun run build:host
bun run build:web
bun run build:cli
```

`build:cli` writes `build/harnesys`; `build:host` and `build:web` write `build/harnesys-host` and `build/harnesys-web` and stage `build/assets/`.

## Updating

`harnesys update` updates `harnesys` itself together with `harnesys-host`, `harnesys-web`, `assets/`, and `web/dist` in the directory containing the running compiled CLI, or in `HARNESYS_BIN_DIR` when set, verifying all assets against `harnesys-SHA256SUMS`. Full mechanics are in [update](/cli/update/).
