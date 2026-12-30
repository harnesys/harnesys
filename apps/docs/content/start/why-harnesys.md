---
title: "Why Harnesys"
description: "The concrete problem the system addresses, the design properties visible in the codebase, and the trade-offs those choices impose."
order: 1
---

# Why Harnesys

## The problem it solves

A working AI agent needs more than a chat completion: persistent organization state, access to
real files and repositories, model credentials stored safely, tools with enforceable permissions,
human decisions on risky actions, durable thread history, scheduled and event-driven triggers,
and somewhere to run all of it. Harnesys packages those pieces into one self-hosted control plane
with an organization database, a desk UI, a CLI, an HTTP API, and a fleet mechanism for placing
runs on other machines.

The repository implements the pieces as concrete subsystems: per-organization SQLite (or optional
PostgreSQL) storage, a vault encrypted with a master key, agent graphs and runs, approval queues,
source materialization, knowledge indexing, automation triggers, issue boards, workflows,
dashboards, skills, MCP, plugins, add-ons, and multi-host fleet execution.

## Design principles

These properties are observable in the implementation:

- **Host-owned data.** By default all state lives under `HARNESYS_HOME` (default `~/.harnesys`):
  org databases, workspaces, skills, plugin data, keys, VAPID keys, and logs. The host does not
  require a vendor account or cloud service; model and search providers are configured per
  organization.
- **Organization isolation.** Each organization has its own database, settings, vault, sources,
  agents, runs, and membership list. API access is scoped per organization; membership carries
  explicit capabilities.
- **Explicit gates for risky operations.** Tool operations resolve through modes, capability
  packs, permission rules, and approvals. Optional auto mode lets a classifier auto-approve
  routine asks and deny irreversible ones while uncertain calls still wait for a person. Approval
  kinds cover tool calls, spend, memory changes, questions, file access, and agent-configuration
  changes.
- **Sources are first-class.** Agents work against registered sources with host affinity and
  materialized paths. A default `Workspace` source is created with every organization.
- **Graph-defined agents.** Agent behavior is stored as a graph document with typed nodes and
  expression edges, so loops, branches, spawns, handoffs, maps, waits, and tool calls are visible
  and editable.
- **Extensible by files and manifests.** Skills are `SKILL.md` directories, MCP servers are JSON
  config, plugins have manifests, and add-ons ship built-in capability packs.
- **Contracts in code.** Shared Zod schemas in `packages/contracts` define API request and
  response shapes; the host generates `/openapi.json` from its controllers.

## What is deliberately different

- **One host process owns the organization, not the client.** The browser, PWA, desktop shell,
  and CLI are clients of the host API. A worker node is not a second desk: it pairs with a relay
  and executes assigned work.
- **Runs can be local or distributed.** Execution profiles select pools of nodes and optionally
  container isolation; the default `local` profile runs on the host.
- **Approvals are part of execution.** When a permission rule, budget, file policy, or agent
  change requires a decision, the run parks and surfaces an approval item in Inbox, with a
  default decision TTL of ten minutes.
- **Tools are grouped into capability packs and modes.** An agent's toolbelt is bounded by its
  selected capabilities and permissions; modes can swap instructions and tools for a task while
  sharing the rest of the agent configuration.
- **No built-in external identity provider.** Accounts, sessions, invite links, and owner setup
  are handled by the host's own identity store (`identity.db` or Postgres identity tables).

## Trade-offs and limits

- **Single owner bootstrap.** The first owner account can be created only while no users exist;
  the owner-init endpoint accepts loopback peers, so headless deployments usually bootstrap with
  `OWNER_PASSWORD` on first boot. Later invitations create additional accounts.
- **Storage choice.** SQLite is the bare-host default and supports one machine per org database.
  PostgreSQL is optional via `DATABASE_URL`/`STORAGE=postgres`; Docker Compose bundles
  `pgvector/pgvector:pg18`. Add-on `data.db` files still stay on the host data directory.
- **Operating the host is your job.** You provide TLS at a reverse proxy, backups, upgrades, and
  network exposure. The repo ships Compose files, installers, and health endpoints but no managed
  hosting.
- **Worker and SSH features have platform requirements.** Worker installs on Linux/macOS shells
  use systemd or launchd when available, and SSH host features require the OpenSSH client. The
  server release artifacts cover Linux and macOS on x64/arm64; Windows is supported for the
  desktop app, not for `harnesys-host` server binaries.
- **Browser install and push need HTTPS.** Service worker registration, PWA installation, and Web
  Push require a secure context (HTTPS or localhost); on iOS push works only after adding the app
  to the Home Screen.
- **Agent actions are not guaranteed safe.** The shipped license agreement makes clear that model
  output may be wrong and agents can modify files and run commands; permissions, approvals,
  budgets, and backups are the controls available to you.

## Who it is for

The code supports these concrete deployment shapes:

- A single person running the desktop app on macOS, Windows, or Linux with local data and an
  auto-updating sidecar.
- A team running a host on a server behind TLS, with invited member accounts, shared sources,
  boards, and approvals.
- An operator deploying the unified container on a VPS or Dokploy with bundled PostgreSQL (and
  optionally SearXNG).
- A multi-machine setup where a relay coordinates worker nodes enrolled by invite code or
  provisioned over SSH, with execution profiles deciding where runs go.
