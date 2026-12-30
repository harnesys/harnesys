---
title: "Key concepts"
description: "Definitions of the organizations, sources, agents, threads, runs, hosts, tools, integrations, and approvals used throughout Harnesys."
order: 6
---

# Key concepts

## Organization

An organization is the isolation and ownership boundary. Each one has its own database, settings,
vault entries, members and capabilities, providers and models, sources, agents, threads, issue
boards, dashboards, workflows, automations, knowledge, and add-ons. A machine can host multiple
organizations as a relay; the org switcher selects the active one. The first organization's creator
becomes its owner with the full owner capability preset; other people join through invite links
with a role preset or hand-picked capabilities. See [Organizations](/security/organizations/).

## Project and source

A **source** is a registered working location: a folder on a host (`host-bound`), a path on an SSH
connection (`ssh`), or a cloud source supplied by an add-on (`addon-cloud`). A source has a name,
optional description, UI visibility, host materializations, and optional git metadata (engine,
remote URL, default branch, credential reference, worktrees).

The desk's **Sources** section lists sources, and routes carry a `projectId`: it is the source id
for source-scoped workspace tabs or the organization id for org-level tabs (Home, Issues,
Automations, Dashboards, Settings). Every organization also has a default source named
`Workspace`, created under the org data directory unless you chose an existing folder when
creating the organization. See [Project](/knowledge/project/), [Sources](/knowledge/sources/),
and [Projects](/workspace/projects/).

## Agent

An agent is a named AI configuration and an actor in the organization directory. It has:

- identity fields (name, role, instructions, avatar, department, owner, primary model),
- a graph document defining its execution loop and control flow,
- capability packs, individual tools, plugins, MCP servers, skills, and permission gates,
- modes (named overlays with instructions, tools, packs, and op permissions),
- budgets (single-run steps, tokens, deadline, daily USD, policy, warning and extension knobs),
- shared sources with `read`/`edit` access levels, context/compaction settings, memory policy,
  hooks, and subagents.

Agents can be top-level or delegates (`parentId` set) and active or archived. See
[Agents](/agents/), [Create an agent](/agents/create/), and [Graph](/agents/graph/).

## Thread and run

A **thread** is a conversation and collaboration record. Kinds are `direct` (two-person DM),
`chat` (work with an agent), `group` (multiple people and agents), `issue` (linked to an issue),
`workflow`, and `subagent`. Threads carry title, members, visibility (`org` or `members`), policy
(history mode, responder mode, context files, feedback), workspace reference, run profile, and
activity state.

A **run** is one execution triggered by a message or automation/issue/eval. Lifecycle statuses are
`queued`, `running`, `needs_input`, `waiting`, `completed`, `failed`, `cancelled`, and
`dead_lettered`. Run events, tool calls, approvals, and messages form the thread journal and are
synced incrementally by thread sequence number and streamed live to the desk. See
[Threads and runs](/threads/) and [Runs](/threads/runs/).

## Host and fleet

A **host** is a machine known to an organization:

- the **local** machine (kind `local`),
- an **SSH host** (kind `ssh`) with a saved connection, trusted host keys, auth via SSH agent,
  vault secret key, key file, or password, optional ProxyJump, facts, and jobs,
- a **fleet node** (kind `fleet-node`) with role `relay` or `worker`.

The **fleet** is the set of nodes for an organization. The relay owns the organization; workers
enroll with a one-time invite code, store a local node identity, connect over WebSocket, sync
configuration revisions, send presence, and accept work tickets. Node status is `online`,
`offline` (after 90 seconds without presence), or `draining`. **Execution profiles** group nodes
(and support `host` or `container` isolation with a Docker image) to decide where runs execute;
the `local` profile is the system default. See [Fleet](/fleet/fleet/), [Relay](/fleet/relay/),
[Hosts](/fleet/hosts/), and [Execution profiles](/fleet/profiles/).

## Tool, skill, and knowledge

- **Tool** — a callable operation exposed to an agent. Tools belong to capability packs such as
  `files`, `shell`, `web`, `image`, `lsp`, `mcp`, `memory`, `plan`, `sources`, `issues`,
  `automations`, `dashboards`, `feeds`, `workflows`, `threads`, `agents`, `org-admin`, `manager`,
  `directory`, and `decision`; they can be exposed directly or deferred behind tool loading.
- **Skill** — a `SKILL.md` directory with instructions and optional references/scripts that
  agents load on demand. Skills exist in built-in assets, the host system skills directory,
  per-organization `skills/`, project-level locations, and marketplace installs.
- **Knowledge and memory** — knowledge is indexed content from sources/roots for retrieval
  (full-text or embedding-backed), while memory stores facts, pins, semantic records, and
  organization-level consolidation/promotion. See [Tools](/tools/), [Skills](/skills/),
  [Knowledge](/knowledge/), and [Memory](/knowledge/memory/).

## Add-on and integration

An **add-on** is a packaged extension with a manifest, trust level (`builtin`, `local`,
`external`), runtime profile (`trusted` or `restricted`), activation mode (`lazy` or `resident`),
permissions with risk levels, and contributions to platform families: tool packs, triggers,
events, jobs, workers, routes, transports, hooks, notifications, content, config, views, source
kinds, MCP, LSP, and viewers. Built-in add-ons are enabled per organization from Settings →
Add-ons; installed packages can be scanned, granted permissions, configured, updated, rolled
back, or uninstalled.

**Integrations** in the desk include add-ons, **Apps** (shared application/account connections
used by add-ons), **MCP** servers, **plugins**, and the built-in **browser** pack settings. See
[Integrations](/integrations/) and [Add-ons](/integrations/addons/).

## Permission and approval

- **Permission gates** — modes assign `allow`, `ask`, or `deny` to tool permission keys
  (`tool:<name>` or `tool:<name>:<action>`). Agents can also carry a permission map, and
  organization permission rules apply to `fs-path` (absolute path patterns), `shell-cmd`
  patterns, `op`, `ssh-host`, and `net-host` (hostname, `*.example.com`, IP, or `*`), with effects `allow` or `deny`. File path rules must be
  absolute.
- **Approval** — a request that pauses a run until a person decides. Approval kinds are `tool`,
  `spend`, `memory`, `question`, `file_access`, and `agent_change`; statuses are `pending`,
  `approved`, `denied`, `cancelled`, and `superseded`. Decision scopes can be `once`, `run`, or
  `always` where supported; options are `approve`, `approve_once`, `deny`, `block_path`, and
  `close`. Approvals appear in [Inbox](/desk/inbox/) and inline in threads; surfaces include web,
  Telegram, push, and system.

See [Tools and permissions](/tools/), [Permission matrix](/reference/permissions/), and
[Approvals](/tools/permissions/).
