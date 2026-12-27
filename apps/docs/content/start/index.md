---
title: "Overview"
description: "What Harnesys is, what it runs, and how its host, desk, desktop app, workers, and integrations relate."
order: 0
---

# Overview

## What Harnesys is

Harnesys is a self-hosted application for running teams of AI agents against files, repositories,
and connected services. The core is a host process (`harnesys-host`) that serves the REST API,
stores organizations and accounts, schedules runs, enforces permissions and approvals, and talks
to model providers. The web UI (`harnesys-web` or the Vite dev server) is the desk where people
create organizations, configure agents, open threads, review approvals, and operate boards,
dashboards, workflows, automations, and fleets.

The desktop app packages the web UI and a bundled host sidecar into a native window. Command-line
binaries (`harnesys`, `harnesys-host`, `harnesys-web`) install the same services on a server, and
Docker images package the host, web proxy, bundled PostgreSQL, and optional SearXNG.

## What you can do with it

- Create isolated [organizations](/security/organizations/) with local accounts, invited members,
  and capability-based roles.
- Attach [sources](/knowledge/sources/) — folders, git repositories, and cloud sources — and let
  agents read, edit, search, and run terminals inside them.
- Configure [providers and models](/models/providers/) from hosted APIs or local runtimes, then
  create [agents](/agents/create/) from presets or from scratch.
- Run conversations in [threads](/threads/), watch tool calls and [runs](/threads/runs/), and
  decide pending requests in [Inbox](/desk/inbox/).
- Define agent behavior as a [graph](/agents/graph/) with nodes for prompts, model calls, tool
  calls, branches, spawns, handoffs, maps, waits, and more.
- Control tools with [modes](/agents/modes/), capability packs, permission rules, and
  [approvals](/tools/permissions/).
- Extend the system with [skills](/skills/), [MCP servers](/integrations/mcp/),
  [plugins](/integrations/plugins/), and [add-ons](/integrations/addons/).
- Automate work with [schedules and webhooks](/automation/), [issue boards and rules](/work/),
  [workflows](/workspace/workflows/), and [dashboards](/workspace/dashboards/).
- Add more machines as [SSH hosts or fleet workers](/fleet/) and choose where runs execute.

## How the pieces fit

```mermaid
flowchart LR
  Browser["Browser or installed PWA"] --> Web["harnesys-web: SPA + /api proxy"]
  Desktop["Desktop app: Tauri shell"] --> UI["Bundled WebUI"]
  UI --> Host["harnesys-host: API + orchestration"]
  Web --> Host
  Host --> Store["Org DB: SQLite or Postgres"]
  Host --> Home["HARNESYS_HOME: workspaces, skills, keys, logs"]
  Host --> Providers["Model providers and local runtimes"]
  Host <--> Workers["Fleet worker nodes"]
  Host --> SSH["SSH hosts"]
```

The [host](/start/how-it-works/) listens on port `47474` by default (`SERVER_HOST`/`SERVER_PORT`),
and the web proxy listens on `8080` by default, serving the built single-page app and forwarding
`/api/*` and preview hosts to the host. In the desktop app the sidecar runs on `127.0.0.1:47474`
unless another host is already listening there. Fleet workers connect to the relay over HTTP and
WebSocket, receive tickets for queued work, and execute runs on their own machines.

## Who these docs are for

- **Operators** installing, exposing, upgrading, backing up, and troubleshooting a host or fleet.
- **Organization owners and members** configuring accounts, organization settings, providers,
  sources, agents, boards, and automations.
- **Agent authors** designing graphs, prompts, modes, skills, tools, and permissions.
- **Integrators and AI agents** reading the REST API, contracts, CLI, raw markdown docs, and
  environment reference.

## Where to go next

1. [Installation options](/install/) — choose desktop, Docker, Dokploy, or server binaries.
2. [Quick start](/start/quickstart/) — complete first-run setup in the UI.
3. [How Harnesys works](/start/how-it-works/) — relay, desk, workers, runs, tools, and data paths.
4. [Key concepts](/start/key-concepts/) — the vocabulary used across the rest of the docs.
5. [Configuration reference](/reference/env/) and [Data paths](/reference/paths/) — exact paths,
   ports, and environment variables.
