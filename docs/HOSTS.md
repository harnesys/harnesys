# SSH hosts for agents

A registered SSH host is an `ssh` connection stored by the organization in **Hosts**. An agent addresses it by connection name, and the server reuses the saved transport, credentials and ControlMaster. Ad-hoc SSH destinations keep working as before.

## Relay requirements

The relay needs the OpenSSH client: `ssh` for masters, terminals and SFTP, `ssh-keyscan` for host-key scans, and `ssh-keygen` for generated keys. The Docker images ship `openssh-client`; `scripts/install.sh` prints a warning when it is missing. On Debian/Ubuntu: `sudo apt-get install -y openssh-client`.

## Hosts page

- **Add and connect**: name, address, username, and auth — the relay's ssh-agent and `~/.ssh/config`, a Vault password, or a private key from the Vault, from a file on the relay, or generated. Multiline Vault values keep their line breaks, so a pasted PEM key stays intact. Scan and trust the host key explicitly, then run the connection test.
- **Terminal**: the card action opens an SSH terminal; the sidebar Terminal `+` lists saved hosts.
- **Sources**: **Add source** from the card or sheet attaches a folder on that host; browse, read, write, create and delete go through live SFTP.
- **Fleet tab**: the doctor runs read-only checks, then the provisioning wizard installs the worker, registers the service and pairs the node. Update, restart, logs and full removal live on the same card.

## Addressing a registered host

The shell pack exposes `target:{kind:'ssh', host:'<name>'}` on `shell` and `terminal` (action `spawn`), the same target on `port_forward`, and a `host` field on `remote_copy`. The name is matched exactly, case-sensitively, after trimming whitespace. A match wins over `user` and `port` values in the tool call: the saved connection supplies host, port and username. Agents discover the names with `hosts_list`, which also reports the last-known connection state and whether the host is a fleet node; an empty result is a real empty inventory, not a configuration error.

When the name does not match a registered connection, the value is treated as a raw hostname or IP and follows the legacy ad-hoc path. That path starts its own `ssh -S` master under `$HARNESYS_HOME/run/ssh` with `BatchMode=yes` and `StrictHostKeyChecking=accept-new`.

A matched name triggers `SshMasterPort.ensure(orgId, connectionId)` lazily, on first use. The returned `controlPath` is placed on the process job target, and the ssh process backend runs `ssh -S <socket>` against the existing master. The same socket serves PTY sessions, pipe jobs, port forwards and remote copy.

A connection failure on a registered host is returned as a tool error that names the connection and carries the classified SSH code, for example `Harnesys host "rig" (deploy@10.0.0.5:22) could not connect [AUTH_FAILED]: ...`. The error points at Hosts for credential edits and host-key trust. It never falls back to the ad-hoc path with the same string.

## Security model

ControlMaster sockets live in the organization run directory under `ssh/`, inside a directory with mode 0700. One master exists per org and connection while the server runs. `ControlPersist=600` keeps it for ten idle minutes. A server restart drops the map and the next call re-establishes the master.

Credentials come from the connection's auth setting: ssh-agent, a Vault reference, or a key file. The server materializes a key or an askpass file under `<run>/ssh/tmp` with mode 0600 for the duration of master establishment, hands it to the `ssh` client, and removes it in `finally`. The master keeps the authenticated session; child commands never see the secret. Tool arguments and tool results carry the connection name, host, port and username only.

Host keys are trusted explicitly. The trusted keys live in the organization database and are materialized into a per-connection `known_hosts` file with mode 0600; the master runs with `StrictHostKeyChecking=yes`. An unknown key produces `HOST_KEY_UNTRUSTED`; a changed key produces `HOST_KEY_CHANGED` and requires re-trust in Hosts. Ad-hoc targets keep `accept-new`.

Permission rules of kind `ssh-host` match the raw value passed to the tool. For a registered host that value is the connection name, so a rule `allow rig` covers every use of the connection regardless of its transport address. Rules with effect `deny` win over `allow`. Any `allow` rule switches the org to allowlist mode, where hosts without a matching rule go through the approval prompt; with no `ssh-host` rules the ssh-host gate stays open and the process permission governs. Unregistered hosts match rules by their raw hostname.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `could not connect [AUTH_FAILED]` | Open Hosts, edit the connection, fix the Vault reference or password. |
| `could not connect [HOST_KEY_UNTRUSTED]` | Open Hosts and trust the scanned host key for the connection. |
| `could not connect [HOST_KEY_CHANGED]` | Verify the new fingerprint out of band, then re-trust in Hosts. |
| `could not connect [SSH_BINARY_MISSING]` | Install the OpenSSH client on the relay that runs Harnesys. |
| `could not connect [UNREACHABLE]` | Check the transport host, port and any `proxyJump` on the connection. |
| The approval prompt appears for a registered name | Add an `ssh-host` allow rule with the connection name, or remove allowlist rules that exclude it. |
| A source fails with `SOURCE_CAPABILITY_UNAVAILABLE` | The source lives on an SSH host and needs local files. Make the host a fleet node to enable git, LSP, knowledge and agent runs. |

The fleet-node remedy text is `source-on-ssh-host: ... lives on an SSH host. Make the host a fleet node to enable agent runs.` for run placement, and `This source lives on SSH host <name>. Make the host a fleet node to enable it.` for content capabilities.

## Known gaps

- A fleet node enrolled by invite without an SSH connection has no restart/uninstall/logs path until an SSH connection is attached. The card exposes **Attach SSH connection**.
- `HostView` exposes `installedVersion` only when a connection has persisted fleet config. Invite-only fleet nodes show config sync instead of a version.
- Attaching an SSH connection to an existing fleet node seeds the node name only; the address must be entered, and the new connection is not linked to the existing node automatically.
- The provisioning wizard previews the step list and blockers client-side. The server preflight remains authoritative; **View script** is not exposed before the job starts.
- The migration step enqueues `SOURCE_ATTACH` and completes without waiting for the worker's materialization confirmation. A failed transfer is visible through materialization status, but the job is already marked done.
- Upload mode verifies `harnesys-SHA256SUMS` when the release publishes it and proceeds with a log notice when it does not, matching the installer's optional-checksum behavior.
- The service manager shown by the wizard is the requested one; the server may downgrade to a user unit or `manual` based on privilege and writes the actual plan into the job steps.
