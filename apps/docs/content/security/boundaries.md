---
title: "Boundaries and isolation"
order: 7
description: "Where agent code runs, how file access rules and approvals constrain paths, shell and SSH rules, credential boundaries, and how untrusted content is handled."
---

## Where code runs

Every run is placed on one node selected from the effective execution profile:

- **Host isolation** (`isolation: "host"`) executes the agent process directly on the selected node's operating system as the user running the relay or worker service.
- **Container isolation** (`isolation: "container"`) executes the agent inside a Docker workspace container on the node. The container uses the profile's `dockerImage` when set, otherwise the default `node:22-bookworm`. Placement excludes nodes that have not reported Docker available (`docker_missing`) when the run needs a container. Docker availability is reported on heartbeats and probed on the relay; the host doctor checks whether the SSH user is in the `docker` group.

Nodes are:

- **Relay local node** — runs when the local profile or another profile includes the relay's node id.
- **Fleet workers** — accepted only when online, non-draining, in the profile, with required sources ready and Docker available if the run is containerized. Workers receive a configuration snapshot and a task envelope; they do not receive the organization database or Vault contents.
- **SSH-only hosts** — provide terminals, SFTP folder browsing, and folder sources, but cannot execute runs. Placement returns `source-on-ssh-host: ... lives on an SSH host. Make the host a fleet node to enable agent runs.` Provisioning the host moves its SSH sources to a fleet node as `host-bound` sources.
- **Host-bound sources** — must run on their owning node; if that node is outside the profile, placement fails with an explanation naming the source and host.

Container workspaces mount the organization data directory, the primary/thread directories, and non-wildcard allow-rule directories declared for the agent on that host. Source anchors can be a source, a worktree, or a folder.

```mermaid
flowchart LR
  Browser["Browser or desktop UI"] --> Web["harnesys-web: SPA, /api proxy and preview hosts"]
  Web --> Host["harnesys-host: API, scheduling, approvals and policy"]
  Host --> Store["Organization database and data directory"]
  Host --> Vault["Vault encrypted with the master key"]
  Host --> Local["Relay local node"]
  Host -->|"configuration snapshot and task envelope; no database or Vault values"| Worker["Fleet worker node"]
  Local -->|"host isolation"| RelayOS["Relay OS process"]
  Local -->|"container isolation"| RelayContainer["Docker container with mounted workspace directories"]
  Worker -->|"host isolation"| WorkerOS["Worker OS process"]
  Worker -->|"container isolation"| WorkerContainer["Docker container with mounted workspace directories"]
  Worker -.->|"resolve Vault names only for an active lease"| Vault
  Host -.->|"SSH management, terminals and SFTP sources; no agent runs"| SSH["SSH host"]
```

## File boundaries

File access for agent tools is controlled by `fs-path` permission rules stored per organization. Each rule has:

- `agentId` — an agent id or `null` for organization-wide rules; agent-specific rules include the agent's ancestor lineage so child agents inherit parent rules,
- `hostId` — host scope or `null` for all hosts,
- `pattern` — an absolute path pattern (both create APIs require patterns to start with `/`; for example `/Users/me/Projects/**`),
- `action` — `read` or `edit` (the file-rules create API requires it; permission-rules defaults an omitted `fs-path` action to `read`; stored rules always read back as `read`/`edit`),
- `effect` — `allow` or `deny`.

File rules are `fs-path` rows in the organization permission-rule store. They can be created through either REST view: `GET/POST/DELETE /api/orgs/:orgId/file-rules` uses `pathPattern` (mapped to the stored `pattern`), while `GET/POST/DELETE /api/orgs/:orgId/permission-rules` with `kind: "fs-path"` manages the same rows alongside `shell-cmd`, `op`, `ssh-host`, and `net-host` rules. Both views validate absolute patterns and return the same rows. Approving a file-access request can add an allow rule for the requested path and scope (`once`, `run`, `always`); denying with `block_path` adds a deny rule.

At runtime, file tools canonicalize target paths relative to the run working directory and pass them through the file access policy before reading or writing:

- A denied path fails with `File access denied: <target> (<reason>)`.
- A path that needs approval raises a `file_access` approval card; the agent waits for a person to decide.
- Search/glob tools filter results to allowed paths (or approved roots).
- Container workspaces only mount the directories the agent is allowed to use, so paths outside the declared mounts are not visible inside the container.

The workspace itself is bounded by sources and folder anchors: the default workspace is the thread directory, or a configured source/folder; tools resolve relative paths against the run working directory. See [Workspace files](/workspace/files/) and [Permission gates](/tools/permissions/).

## Network and shell

- **Shell commands** are governed by the agent's tool pack and permission gates. Shell permission rules of kind `shell-cmd` can allow or deny command patterns. When shell allow/deny patterns exist for an agent or organization, they replace the shell pack's spec allowlist/blocklist; they only constrain the capability and never enable the shell pack for an agent that does not have it enabled. Approving a command approval with scope `always` can persist a shell allow rule; `block_path`/deny persists a deny rule.
- **Tool operations** can require approval through permission gates (`tool` approvals) or durable operation grants. Permission decisions support `once`, `run`, and `always` scopes. Durable operation grants are stored per agent and operation.
- **SSH host targets** — agents that can request SSH targets are gated by `ssh-host` permission rules. A deny rule matching the host wins; an allow rule approves the host; when any allow rule exists for the agent/org, the org is in allowlist mode and unknown hosts require approval. With no SSH host rules, process permissions govern the request.
- **Network destinations** — `fetch`, `web_search`, and browser tools are gated by `net-host` rules (hostname, `*.example.com`, IP, or `*`). Deny wins; allow proceeds; any allow rule or OS sandbox `network` `deny` makes unknown hosts ask. Always allow this host writes an allow rule. Subprocess sockets are not filtered by `net-host`; OS sandbox Network: Blocked stops them.
- **Model/tool effects** — writing/editing files may be pre-approved or gated by rules; commands, external calls, and sensitive tools raise approval cards in the desk or other surfaces. Approvals can be approved once, approved for the run, approved for all, denied, blocked by path/rule, or closed; closed approvals do not resume the run.
- **Outbound network from the relay and workers** depends on the host's own network; content guard does not block network access, it screens untrusted content read by agents. Tunnel connectivity makes a worker's local server reachable through an SSH reverse tunnel from the relay; the worker still connects outbound to the relay for fleet traffic.
- **Browser automation** can use saved website credentials; the UI marks whether a combination is hardened (Shell = Deny) or explicitly insecure (Shell allowed) on agent settings. Browser logs/requests are handled by the browser add-on. See [Browser](/integrations/browser/).

## Auto mode classifier

Auto mode (`Settings → Agent setup → Auto mode`, with optional per-agent overrides) can replace a person on ask gates for routine calls, but it is a convenience layer, not a boundary: hard denies, file and shell rules, path blocklists, sandbox restrictions, capability allowlists and `PermissionRequest` hook blocks run before it, and any classifier error or uncertainty fails closed to an approval card. Its calls are recorded in the usage ledger as `tool.auto_mode`. See [Permission gates](/tools/permissions/).

## Credential boundaries

- **User requests** authenticate with bearer access tokens and resolve an organization principal with capability list. Tokens belong to a session family; refresh reuse revokes the family. There is no cross-organization capability borrowing: the org is taken from the path or `X-Org-Id`, must match, and capabilities come from the membership for that org.
- **Workers** authenticate with a per-node bearer token (stored hashed on the relay) and can perform only node actions: `heartbeat`, `work.claim`, `fleet.channel`, `source.materialize`, `run.execute`. A worker can resolve Vault names only for a run whose active lease it owns or for a valid consumed source operation grant. Node tokens are rotated with a new ticket key; removing a node revokes its token row, sends `NODE_REMOVED`, and rotates the ticket key.
- **Node tickets** are short-lived signed tokens (30 seconds; 60 seconds for terminal actions) issued by a signed-in user to target a node, with an explicit action list the user is authorized for. Local host routes verify the ticket signature with the organization ticket key, check org/node binding, and consume the ticket. A ticket cannot target an SSH connection or another host (`ticket-bound requests cannot target an SSH connection`, `ticket bound to the local host only`).
- **SSH host credentials** are stored as Vault references, never in the connection record. Agent/default auth uses the relay's SSH agent and `~/.ssh/config`; key-file auth stores a path on the relay, not the key contents. At connection time, password/key material is written to `0600` temporary files under the relay run dir and deleted afterward; passphrase-protected keys are copied and stripped only in the temporary copy. Host keys are pinned per connection and verified on every connection; a changed key blocks until a user verifies and confirms the new fingerprint.
- **Vault**: entries are encrypted with AES-GCM under a 32-byte master key (`HARNESYS_MASTER_KEY` or `$HARNESYS_HOME/master.key`, mode `0600`). Secrets are write-only through the API and UI; variables are readable. Vault access requires organization membership. See [Vault and secrets](/security/vault/).
- **Approvals**: agents cannot decide approvals; a person must decide, and eligibility is restricted to the target, agent owner, accountable lead/deputy in the unit chain, or `org.update` holders. The first decision wins; approval decisions expire after 10 minutes.
- **Local CLI files**: `session.json`, `machine.json`, `config.json`, and worker identity files are written with mode `0600` and checked by `harnesys host doctor`.
- **License consent**: the EULA gate blocks the app until the current agreement (`harnesys-eula-1.0.1`) is accepted; consent is stored with a timestamp.

## Trusted vs untrusted content

Content guard (`Settings → Content guard`) is the built-in boundary between untrusted content and the model:

- The policy defines four seams: `tool_output`, `external_event` (inbound transport messages), `memory_fact` (memory facts projected into the agent's context), and `skill` (bodies loaded by `load_skill`/`Skill`). Runtime wiring screens tool results and skill loads, inbound transport messages from add-on transports, and projected semantic memory facts.
- A Decision-kind model classifies content into `none`, `injection_attempt`, `policy_violation`, or `credential_leak`, with a confidence score checked against the threshold (and any signal floors). Built-in regex rules plus custom rules provide a heuristic prefilter and signal list; trusted path prefixes and tool scope exclusions let legitimate content bypass screening.
- **Dry run** records verdicts and planned actions without changing delivered content; **Enforce** tags, quarantines, or blocks flagged content. Inbound messages are always blocked when flagged, even if the policy's on-hit action is tag or the content hash was released. Quarantine withholds the content from the agent and provides a notice with the content hash and finding id; a person can release the exact content hash from **Findings**, and releases expire after `releaseDays`.
- **Trusted paths** skip screening for tool results whose target matches a configured path or URL prefix (up to 50 entries). Sources added through **Add source** are trusted by default unless the checkbox is cleared. Inbound transport messages carry no target, so trusted paths do not skip them.
- **Budget and cache caps** bound guard calls per run and per day and USD per day; guard calls are billed to the organization and do not reduce agent budgets. When the model is missing, the budget is exhausted, or the answer is invalid, the scan is skipped and recorded with the skip reason; the content is passed as-is.
- Rule hits and excerpts stored in findings redact secret-looking matches, and excerpt length is configurable (0 = signals only). Findings retention and release lifetime are configurable.

The full decision model, rule list, findings UI, and settings are in [Content guard](/security/guard/).

## Related pages

- [Security model](/security/)
- [Permission gates](/tools/permissions/)
- [Approvals troubleshooting](/troubleshooting/approvals/)
- [Workspace files](/workspace/files/)
- [Execution and placement](/fleet/profiles/)
- [SSH hosts](/fleet/hosts/)
- [Host doctor](/fleet/doctor/)
- [Content guard](/security/guard/)
