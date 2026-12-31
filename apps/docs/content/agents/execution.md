---
title: "Execution and placement"
order: 6
description: "Execution profiles, host selection, placement queues, concurrency, timeouts, and workspace selection for agent runs."
---

## Where agents run

Every agent run is placed on one host through an execution profile. The profile decides which nodes are candidates and whether the run executes directly on the host or in a container.

Profiles have:

- an id — `local` is the built-in system profile (the relay host), other profiles are organization UUIDs;
- a name and `system` flag;
- a set of fleet node ids (the pool);
- isolation `host` or `container`; container isolation requires a Docker image (`dockerImage is required when isolation is container`, default when omitted on placement is `node:22-bookworm`);
- host protection (`sandboxPolicy`, default `{ "mode": "off" }`) — Unrestricted or OS sandbox on host isolation; ignored in containers. OS sandbox with `network` `deny` (default) blocks subprocess sockets; `fetch`, `web_search`, and browser still run through Harnesys and ask for unknown hosts (`net-host` rules); host files stay readable;
- a default flag per organization.

The organization has one default profile. If none is set, the local profile is used. System profiles cannot be renamed, deleted, or switched to container isolation; the local profile cannot be emptied while it is the default. A custom profile can be deleted only when it is not the organization default and not used by any agent or board rule (`ExecutionProfileInUseException`).

## Host selection

The agent's effective execution profile is resolved with this precedence (highest first):

1. **thread** — a profile bound on the thread;
2. **issue-rule** — a profile selected by an issue board rule;
3. **agent** — the agent's `executionProfileId` override;
4. **organization** — the organization default profile.

The Execution pane shows **Effective execution profile**, its name, who selected it ("Selected by this agent" or "Inherited from organization", optionally "(none set)"), isolation, and host count. **Agent profile override** offers **Inherit from organization** or any profile by name (default marked). **Host protection override** offers **Inherit from profile** (default; omits `config.sandboxPolicy`), **Unrestricted** (`{ "mode": "off" }`), or **OS sandbox** (`{ "mode": "os" }`). A one-line hint shows the effective policy (Unrestricted vs OS sandbox from the profile when inheriting). OS sandbox does not apply in containers. When the effective profile is `local`, the pane notes: "Local profile runs only on the relay. A file rule pinned to another node needs a profile that includes it."

Placement evaluates nodes across the profile and presence list:

- A candidate is eligible only if it is **in the profile** (and matches any pinned host affinity), is **online** (offline and draining nodes are excluded), has required **sources ready** when the run anchor is a source (or worktree host), has Docker available when container isolation is requested (`docker_missing` otherwise), and has OS sandbox tools when host OS sandbox is required without fallback (`os_sandbox_missing` otherwise).
- Source constraints: an SSH source fails placement with `source-on-ssh-host`; a host-bound source pinned outside the profile fails with an explanation naming the source and host ("Attach a source on a profile node, add the required host to the profile, or switch the agent profile").
- Among eligible nodes, the node with the fewest active claims wins; ties break by node id.

```mermaid
flowchart TD
  Thread["1. Thread profile binding"] --> Effective["Effective execution profile"]
  Rule["2. Issue-rule profile"] --> Effective
  Agent["3. Agent execution profile override"] --> Effective
  Org["4. Organization default profile"] --> Effective
  Effective --> Eval["Evaluate nodes in the profile"]
  Eval --> Check{"Any eligible node?"}
  Check -->|"no: not-in-profile, offline, draining, source-not-ready, docker_missing or os_sandbox_missing"| Wait["Run waits in the placement queue with candidate reasons"]
  Check -->|"yes"| Pick["Pick fewest activeClaims, then node id"]
  Pick --> Cap{"Capacity slot available?"}
  Cap -->|"no"| Wait
  Cap -->|"yes"| Place["Place run on selected node"]
  Wait --> Recheck["Re-evaluated when fleet, profiles, sources or runs change"]
  Recheck --> Eval
```

The placement decision is appended to the thread as a `placement.decided` event with profile source, candidate list, reasons, and a human-readable summary. If no node is eligible, the run waits with a placement-unavailable reason rather than running elsewhere. See [Fleet](/fleet/fleet/), [Hosts](/fleet/hosts/), and [Execution profiles](/fleet/profiles/).

## Execution profiles

In the agent dialog the override is optional; profiles themselves are managed under Settings → Infrastructure → Execution. The profile editor sets name, isolation, Docker image, host protection (when isolation is host), and member nodes. Node entries expose role (`relay` or `worker`) and status (`online`, `offline`, `draining`). Pushing profile changes emits a fleet event so connected nodes refresh. Host protection default for new host profiles is Unrestricted (`off`); the organization default is `defaultHostSandboxMode` and does not change existing profiles.

Validation rules in the API: names are trimmed non-empty; node ids must be unique; updates must include a `dockerImage` whenever isolation is `container`; unknown profile ids fail agent validation with `unknown executionProfileId: <id>`.

## Pools and queues

A profile is a pool of eligible nodes. Work can still wait in two queues:

- **Placement queue.** Runs that cannot be placed yet (no eligible node, source not ready, snapshot not yet acknowledged by a remote node, or capacity unavailable) are stored as pending placements. `GET` placement queue views rows with run id, thread id, profile id, age, base priority (1–4), effective priority (issue-triggered rows increase with waiting time), trigger kind and id, last reason, attempt count, expiry, and per-candidate eligibility with reason and active claim count. Rows are sorted by queue ordering.
- **Run capacity queue.** Before a run is placed or retried, admission checks concurrent run limits at four scopes: organization, agent (`config.maxConcurrentRuns`), board (`board.maxConcurrentRuns`), and board column (`status.maxConcurrentRuns`), plus extra scopes where applicable. If any scope is full, the run is not failed; it is queued with a reason such as `queued: 3 of 3 runs busy in agent X, position 2 in the waiting queue` and retried when capacity frees. See [Limits](/reference/limits/) and [Boards](/work/boards/).

When a remote node is selected, the run is placed through a `RUN_PLACE` command carrying a task envelope and an organization execution snapshot revision; placement waits until the node acknowledges that revision. Work claims have a lease and epoch, and expired claims are reaped.

## Concurrency, timeouts, and workspace

The Execution pane also controls per-run runtime behavior:

- **Host protection override** (`config.sandboxPolicy`) — inherit from the profile (omit or delete the key), Unrestricted (`{ "mode": "off" }`), or OS sandbox (`{ "mode": "os" }`). Existing agents inherit. Agent override wins over the profile on host isolation; container isolation ignores OS sandbox. Default is off (Unrestricted) at the profile; the agent form default is inherit.
- **Concurrent runs** (`config.maxConcurrentRuns`) — positive integer or blank for unlimited. Caps how many runs of this agent execute at the same time, including chat runs. Validation: `maxConcurrentRuns must be a positive integer or null`.
- **Stream idle timeout, ms** (`config.generation.streamIdleTimeoutMs`) — aborts the provider stream when no data arrives for this long. Placeholder `300000` ms (5 minutes). Must be a positive integer.
- **Default workspace** — sets `defaultWorkspaceRef` for new threads started by this agent (Thread directory, a source root with optional subfolder, or a custom absolute folder). See [Access and file rules](/agents/access/) for workspace validation and root boundaries.

Model-level retry, stall watchdog, context, and rate-limit settings live under [Models and context](/agents/context/). Budget limits live under [Budgets and limits](/agents/limits/).

## Placement failures and waiting

There is no automatic fallback to a different profile. A run either places inside its effective profile or waits; changing the agent override, thread setting, organization default, profile node list, node state, or source readiness lets the pending run place on a later retry. Common placement states and fixes:

| Symptom | Cause and fix |
| --- | --- |
| `not-in-profile` | Node is not in the profile; add it to the profile or choose a profile that includes it. |
| `offline` / `draining` | Node cannot accept work; bring it online or wait until draining completes. |
| `source-not-ready` | Required source or worktree host has not materialized on any eligible node; prepare the source there. |
| `docker_missing` | Container profile selected but the node has no Docker; enable Docker on the node or use host isolation. |
| `os_sandbox_missing` | Host OS sandbox is required and the node has no macOS seatbelt / Linux bubblewrap (and fallback is not allowed); install the sandbox tools, allow fallback on the profile, or switch to Unrestricted. |
| `host-bound source outside profile` | Add the source's host to the profile or move the source/profile. |
| `source-on-ssh-host` | SSH-hosted source cannot run agents; register the host as a fleet node. |
| `profile has no member nodes` | Add nodes to the execution profile. |

Timed-out remote placement leases and attempts are recorded on the queue row; retries re-evaluate eligibility and capacity.
