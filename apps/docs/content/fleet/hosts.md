---
title: "SSH hosts"
order: 1
description: "Adding SSH hosts with Vault credentials, managing trusted host keys, terminals, remote folders, sources, and removal."
---

## Adding a host

Open **Settings → Hosts** on an organization hosted by this machine (the relay role) and click **Add host**, or click the **Add host** card in the host grid. The **Add SSH host** dialog contains:

| Field | Rules |
| --- | --- |
| Name | Required, up to 80 characters. Names are unique per organization. |
| Description | Optional, up to 500 characters. |
| Host | Hostname or IP address; letters, digits, `.`, `_`, `:`, `-`. |
| Port | Default `22`, `1`–`65535`. |
| Username | Starts with a letter or underscore; letters, digits, `.`, `_`, `-`; max 64 characters. |
| Authentication | **Agent / default**, **Password**, or **Private key**. |
| Keep-alive seconds | Under **Advanced**; default `15`, `0`–`3600`. |
| Proxy jump | Under **Advanced**; comma-separated `host`, `user@host`, or `host:port` entries. |

The form also offers **Import from ~/.ssh/config**. The relay reads its own `~/.ssh/config` (including `Include` files) and lists host aliases. Selecting an alias fills host name, port, username, identity file, and proxy jump from that entry; the name is filled from the alias if empty.

Saving a new host or changing connection details goes through three steps:

1. **Scan host keys** with `ssh-keyscan` for `ed25519`, `ecdsa`, and `rsa` keys on the configured host and port. The dialog lists each algorithm, SHA256 fingerprint, and public key.
2. **Trust this host key** — confirm the fingerprint and check the trust box. Without trusting at least one key the connection is not attempted.
3. **Test and save** — the relay opens an SSH session, runs a read-only facts command, and stores the host only if it connects. The stored connection includes the trusted public keys.

Saving requires the `fleet.manage` capability, and the organization must be running as a relay. The dialog reports failures with an SSH error code and targeted actions: **Edit credentials**, **Open Vault**, **Trust key**, or **Retry test**.

### SSH error codes

| Code | Meaning and typical fix |
| --- | --- |
| `AUTH_FAILED` | Login was rejected. Check username, authentication method, and stored credentials. |
| `KEY_INVALID` | Private key could not be loaded or key file is unreadable. |
| `PASSPHRASE_WRONG` | The private key passphrase secret is incorrect. |
| `SECRET_MISSING` | A referenced Vault secret no longer exists. |
| `HOST_KEY_UNTRUSTED` | The host key is not trusted yet. Scan and trust it. |
| `HOST_KEY_CHANGED` | The server presented a different key. Compare the new fingerprint before confirming. |
| `UNREACHABLE` | DNS, routing, firewall, or SSH service problem. |
| `TIMEOUT` | Network path or proxy jump timed out. |
| `SFTP_UNAVAILABLE` | SSH works, but the server has no SFTP subsystem; remote file browsing is unavailable. |
| `SSH_BINARY_MISSING` | The relay cannot find `ssh`/`ssh-keyscan` on its own machine. |
| `TUNNEL_PORT_BUSY` | The chosen reverse-tunnel port is already in use on the target. |
| `UNKNOWN` | Unclassified SSH failure. |

When a saved connection's host or port changes, new keys must be scanned; if the key list differs from the stored keys, the update requires confirmation (`confirmChanged`). The host's shell facts are cleared until the next successful check.

## Credentials from Vault

Authentication modes are stored as a transport on the host connection:

- **Agent / default** — `{ method: "agent" }`. The relay uses its own `ssh-agent` and `~/.ssh/config`; no secret is stored in the organization.
- **Password** — references a Vault secret with `secret:NAME`. The value is read from the Vault whenever the relay opens a connection.
- **Private key / Vault** — references a Vault secret `secret:NAME` for the private key and an optional Vault secret for the passphrase.
- **Private key / File on this machine** — stores the path to a key file on the relay's filesystem (`~` expands to the relay user's home) and an optional passphrase secret. The file content is not stored in the organization.
- **Private key / Generate** — generates an Ed25519 key pair with `ssh-keygen` on the relay. The private key is stored in the Vault as `secret:NAME`; the public key is stored as a Vault variable `var:NAME_pub`. The dialog shows the public key and an `authorized_keys` command to copy to the target. Generating a key requires `secret.write` in addition to `fleet.manage`.

When creating or updating a host, the relay checks that referenced secrets exist (`assertHostCredentials`). During connection setup, credentials are materialized into temporary files with mode `0600` under the relay's run directory and deleted after use. For passphrase-protected keys, a temporary copy has its passphrase removed with `ssh-keygen`; the stored Vault secret is unchanged. Secrets are never rendered in the host form; choose them through the secret reference field. See [Vault and secrets](/security/vault/).

## Terminals

An SSH host card has a **Terminal** button. It opens a terminal session on the host:

- The relay establishes the SSH connection (or tunnel) and starts the remote login shell in the host's home directory (or at a requested absolute `cwd`).
- The session is listed in the workspace terminal tabs, tied to the host's name as its title.
- Opening a terminal requires `terminal.open` and the host connection.

For linked fleet nodes, **Fleet → Logs** (or the card menu **Open service logs**) opens a host terminal that runs the worker service log command: `journalctl --user -fu harnesys-host`, falling back to system `journalctl -fu harnesys-host` on Linux, or `tail -f ~/.harnesys/logs/host.log` on macOS.

Creating a host terminal writes a `host.terminal-opened` audit row. Terminal tabs and their controls are described in [Workspace terminal](/workspace/terminal/).

## Remote files

The **Files** button on a host card opens **Add source** bound to that host. Remote folders are browsed with the folder picker:

- For an **SSH host**, the picker opens an SFTP session through the relay, resolves the requested path (or the remote home directory when empty), lists directories and files sorted with directories first, and rejects paths that are not absolute POSIX paths or contain `..`.
- For a **fleet node** (including the local machine), the picker lists directories on that node through its local host browser or the relay's worker proxy. A worker that is offline returns an offline-host error.

The browser API is `POST /api/orgs/:orgId/browse-dirs` and `POST /api/orgs/:orgId/create-dir`, with either `hostId` (fleet node) or `connectionId` (SSH connection); providing both is rejected. Requests require a session with `source.read` / `source.write` for the organization, or a short-lived node ticket bound to the local host for those actions.

File content for a source is routed by its distribution:

- `ssh` sources read, write, and list through the SSH connection (SFTP).
- `host-bound` sources use the node that owns the folder, either the relay or a worker.

The workspace file browser and editor are documented in [Workspace files](/workspace/files/). The **Files** button is available on SSH hosts, fleet nodes, and the local host; plain fleet-node-only entries without an SSH connection still can attach local folders.

## Attaching sources

Sources can be attached from the host sheet **Sources** tab (**Add source from this host**) or from the host card **Files** button. The **Add source** dialog's **Host** selector lists:

- **This machine** — the relay's local host;
- other **fleet nodes** — the local folders they own;
- **SSH hosts** — labeled `<name> (SSH)`, used for folder sources only;
- **linked hosts** — labeled `<name> (fleet node)`, which carry both the host node and its SSH connection.

Folder sources require an absolute path on the selected host; the folder must already exist. For SSH hosts the source distribution stores `connectionId` and `remotePath`. For fleet nodes it stores `hostId`. Git sources require a fleet node or the local host, not a plain SSH-only connection. The dialog can also trust the new source path for the content guard. Full source setup, git sources, and visibility are in [Knowledge sources](/knowledge/sources/) and [Projects](/workspace/projects/).

Turning an SSH host into a fleet node migrates its SSH sources to `host-bound` sources on the new node and materializes them there; see [Fleet and workers](/fleet/fleet/#enrolling-a-worker). A host with attached SSH sources cannot be removed, and SSH-backed sources cannot run agents until migrated.

## Host doctor

The host sheet **Doctor** tab runs read-only checks on the SSH host, and the card's **Setup** button opens the same tab. The **Make fleet node** wizard also runs the doctor as its first step. Checks cover the connection, OS, architecture, privilege, download tools, `tar`, `git`, Docker, service manager and lingering, disk space, installed `harnesys-host` version and service state, SFTP subsystem, relay reachability, release asset availability, and free tunnel ports (`42000`–`42009`). See [Host doctor](/fleet/doctor/) for the full list and failure guidance.

## Removing hosts

Host removal is context-dependent:

- **SSH connection only** — from an SSH host with no fleet node, clicking **Remove** deletes the connection. Vault secrets and sources are not touched. If SSH sources are attached, the request is rejected with `HOST_HAS_SOURCES` asking you to detach them first.
- **Linked host without worker** — **Remove** offers two choices: **Remove only the SSH connection** (the host stays a fleet node) or **Also uninstall the worker and remove the fleet node**. The second runs the uninstall job (stops and removes the service, removes binaries, drops the tunnel, removes the node, or rotates the ticket key) and deletes the connection if requested.
- **Fleet-node-only entry** (enrolled by invite, no SSH connection) — **Remove** deletes the node from the organization: it is removed from execution profiles, pending placements that list it are failed with `NODE_REMOVED`, the command `NODE_REMOVED` is sent if the worker is online, the node row and token are deleted, the organization ticket key is rotated, the execution snapshot is rebuilt, and a `node_removed` audit row is written. A relay node cannot be removed (`CannotRemoveRelayException`).
- **Uninstall worker** — available in the host sheet footer for non-self linked hosts with an SSH connection. The uninstall dialog asks whether to remove the worker data home (`~/.harnesys`) in addition to the service and binaries, and whether to delete the SSH connection.

Removing a fleet node requires `fleet.manage`. A worker machine can leave the organization from its own **This machine** card or **Settings → General → Leave organization**; see [Organizations](/security/organizations/#leaving).
