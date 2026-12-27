---
title: "How Harnesys works"
description: "How the host, web proxy, desktop shell, relay/worker fleet, runs, permissions, storage, and extensions relate."
order: 3
---

# How Harnesys works

## Relay, desk, and workers

Harnesys separates the control plane from the interface and from execution machines.

- **Host (`harnesys-host`)** is the API and orchestration process. It listens on `SERVER_HOST`
  (default `0.0.0.0`) and `SERVER_PORT` (default `47474`), serves routes under `/api`, exposes
  `/health/live`, `/health/ready`, `/metrics`, and `/openapi.json`, and runs the application's
  schedulers, workers for local runs, source watchers, and preview gateway.
- **Web (`harnesys-web`)** serves the built single-page app from `HARNESYS_WEB_STATIC`, answers
  `/healthz`, forwards `/api/*` and WebSocket upgrades on `/api/*` to `HARNESYS_UPSTREAM`, and
  routes preview-subdomain hosts to the host. It sets security headers and immutable caching for
  `/assets/`, and falls back to `index.html` for client-side routes.
- **Desk** is the WebUI: the sidebar sections Inbox, Threads, Issues, Feeds, Sources,
  Dashboards, Experiments, Workflows, Automations, Git, and Terminal, plus the workspace/tab
  area, assistant chat, and settings. The same build is used in the browser, as a PWA, and in the
  desktop app.
- **Desktop** is a Tauri shell around the WebUI build. It bundles `harnesys-host` and
  `harnesys-rg` as sidecars plus server assets and add-ons. On launch it checks whether something
  already listens on the host port (default `47474`); if not it spawns the sidecar on
  `127.0.0.1` and waits for `/health/live` before showing the window.
- **Organizations** live on a **relay**: the host that owns the organization database, files,
  and fleet coordination. A second machine can join as a **worker** by pairing with the relay
  using an invite code. Workers keep a local identity file, connect to the relay, sync
  configuration, send presence heartbeats, and accept work tickets. Node status becomes `offline`
  after 90 seconds without presence. The relay role can be moved to a worker through the Fleet
  promote flow (UI or CLI).
- **SSH hosts** are separate from fleet workers: the host can manage SSH connections (password,
  key, or agent auth; optional ProxyJump; trusted host keys), run a doctor, install or update a
  worker over SSH, and open tunnels. See [Hosts](/fleet/hosts/) and [Fleet](/fleet/fleet/).

```mermaid
sequenceDiagram
  participant Browser as Desk
  participant Host as Relay host
  participant Worker as Worker node
  Browser->>Host: POST message in thread
  Host->>Host: Create run and admit against capacity
  Host->>Worker: Send work ticket
  Worker->>Worker: Execute graph and tools
  Worker->>Host: Stream run events and updates
  Host-->>Browser: SSE updates
  Host-->>Browser: Approval needed in Inbox
```

## Organizations and projects

The first owner account is stored in the host identity database. Creating an organization makes
the current machine the relay, creates the organization database, adds the creator as a member
with owner capabilities, creates the local execution profile, and either attaches the working
folder you chose or creates the default `Workspace` source under the org data directory. A
machine can hold several organizations; the org switcher changes the active one.

Within an organization, **sources** represent folders, git repositories, or cloud sources. Each
source has a distribution (host-bound, SSH, or add-on cloud), materialization records per host,
and optional working trees. Projects, files, editor tabs, terminals, git operations, and agent
default workspaces refer back to sources. Knowledge roots and indexes are built over sources and
paths.

## Threads and runs

A **thread** is a conversation attached to an agent, a direct message, or a group of actors.
Sending a message or firing a trigger creates a **run** that executes the agent's graph:

1. The graph starts at its primary node (typically `core:start` → `llm:generate`).
2. If the model returns tool calls, a `tool:call` node executes them with the run's permissions;
   edges can branch to spawn, handoff, map, wait, or back to the model node.
3. Tool calls that need permission, budget, file access, memory promotion, an agent change, or a
   user question create an **approval** and park the run.
4. Events, messages, tool calls, and approvals are recorded in the thread journal and streamed
   to the desk over SSE; the inspector exposes files, memory, and request details.

Runs can run on the local relay or be placed on worker nodes by execution profiles. Placement
considers online status, `acceptsWork`, profile membership, and capacity; queued work shows
reasons in the placement queue. See [Threads and runs](/threads/), [Execution profiles](/fleet/profiles/),
and [Agents → Graph](/agents/graph/).

## Tools, skills, and permissions

An agent's effective toolbelt comes from its capabilities, tool allowlist, modes, skills, and MCP
servers. Capability packs group tools (files, shell, web, image, LSP, MCP, memory, plan, sources,
issues, automations, dashboards, feeds, workflows, threads, agents, org admin, manager, directory,
decision). Tools can be exposed directly or deferred.

Permissions are layered:

- **Modes** carry instructions, tool lists, capability packs, and op permissions
  (`allow`/`ask`/`deny`), including the default mode and installed mode presets.
- **Permission rules** match operation, filesystem path, shell command, or SSH host and resolve
  to allow or deny.
- **Approvals** park a run when something requires a decision. Kinds include `tool`, `spend`,
  `memory`, `question`, `file_access`, and `agent_change`; options include approve, approve once,
  deny, block path, and close.
- **Secrets** live in the organization vault (encrypted entries or readable variables) and are
  referenced by name rather than placed in prompts or source files.

See [Tools and permissions](/tools/), [Vault](/security/vault/), and [Security boundaries](/security/boundaries/).

## Where data lives

The host resolves `HARNESYS_HOME`; if unset it uses `~/.harnesys` (Docker images set it to
`/data`). The default SQLite layout keeps:

- `config.json` — host id, name, listen address, token, optional public origin, mode `0600`.
- `machine.json` — organization list and active org id, mode `0600`.
- `identity.db` — users, sessions, memberships; `machine.db` — presets, EULA, plugins, machine
  settings.
- `orgs/<orgId>/org.db` — per-organization database, plus org-local `settings.json`, `mcp.json`,
  `lsp.json`, `skills/`, `plugins/`, `plugins-data/`, and thread files.
- `data/orgs/<orgId>/sources/Workspace` — default workspace source and other org data.
- `nodes/<orgId>.json` — worker identity (relay URL, node id, token, ticket key) for worker
  machines, mode `0600`.
- `master.key` — generated 32-byte key (base64) protecting vault entries, or configure
  `HARNESYS_MASTER_KEY`; `push-vapid.json` — generated Web Push keys, mode `0600`.
- `marketplaces/`, `run/` (runtime sockets), `logs/`, and migration backups.

With `STORAGE=postgres` and a `DATABASE_URL`, identity, machine, and org tables live in
PostgreSQL while files, add-on data databases, and generated artifacts remain under the host data
directory. See [Data paths](/reference/paths/) and [Storage and environment](/reference/env/).

## Extending the system

- **Skills** add instructions and bundled resources that agents load on demand; they live in
  built-in assets, the system skills directory, per-org skills, project skills, and marketplace
  installs.
- **MCP** servers can be configured per organization or project in JSON and exposed as tools.
- **Plugins** extend the desk and runtime with manifest-defined components.
- **Add-ons** package integrations, capability packs, triggers, notification channels, and
  settings; some are built in and others are installed per organization.
- **Automations and workflows** reuse agents and scripts through schedules, webhooks, feeds, and
  issue-board rules.
- **Presets** bundle reusable agent or board configurations and can be exported/imported.
- **API and CLI** expose the same operations programmatically; `/openapi.json` documents the REST
  surface, and the CLI covers login, owner init, host invite/enroll/promote/retarget/doctor, and
  updates.
