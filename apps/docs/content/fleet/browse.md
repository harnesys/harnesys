---
title: "Host files, jobs, and skills"
order: 6
description: "Browsing host folders, attaching host-backed sources, reading host job logs, and restoring system skills for a host."
---

## Browsing host files

Hosts have two kinds of file access:

1. **Folder picker for remote directories.** Choose a folder through the picker when adding a source, selecting a key file, or choosing an organization working folder. For an SSH host the relay opens SFTP and lists directories and files from the requested absolute path (or the remote home directory if empty). For a fleet node the relay uses the local browser on the relay or proxies the request to the worker. Entries are sorted directories first, then by name; hidden files are included; paths containing `..` or non-absolute paths are rejected with `path must be an absolute posix path`. The picker can also create a folder on the selected host.

2. **Source file browser.** Once a folder is attached as a source, its files are browsed and edited in the workspace. The relay routes content requests using the source distribution: `ssh` sources use the SSH connection via SFTP; `host-bound` sources use the owning node (the relay locally or a worker through its content proxy). A worker-only fleet node with no SSH connection still serves files for its host-bound sources while online. See [Workspace files](/workspace/files/) and [Workspace editor](/workspace/editor/) for the UI.

On the host card:

- **Files** opens the **Add source** dialog with that host preselected. For an SSH host this opens the folder tab only; for a fleet node it lets you attach a folder on that node.
- The host sheet **Sources** tab lists sources attached to the host's SSH connection (`SSH` chip with the remote path) or to the node (`Fleet node` chip showing "Local folder on the fleet node"), and provides **Add source from this host**. Sources are owned by the organization and remain after the host is removed only if detached first; removal of a host with attached SSH sources is blocked.

The organization creation flow also uses a local folder browser to pick an optional existing working folder on the relay (`/api/host/browse-dirs` and `/api/host/create-dir` require only a signed-in session because they browse folders of the local machine before an organization is fully set up). Host-scoped browsing under `/api/orgs/:orgId/browse-dirs` requires `source.read`; directory creation requires `source.write`.

### Directory browser errors

- `path must be an absolute posix path` — the requested path is relative or contains `..`.
- `remote directory is unavailable: ...` — SFTP could not open or list the directory; check the SFTP check in the [host doctor](/fleet/doctor/).
- `unknown worker host` — the `hostId` is not a worker node of this organization.
- `HostOfflineException` — the worker has no live connection to the relay; try again when it is online.

## Host jobs

Host jobs are long-running operations performed over SSH against a host. They are created by the host endpoints and tracked with steps, a status, an error message, and a rolling log tail.

| Kind | Started by | Steps |
| --- | --- | --- |
| `provision` | **Make fleet node** wizard (`POST /api/orgs/:orgId/hosts/:hostId/fleet/provision`) | `preflight`, `deps`, `install`, `configure`, `service`, optional `tunnel`, `pair`, `await-node`, `link`, `migrate-sources`. A step that is already done is skipped on retry. |
| `update` | **Update** on a linked host (`POST .../fleet/update`) | `install` the relay's version (uploading release files first when the host uses upload mode), `service` restart, `await-node` for the worker to reconnect. |
| `restart` | **Restart** (`POST .../fleet/restart`) | Restart the recorded service unit; manual service mode records the manual command instead of executing a service manager. |
| `uninstall` | **Uninstall worker** (`POST .../fleet/uninstall`, body `{ removeData, deleteConnection }`) | Stop and remove the service, remove worker binaries, optionally remove `~/.harnesys`, drop the relay tunnel, and remove the linked fleet node. |

The request returns HTTP 202 with the created `HostJob`. Only one job can be active per host; a second start returns `409 HOST_JOB_ACTIVE` with the active job id. A host with a running provision job reports fleet state `provisioning`.

`HostJob` fields:

| Field | Meaning |
| --- | --- |
| `id`, `hostId`, `kind`, `state` | Job identity and state `running`, `succeeded`, or `failed`. |
| `steps` | Each step has `id`, `label`, `state` (`pending`, `running`, `done`, `failed`, `skipped`), and optional `detail`. |
| `logTail` | Recent log text. Each appended chunk is normalized with a trailing newline and truncated to the last 16 KiB. |
| `seq` | Monotonically increasing log batch counter starting at 1. |
| `error` | Failure message, sanitized and limited to 500 characters. |
| `startedAt`, `finishedAt` | Timestamps. |

Poll `GET /api/orgs/:orgId/hosts/:hostId/jobs/:jobId?since=<seq>` to fetch only log batches newer than the last seen sequence. The endpoint requires `fleet.read`; the host returns its stored tail if the gaps in in-memory batches cannot be reconstructed. The UI `HostJobProgress` component polls the job and shows the step list, details, error, and log output. Job updates also arrive through the host-changed event stream.

The UI provides live progress for provisioning in the wizard's run stage and in the host **Fleet** tab. Failed provisioning keeps the job visible so previously finished steps are skipped when you retry. Job storage is per organization; removing a host deletes its jobs.

Job audit rows include `host.provision.started`, `host.provision.succeeded`, `host.provision.failed`, `host.update`, `host.restart`, and `host.uninstall`.

## Host skills

System skills are bundled with the application and copied to the host's system skills directory at startup. The host-scoped restore endpoint restores a bundled system skill from the application's assets:

```http
POST /api/host/system-skills/:name/restore
```

- `:name` must match `^[a-z0-9][a-z0-9-]*$` and must be one of the bundled system skills; unknown names return `SkillNotFoundException`.
- The existing system skill directory is replaced with the bundled copy, and its seed marker records a new `bundledHash` and `restoredAt`.
- The response returns the restored skill record (`origin.kind: "system"`, `canDelete: false`, `canUpdate: false`, `loadable: true`).
- The route accepts either a signed-in session or a short-lived node ticket with `source.write`; ticket requests are verified for the local host.

In the UI, **Settings → Skills** lists skills including system skills and exposes **Restore** for a system skill that was modified or removed. Organization skill management is described in [Organization skills](/skills/org/) and [Host skills](/skills/hosts/); bundled skill catalogs are in [Built-in skills](/skills/builtin/).

The relay can issue short-lived node tickets through `POST /api/session/ticket` for actions the caller is allowed to perform. Tickets default to 30 seconds, or 60 seconds for terminal actions, are signed with the organization ticket key, and are consumed after use on local host routes such as directory browsing and skill restore.

## Output and logs

Where to look for output:

- **Host jobs** — in the host's **Fleet** tab and the provisioning wizard: step states, `detail` per step, error text, and the log tail. CLI logs from the job are captured from SSH stdout/stderr, with stdout logging disabled for commands that return JSON (such as the pair request).
- **Host service logs** — **Fleet → Logs** or **Open service logs** opens a terminal on the SSH host running the worker log command: `journalctl --user -fu harnesys-host`, `journalctl -fu harnesys-host`, or `tail -f ~/.harnesys/logs/host.log` on macOS. The worker's launchd unit writes stdout/stderr to `~/.harnesys/logs/host.log`.
- **Host doctor** — the check list and details in the **Doctor** tab, described in [Host doctor](/fleet/doctor/).
- **Fleet events** — host and node changes trigger live updates on the Hosts page and execution profiles; the summary bar shows whether the event stream is live or paused and the last sync time.
- **Audit** — host and node events (`host.created`, `host.updated`, `host.deleted`, `host.key-trusted`, `host.key-changed`, `host.key-generated`, `host.doctor`, `host.terminal-opened`, `host.provision.*`, `host.update`, `host.restart`, `host.uninstall`, `node_enrolled`, `node_removed`, `node_rotated`) are in **Settings → Audit**. See [Audit log](/security/audit/).

SSH stderr, error messages, and doctor details are passed through `sanitizeSshText`, which replaces key/password file paths with `<path>` and masks values after `password:` or `passphrase:`.

## Related pages

- [SSH hosts](/fleet/hosts/)
- [Fleet and workers](/fleet/fleet/)
- [Host doctor](/fleet/doctor/)
- [Workspace files](/workspace/files/)
- [Knowledge sources](/knowledge/sources/)
- [Secrets and SSH credentials](/security/vault/)
- [Hosts and fleet API](/api/rest/hosts/)
