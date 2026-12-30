---
title: "Execution and placement"
order: 3
description: "Execution profiles, node pools, placement selection, waiting queue, run capacity limits, and agent execution settings."
---

## Execution profiles

An execution profile is a named pool of nodes where runs may execute. Open **Settings → Execution** (the sidebar navigation labels it **Execution**; the route is `profiles`) to list, search, filter, create, and edit profiles.

| Property | Details |
| --- | --- |
| Name | Required and trimmed; an empty name is rejected. |
| Nodes (`nodeIds`) | Hosts that can take runs for this profile. The UI shows each node with its role (`Server` for the relay, `Worker`) and status (`Online`, `Offline`, `Draining`). |
| Isolation | `host` (default) runs on the node directly, or `container` runs each agent in a Docker workspace on the node. |
| Docker image | Optional when isolation is `container`; leave it empty (or send `null`) to use the built-in default `node:22-bookworm` at placement. |
| Host protection (`sandboxPolicy`) | Shown only when isolation is `host`. `off` (Unrestricted, default) runs agent processes as the Harnesys user on the machine. `os` (OS sandbox) uses macOS seatbelt or Linux bubblewrap and limits writes to the workspace and temp. System profiles, including Local, can use OS sandbox. Container isolation ignores OS policy; the stored policy is kept so switching back to host restores it. |
| OS sandbox options | When `mode` is `os`: `network` `deny` (Blocked, default) or `allow`; `env` `whitelist` (Minimal: PATH/HOME/LANG/TERM only, default) or `inherit`; `allowFallback` false (Stop the run, default, fail-closed) or true (Continue without sandbox). Optional `writePaths` / `readPaths` (one path per line in the UI, max 64, each ≤ 1024 characters). Workspace and temp are always writable. `deny` blocks subprocess sockets (shell `curl`/`npm`/`git`). `fetch`, `web_search`, and browser stay available and go through Harnesys `net-host` rules (Access → Rules, and Always allow this host on the approval card): a matching deny wins, a matching allow proceeds, unknown hosts ask. Host files stay readable; shell writes outside the workspace and temp are blocked. The runtime prompt says `Isolation: OS sandbox`. |
| System profile | The `local` profile is created automatically on first organization listing on the relay. It initially contains the relay node, cannot be deleted, and in the UI its relay node checkbox is locked and marked `required`. |

The local profile (`id: "local"`) cannot be emptied while it is the organization default. Profile CRUD endpoints are `GET/POST /api/fleet/profiles`, `GET/PATCH/DELETE /api/fleet/profiles/:profileId`, `PUT /api/fleet/profiles/:profileId/nodes`, `PUT /api/fleet/profiles/default`, and `PUT /api/fleet/profiles/default-sandbox-mode`. `PATCH /api/fleet/profiles/:profileId` accepts optional `sandboxPolicy`. `GET /api/fleet/profiles` also returns `defaultHostSandboxMode` (`off` or `os`, default `off`).

Profile reads (`GET /api/fleet/profiles`, `GET /api/fleet/profiles/:profileId`, and the profile placement queue) require `fleet.read`; profile create/update/node-set/default/delete require `fleet.manage` (owner/admin). Deleting a profile is refused if it is a system profile, if it is the organization default, if any agent uses it as its profile override, or if any board rule references it (`ExecutionProfileInUseException`).

### Setting the default

Every organization has one default profile (`defaultProfileId`). Click **Set default** in a profile's detail sheet. Runs without a more specific profile use this one. The profile detail shows **Default profile** status and the list marks default profiles; the toolbar filters **All**, **Default**, and **Custom**.

### Default host protection for new profiles

**Settings → Execution** has **New host profiles** with **Host protection** Unrestricted or OS sandbox (`defaultHostSandboxMode`). It applies only when you create a profile; existing profiles keep their stored `sandboxPolicy`. Save with `PUT /api/fleet/profiles/default-sandbox-mode` `{ "mode": "off" | "os" }` (`fleet.manage`). The default is `off` (Unrestricted).

## Pools

Each profile is a pool: a node can be listed in several profiles, and a profile can list zero or more nodes. At placement time the relay resolves the effective profile, then evaluates every node in the organization against that profile:

- **not-in-profile** — the node is not a member of the effective profile.
- **offline** — node status is offline (or not `online`).
- **draining** — node status is draining.
- **source-not-ready** — a source required by the run is not ready on that node.
- **docker_missing** — the run needs container isolation and the node has not reported Docker available.
- **os_sandbox_missing** — the run needs host OS sandbox and the node has no macOS seatbelt / Linux bubblewrap (and `allowFallback` is not set).

A source distributed as `ssh` is not runnable at all: placement returns `source-on-ssh-host: <source> lives on an SSH host. Make the host a fleet node to enable agent runs.` A `host-bound` source pinned to a host outside the profile returns `host-bound <source> on <node> is outside profile <profile>. Attach a source on a profile node, add the required host to the profile, or switch the agent profile`.

Eligible nodes are ranked by the fewest `activeClaims` first, then by node id, and the first is selected. The placement request and candidate list are recorded on the run's placement event. Non-eligible reasons are included in that event so you can see why a run is waiting.

### Resolving the profile for a run

`resolveEffectiveProfile` selects the profile in this order:

1. **Thread** — a profile chosen on the thread.
2. **Issue rule** — a profile supplied by an issue rule.
3. **Agent** — the agent's own execution profile override.
4. **Organization** — the default profile.

The selected source (`thread`, `issue-rule`, `agent`, or `organization`) is stored with the selection and shown on placement events. In the agent editor, **Settings → Agent → Execution** shows the **Effective execution profile**, whether it is **Selected by this agent** or **Inherited from organization**, isolation type, and host count. **Agent profile override** lists all profiles or **Inherit from organization**. **Host protection override** inherits the profile, or sets Unrestricted / OS sandbox on the agent (`config.sandboxPolicy`; omit the key to inherit).

Local profile note shown in the agent editor: the local profile runs only on the relay; a file rule pinned to another node needs a profile that includes it.

## Placement queue

When placement finds no eligible node, or capacity admission blocks the run, the run is created with status `waiting` and added to the placement queue for its profile. `GET /api/fleet/profiles/:profileId/queue` returns the queue; the profile detail sheet shows it under **Waiting runs** with:

- trigger kind (`chat`, `issue`, `schedule`, `webhook`, `connector`) and trigger id,
- base priority `P1`–`P4`; issue-triggered items also show the effective priority,
- waiting age in minutes,
- the last placement/capacity reason,
- attempt count and optional expiry,
- candidates with node id prefix, active claim count, eligibility, and exclusion reasons,
- count of eligible vs. total candidates.

Queue ordering is by effective priority, then creation time, then run id. Issue-triggered items age: every 30 minutes waited lowers the effective priority number by one, down to `P1` (lower number is higher priority). Chat runs default to priority 3; issue runs use the issue priority. An item with `expiresAt` in the past is removed; if its run is still `waiting`, the run fails with `miss_stale`.

The placement queue is reconciled on relay start, when fleet events fire (presence, profile changes, node updates), when source materialization changes, and when a run finishes or fails (which also releases its capacity). Reconciliation skips runs that are no longer waiting, reuses an existing active claim when the node still matches, pushes a fresh configuration snapshot to the selected remote node before placing there (requiring the node to acknowledge the current revision), and claims the run briefly while placing so concurrent reschedules do not double-place it.

A thread waiting for a profile shows `Waiting for profile <profileId>` in its wait gate and exposes its position and reasons through the placement event.

## Capacity

Capacity is enforced in two dimensions: run admission and LLM call concurrency.

### Run capacity

Run limits exist at four scopes: **organization**, **board**, **column**, and **agent**.

- **Organization** — **Settings → General → Run concurrency → Concurrent runs** (`maxConcurrentRuns`, blank = unlimited).
- **Board** and **column** — `maxConcurrentRuns` in board settings; columns use the key `<boardId>:<statusKey>`.
- **Agent** — **Concurrent runs** in the agent's Execution settings (`maxConcurrentRuns`; blank = unlimited).

When admitting a run, `evaluateRunCapacity` checks every scope that has a limit. The effective limit is the lowest of the applicable values: a run is queued if any scope is full. When several scopes are full, the reason reports the scope with the smallest remaining headroom, preferring the narrower scope (`column`, then `board`, then `agent`, then `organization`) on ties. The blocked reason has the form:

```text
queued: 3 of 3 runs busy in board Release, position 2 in the waiting queue
```

Usage counts one slot per admitted root run — chats, card runs, automations, and retries — from admission until a terminal status. Child runs, compaction runs, and resume runs take no slot. A run waiting for input keeps its slot. Capacity is released when the run finishes or fails.

The same run capacity checks also run before every workflow agent step attempt, including retries, alongside the organization and agent daily USD budgets. When a budget is exceeded the step is denied with `org_daily_budget_exceeded` or `agent_daily_budget_exceeded`; when capacity is full the step is queued and waits like a root run.

### LLM call capacity

Provider and model concurrency caps completion requests per provider and per model. They are set on the provider (`maxConcurrent`) and model metadata (`maxConcurrent`). Embeddings, image, speech, and transcription calls are not counted. The snapshot used by the matrix tracks concurrent completion requests by provider and model.

### Limits view

**Settings → Limits** shows a read-only live matrix with two panels:

- **Runs** — grouped by Organization, Boards and columns, and Agents, with `limit`, `usage`, `queued`, and over-limit state. Each row links to where its limit is edited.
- **LLM calls** — grouped by Providers and models.

If no limits are configured, the page states that run starts are never queued on capacity. The API is `GET /api/orgs/:orgId/capacity` and requires `org.read`. The matrix refreshes on run lifecycle events and agent/board changes, and has a **Refresh** button with an "as of" timestamp.

## Agent execution settings

In the agent editor's **Execution** pane:

- **Effective execution profile** and **Agent profile override** — choose a profile or inherit the organization default.
- **Host protection override** — inherit the profile (default), Unrestricted, or OS sandbox. OS sandbox does not apply in containers.
- **Default workspace** — thread directory (default), a source root, a folder on the relay, or a custom folder; source and worktree refs can include an optional subfolder (must not start with `/`). New threads for the agent start in their private thread directory when no workspace ref is set.
- **Concurrent runs** — caps simultaneous runs of this agent, including chats; blank is unlimited.
- **Stream idle timeout, ms** — aborts the provider stream when no data arrives for this duration; blank defaults to `300000` ms (5 minutes).

The agent editor and run lifecycle are documented in [Agents](/agents/) and [Runs](/threads/runs/).

## Draining nodes

**Disconnect** in the host sheet or card menu marks a non-relay node `draining`, sends the node command `NODE_DRAIN`, closes its live peer connection, and leaves its record and token intact in the fleet. Consequences:

- `acceptsWork` becomes `false`; the node list and status labels show **Draining**.
- Placement excludes draining nodes with reason `draining`.
- Existing active claims/runs are not cancelled by the disconnect.
- The node stays `draining` when it reconnects or sends heartbeats; the relay does not automatically put it back online.
- **Reconnect** on a draining host clears `draining` and puts the node back to `online`, restoring capacity; it sends `NODE_RESUME` when the worker has a live peer connection.
- To stop using the node entirely, remove it from the fleet. Removal fails pending placements that listed the node and removes it from all execution profiles.

The REST endpoints are `POST /api/fleet/nodes/:nodeId/disconnect` and `POST /api/fleet/nodes/:nodeId/reconnect`; node control requires `fleet.manage`.

The relay node itself cannot be disconnected or removed (`CannotRemoveRelayException`). See [SSH hosts](/fleet/hosts/#removing-hosts) and [Fleet and workers](/fleet/fleet/#health-and-jobs).
