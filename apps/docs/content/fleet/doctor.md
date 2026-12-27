---
title: "Host doctor"
order: 5
description: "What host doctor checks on an SSH host, how to run it, and how to read failures before provisioning."
---

## What it checks

The host doctor runs a read-only shell script over SSH and parses its key/value output into checks and host facts. It then adds two checks that need the relay itself: an SFTP session probe and a GitHub release asset probe.

The report is stored with `collectedAt`, the check list, and parsed facts (`os`, `arch`, optional `distro`, `home`, `shell`, optional `kernel`). Running the doctor updates the connection's stored facts and writes a `host.doctor` audit row.

| Check id | Label | Status when passing | What it inspects |
| --- | --- | --- | --- |
| `ssh` | SSH connection | `ok` | The relay opened an SSH session to the host. |
| `os` | Operating system | `ok` for `linux` or `darwin` | `uname -s`, kernel, and `/etc/os-release` name. Other systems fail. |
| `arch` | Architecture | `ok` for `x86_64`/`amd64`/`aarch64`/`arm64` | `uname -m`; release assets exist for x64 and arm64. |
| `privilege` | Privilege | `ok` for root or passwordless sudo | `id -u` and `sudo -n true`. Without it, `warn` with fix `make-fleet-node`. |
| `download` | Download tools | `ok` if `curl` or `wget` exists | `command -v curl`, `command -v wget`. Fails with fix `install-deps` if neither exists. |
| `tar` | Archive tools | `ok` if `tar` exists | Needed to unpack the release payload. Fails with `install-deps`. |
| `git` | Git | `ok` if `git` exists | Missing git is a `warn` with `install-deps`; recommended for source workflows. |
| `docker` | Docker | `ok` when Docker is present and the user is in the `docker` group | Missing Docker is `info` ("Fleet runs do not require it"); present without group membership is `warn` (Docker needs sudo). |
| `service-manager` | Service manager | `ok` when systemd (Linux) or launchd (macOS) is available | Linux detail also reports whether user services are available. Failure means the worker cannot be installed as a service. |
| `linger` | Linger | `ok` when linger is enabled | Only added when systemd user services are available. Disabled linger warns that a user service stops when the SSH session ends (`make-fleet-node`). Unknown state is `info`. |
| `disk` | Disk space | `ok` at 512 MB or more free | Free space on the home volume via `df -Pk "$HOME"`. Less than 512 MB is a `warn`. |
| `harnesys-version` | harnesys-host | `ok` when installed version equals the relay version | Looks for `harnesys-host` in `~/.local/bin`, `/usr/local/bin`, `/opt/harnesys`, or on `PATH`, and reads its version file. Not installed is `info`; missing version file or a version mismatch is `warn` (`make-fleet-node`). |
| `harnesys-service` | harnesys-host service | `ok` when the service is `active` or `running` | Checks `systemctl` (system or user) or `launchctl list`. `failed` is `warn`, `inactive` is `info`, undetected state is `warn` (`make-fleet-node`). |
| `sftp` | SFTP subsystem | `ok` when SFTP is enabled | Reads SSH server config for `Subsystem sftp` (disabled if `none`) and separately opens a real SFTP session from the relay. If scanning config is inconclusive it reports `info`; if the session cannot open it reports `warn`. |
| `relay-reachable` | Relay reachable | `ok` for HTTP 2xx/3xx from the host to `<relayUrl>/api/health` | Uses `curl` (or `wget`). Empty/`000` or a non-2xx/3xx response is `warn` with fix `make-fleet-node` and the hint to use a reverse tunnel when the relay is behind NAT. |
| `tunnel-port` | Tunnel port | `info` with the first free port | Scans local listening ports (`ss -ltn` or `netstat -an -p tcp`) for ports `42000`–`42009`. Reports the first free port; `fail` when none are free. `info` when neither tool exists or no port states were reported. |
| `release-asset` | Release asset | `ok` when the GitHub release asset exists | Sends `HEAD` for `harnesys-host-<os>-<arch>` under `https://github.com/harnesys/harnesys/releases/download/v<version>/`. `404` fails; other/network errors are `info`. |

Checks report one of four statuses: `ok`, `warn`, `fail`, or `info`. Some carry a `fix` hint: `install-deps`, `make-fleet-node`, `open-vault`, `edit-credentials`, `trust-key`, `open-docs`, or `retry`. The doctor panel renders fix buttons for `trust-key`, `edit-credentials`, `open-vault`, and `retry`, and shows "Use Make fleet node" for `install-deps` and `make-fleet-node`.

## Running from UI and CLI

In the UI:

- Open **Settings → Hosts**, click a host card, and select the **Doctor** tab, or click the card's **Setup** button.
- The doctor runs automatically when the panel opens. **Refresh** re-runs it.
- In the **Make fleet node** wizard, the **Preflight** stage runs the same doctor and blocks provisioning when any check is `fail`.

Doctor execution requires `fleet.manage` and an SSH connection on the relay. There is no host doctor endpoint for fleet-node-only entries; the panel shows **No SSH connection** and notes that doctor checks run on SSH hosts. If the SSH master cannot connect at all, the doctor request fails with the classified SSH error instead of returning a report.

The CLI command `harnesys host doctor` is a different, relay-side check of the CLI installation on the local machine. It verifies `config.json`, `machine.json`, `session.json`, and `nodes/*.json` permissions (`0600`), checks relay org files and worker identity files exist, and probes relay health with the stored access token. It prints `doctor: ok` when there are no warnings and exits with status 1 on warnings. See [Host commands](/cli/host-cli/).

## Reading output

Each row shows an icon for its status:

- **ok** (green check) — requirement met.
- **warn** (amber triangle) — may block provisioning or degrade operation; inspect the detail and the suggested fix.
- **fail** (red cross) — provisioning is blocked until resolved.
- **info** (grey info) — informational, not a failure.

The detail line reports the detected value or reason, for example "Ubuntu 24.04.1 LTS (kernel 6.8.0)", "512 MB free on the home volume; at least 512 MB is recommended", or "The SSH server has no SFTP subsystem; remote files are unavailable." Error text from SSH is sanitized before display (paths and password/passphrase values are removed) and limited to 300 characters per doctor detail.

The **Make fleet node** preflight summarizes warnings that will not block provisioning, lists blocking failures, and offers the **Also install Docker on the target** checkbox when dependencies are missing.

## Common failures

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| `privilege` warn | Connected as a non-root user without passwordless sudo | Connect as root or configure passwordless sudo for install steps, or install the worker manually in `manual` service mode. |
| `download`/`tar` fail | Missing `curl`/`wget` or `tar` | Let provisioning install dependencies with the detected package manager (apt, dnf, apk, pacman), or install them on the host. An unknown distribution cannot be mapped to a package manager and blocks provisioning. |
| `os`/`arch` fail | Unsupported system or architecture | Provisioning supports Linux and macOS on x64 or arm64. |
| `service-manager` fail | No systemd on Linux or no launchd on macOS | The worker cannot run as a service on that host; choose manual service mode. |
| `linger` warn | systemd user services available but linger disabled | For a user service to survive logout, enable linger (requires root/sudo). |
| `sftp` warn/fail | SFTP subsystem missing or disabled | Remote file browsing and SSH content access need SFTP. Enable `Subsystem sftp` in sshd config. |
| `relay-reachable` warn | Target cannot reach `<relayUrl>/api/health` | Set the correct relay URL or use **Reverse tunnel** connectivity. |
| `tunnel-port` fail | All ports `42000`–`42009` are busy | Free a port on the target or edit the host/setup options to avoid a tunnel conflict. `TUNNEL_PORT_BUSY` during connection also points to a busy remote forwarding port. |
| `release-asset` fail | No published asset for the relay version and target platform | Check the release/version of the relay. |
| SSH connection failure | Wrong credentials, untrusted/changed host key, unreachable host, or missing `ssh` on the relay | Use the error code table in [SSH hosts](/fleet/hosts/#ssh-error-codes) and the dialog's **Edit credentials**, **Open Vault**, **Trust key**, or **Retry test** actions. |

If provisioning still fails, open the host's **Fleet** tab to see the job steps, failure message, and log tail. Related troubleshooting notes are collected in [Hosts and fleet troubleshooting](/troubleshooting/fleet/).
