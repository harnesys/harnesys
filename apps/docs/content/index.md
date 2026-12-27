---
title: "Harnesys documentation"
description: "User documentation for Harnesys: the self-hosted control plane for teams of AI agents."
order: 0
---

# Harnesys documentation

Harnesys is a self-hosted control plane for AI agents. A host process owns organizations,
projects, agents, threads, runs, tools, providers, and integrations; a web desk (or the desktop
app that bundles the host as a sidecar) is the interface; enrolled worker nodes and SSH hosts can
execute assigned runs.

## Start here

- [Overview](/start/) — what Harnesys is and how the pieces fit.
- [Quick start](/start/quickstart/) — install, create the owner account and organization, connect a
  model, create an agent, and start a thread.
- [Your first agent](/start/first-agent/) — presets, capabilities, limits, access, threads, sharing,
  and schedules.
- [Key concepts](/start/key-concepts/) — organization, project and source, agent, thread and run,
  host and fleet, tools and approvals, add-ons.

## Documentation sections

| Section | What it covers |
| --- | --- |
| [Start here](/start/) | Orientation, concepts, first run. |
| [Install and deploy](/install/) | Requirements, desktop app, Docker, Dokploy, server binaries, PWA, updates, backup. |
| [Desk and UI](/desk/) | Workspace layout, threads, transcript, inbox, notifications, search, settings. |
| [Workspace and IDE](/workspace/) | Sources and projects, files, editor, terminal, source control, previews, workflows, evals. |
| [Agents](/agents/) | Agent configuration, graphs, modes, prompts, memory, capabilities, limits, subagents, teams. |
| [Threads and runs](/threads/) | Conversations, messages, runs, compaction. |
| [Tools and permissions](/tools/) | Tool packs, deferred tools, permissions, contracts, custom tools. |
| [Skills](/skills/) | Built-in, organization, and project skills, authoring and marketplace. |
| [Knowledge and memory](/knowledge/) | Sources, indexing, roots, project and agent memory, organization memory, search. |
| [Models and providers](/models/) | Providers, local runtimes, model roles, settings, usage. |
| [Integrations and add-ons](/integrations/) | Add-ons, apps, MCP, plugins, browser, built-in and third-party integrations. |
| [Automations](/automation/) | Schedules, webhooks, feeds, workflows — trigger types and targets. |
| [Issue board and dispatch](/work/) | Boards, issues, rules, dispatch, flow. |
| [Hosts and fleet](/fleet/) | Local relay, SSH hosts, fleet workers, execution profiles, relay promotion, doctor. |
| [Security and access](/security/) | Accounts, organizations, members, vault, permissions, audit, boundaries, content guard. |
| [CLI](/cli/) | Install, login, sessions, owner init, host commands, reference, update. |
| [API reference](/api/) | Auth, REST routes, contracts, errors, realtime. |
| [Reference](/reference/env/) | Environment variables, data paths, permissions, limits, formats, events, license, glossary. |
| [Troubleshooting](/troubleshooting/) | Installation, deployment, fleet, models, agents, approvals, add-ons. |
| [Docs maintenance](/meta/maintenance/) | How this documentation site is built and maintained. |

## Core concepts at a glance

| Concept | Meaning in Harnesys |
| --- | --- |
| Organization | An isolated workspace with its own database, members, providers, vault, sources, agents, and settings. One machine hosts it as the [relay](/fleet/relay/). |
| Source | A folder, git repository, or cloud-backed project materialized on a [host](/fleet/hosts/). A default source (`Workspace` unless you chose a folder at creation) is created with the organization. |
| Agent | A named, model-backed configuration with instructions, a [graph](/agents/graph/), capabilities, tools, modes, limits, and optional [subagents](/agents/subagents/). |
| Thread and run | A thread is the conversation; a run is one execution of an agent on a message or trigger. Runs can pause for [approvals](/tools/permissions/). |
| Host and fleet | The local machine (relay or worker), SSH-reachable machines, and enrolled [fleet workers](/fleet/fleet/) that accept runs placed through [execution profiles](/fleet/profiles/). |
| Approval | A pending decision in [Inbox](/desk/inbox/) for tool use, spend, file access, memory promotion, agent changes, or questions. |

## Machine-readable docs and API

Every rendered documentation page is built from markdown and written to disk as raw markdown
beside its HTML (`index.md` next to each `index.html`). See [For AI agents](/start/for-ai-agents/)
for paths and usage. The running host also exposes its REST API schema at `/openapi.json`
(API routes under `/api`, probes under `/health/live` and `/health/ready`).

## Where to go next

- New installation: [Installation options](/install/), then [Quick start](/start/quickstart/).
- Moving from another tool or setting up a team: [How Harnesys works](/start/how-it-works/),
  [Organizations](/security/organizations/), [Members](/security/members/).
- Connecting a model: [Providers](/models/providers/) and [Local models](/models/local/).
- Operating a server: [Docker and Compose](/install/docker/), [Backup and restore](/install/backup/),
  [Updates](/install/updates/), [Troubleshooting](/troubleshooting/).
