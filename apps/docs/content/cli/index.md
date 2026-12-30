---
title: "CLI overview"
order: 0
description: "Commands, local host targeting, session model, and invocation rules of the harnesys CLI."
---

# CLI overview

The `harnesys` CLI is a compiled Bun binary built from `apps/cli/src/index.ts`. It is an HTTP client for the host and relay APIs: it stores one relay session for the current machine, talks to the local host for fleet and owner operations, and updates the installed `harnesys`, `harnesys-host`, and `harnesys-web` binaries plus assets and WebUI from GitHub releases. It does not start the host or web server; those are separate binaries (`harnesys-host`, `harnesys-web`).

## What the CLI does

| Area | Commands | Works against |
| --- | --- | --- |
| Authentication | `login`, `host invite`, `host enroll`, `host retarget`, `host promote` | Relay for `login`, then the local host origin for host operations |
| Local administration | `owner init`, `host doctor` | Local host origin and `HARNESYS_HOME` files |
| Binary maintenance | `update` | GitHub Releases (`api.github.com` and asset URLs) |
| Informational | `help`, `--help`, `-h`, `--version`, `-V`, `version` | No network |

The CLI itself has no `logout`, `start`, or `status` command; session removal and health checks are described in [Session files](/cli/sessions/) and [host doctor](/cli/host-cli/#host-doctor).

## Installation

The release workflow publishes server assets for macOS and Linux, `x64` and `arm64`:

| Asset | Contents |
| --- | --- |
| `harnesys-<os>-<arch>` | CLI binary |
| `harnesys-host-<os>-<arch>` | Host API binary |
| `harnesys-web-<os>-<arch>` | Web proxy binary |
| `harnesys-assets-<os>-<arch>.tar.gz` | Bundled assets (presets, skills, add-ons, ripgrep), extracted as `assets/` |
| `client-dist.tar.gz` | Built WebUI (`dist/`), extracted as `<prefix>/web/dist` |
| `harnesys-SHA256SUMS` | SHA-256 sums for all server assets |

`scripts/install.sh` downloads those assets into `HARNESYS_PREFIX` (default `~/.local/bin`). Desktop builds (`.dmg`, NSIS installer, `.AppImage`, `.deb`) are published from the same tag. See [Installing the CLI](/cli/install/) for the installer flags, environment variables, checksum behavior, and manual builds.

## Session model

`harnesys login <relayUrl>` authenticates against the relay and writes `session.json` under `HARNESYS_HOME` (default `~/.harnesys`). Host commands (`host invite`, `host enroll`, `host retarget`, `host promote`) require that session file and send its bearer token to the local host origin. On a `401`, the CLI rotates the access token through `/api/session/refresh` using the stored `harnesys.refresh` token and retries once. If rotation fails, it deletes `session.json` and exits with an error asking you to run `login` again.

The local host origin is resolved from `<HARNESYS_HOME>/config.json`: `host.publicOrigin` if set, otherwise `http://` plus `host.listen`, otherwise `http://127.0.0.1:47474`. `host doctor` probes the relay URL saved in `session.json` and the relay URL stored in each worker identity file.

## Commands at a glance

```text
harnesys help
harnesys --version
harnesys login <relayUrl>
harnesys owner init
harnesys host invite --org <orgId> --name <nodeName> [--ttl 15]
harnesys host enroll <relayUrl> <code> --org <orgId> --name <nodeName>
harnesys host retarget --org <orgId> <newRelayUrl>
harnesys host promote --org <orgId> --target-node <nodeId> --relay-url <url>
harnesys host promote --org <orgId> --accept --from <url> --token <token>
harnesys host doctor
harnesys update [--repo <owner/name>]
```

The exact help text printed by `harnesys help` includes the CLI version on its first line (`harnesys 0.42.2` in this source tree, read from `apps/cli/package.json`). Flag parsing stops at nothing special: `--accept` may appear anywhere in `host promote` arguments; every other token that is not a known value flag is treated as positional. Unknown commands write `unknown command: <detail>` and the usage text to stderr and exit `1`.

- [login](/cli/login/) — authenticate against a relay and store the session.
- [owner init](/cli/owner/) — create the first owner on the local host while the users table is empty.
- [host commands](/cli/host-cli/) — invite, enroll, retarget, promote, and diagnose fleet nodes.
- [update](/cli/update/) — replace installed CLI/host/web binaries, bundled assets, and WebUI from a release.
- [Session files](/cli/sessions/) — `session.json` location, format, permissions, and reset.
- [Command reference](/cli/reference/) — every command, flag, default, endpoint, and exit behavior in one table.

## Invocation behavior

- `harnesys`, `harnesys help`, `harnesys --help`, and `harnesys -h` print the usage block and exit `0`. Bare `harnesys host` or `harnesys owner` with no subcommand also prints help.
- `--version`, `-V`, and `version` print only the version string and exit `0`.
- Prompts read from stdin. Passwords are read without echo when stdin is a TTY (Backspace deletes, Ctrl+C exits `1`); when stdin is not a TTY the CLI reads a line normally and the secret is visible. There is no flag to pass passwords or login non-interactively.
- Every error helper prefixes output with `harnesys: ` on stderr and exits `1`. Successful commands exit `0` unless noted on the specific page.
- `HARNESYS_HOME` overrides the data home for both the CLI and the host; both resolve a relative value with `path.resolve` (so relative paths resolve against the current working directory).
