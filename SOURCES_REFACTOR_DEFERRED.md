# Sources refactor: deferred (fleet-only)

Status: deferred after the path-based sources cutover (`477583b5`).
Scope rule: everything on the relay/local host is in scope and must work, including attaching a
folder on a connected **SSH host** (SFTP browser + `POST /sources/attach-ssh`). Fleet-specific
remote execution is deferred.

## Deferred: remote fleet workers

- **Relay ack for remote branch switch** — `SOURCE_SWITCH_BRANCH` is dispatched to the worker, but the
  relay does not consume the worker frame: `repository_worktrees.branch/base_commit` is not updated,
  the returned `head` is the cached value, and the host path lock is held until TTL. Local switch is
  complete.
- **Relay commit for remote relocate** — `SOURCE_RELOCATE` exists on the worker, but the relay has no
  commit path for the returned paths; the use case refuses remote relocate with
  `SOURCE_MUTATION_UNSUPPORTED`. Local relocate (move/adopt) is complete.
- **Terminal ack for remote detach** — `SOURCE_REMOVE` is enqueued, but detach does not wait for the
  worker confirmation before removing relay rows. `deleteFiles=true` on an offline/failing worker can
  leave files and rows out of sync. Local detach is complete.
- **Worker source capabilities from layout-v2 rows** — a source materialized only on a fleet host may
  report `git: false` on the worker even with a primary worktree row. Local relay capabilities are
  correct.
- **Snapshot attachment mode on a worker** — `issue_attachment_add` without `sourceRoot` (snapshot from
  the run root) returns `SOURCE_PATH_UNAVAILABLE` on a fleet worker. Live pointer mode works.
- **Remote heartbeat wiring** — the relay renews `source_path_locks` on `SOURCE_OPERATION_HEARTBEAT`,
  but the worker-side periodic emitter for long clones/relocates is not audited end-to-end.
- **Multi-host lock ordering and try-all-then-release** — local locks are serialized per `(org, host)`;
  the fleet multi-host acquisition policy is not exercised by any local flow.
- **Fleet provisioning path validation audit** — provisioning sends v2 `SOURCE_ATTACH` fields, but the
  full fleet attach/prepare path matrix (worker rejects path, offline host, second host) is unverified.
- **Remote content/routing paths** — relay now sends stored `sourcePath`/`worktreePath`; worker-side
  behavior for search/find-in-files is implemented but not covered by the local test matrix.
- **Snapshot v2 maintenance window** — v1 replicas are rejected on boot; rolling fleet upgrade
  procedure (stop/upgrade all workers and relay together) is an operational step, not code.

## Not deferred (must work now)

- Local attach (folder, git, add-on cloud/git, workspace), normal clone, primary worktree row, sibling
  worktrees, guarded local branch switch, local relocate, local detach with/without files.
- Attaching a folder on a connected SSH host: host picker -> SFTP browse -> `attach-ssh`; source is
  remote path only (no local materialization), terminal/files use the SSH connection.
- Local backup selection, v2 pack/manifest, restore to recorded paths, `externalRemap` (API and UI).
- Agent tools accept/return paths and names, never source/worktree IDs.
