---
title: "Use cases"
description: "Concrete workflows the implemented features support, with the sections that configure each one."
order: 2
---

# Use cases

Each pattern below maps to features present in the host and desk. Use the links to go to the
configuration details; this page does not duplicate them.

## Business workflows

- **Scheduled or event-driven agent work.** Create an [automation](/automation/) from the sidebar
  or the home **New automation** action, pick a trigger kind, choose an agent, and optionally
  target a dedicated thread, an existing thread, a workflow, or pre/post scripts. Triggers run
  with the agent's configured model, tools, workspace, and approvals.
- **Multi-step processes.** [Workflows](/workspace/workflows/) chain agent steps, branches,
  scripts, approvals, and human gates with reusable inputs and artifacts.
- **Intake and dispatch.** [Issue boards](/work/boards/) hold cards in columns; [rules](/work/rules/)
  can assign an agent or role and start a run when a card enters a column. [Dispatch](/work/dispatch/)
  and escalation policies handle stuck or aged work.
- **Reporting.** [Dashboards](/workspace/dashboards/) render live widgets backed by organization
  data and APIs; usage and budgets are visible under Settings → Usage and Limits.

## Software work

- **Repository projects.** Attach a local folder or git repository as a source under
  [Sources](/knowledge/sources/). Agents can inspect files, edit them, run commands, open
  terminals, and work in git branches or worktrees; see [Editor](/workspace/editor/),
  [Terminal](/workspace/terminal/), and [Source control](/workspace/source-control/).
- **Coding agents.** The built-in Coder preset uses a start → model → tool call → end graph with
  file and shell tools. Configure tools, context, memory, and budgets in
  [agent configuration](/agents/create/).
- **Review and verification loops.** Use workflows with a reviewer or verifier step, issue-board
  rules with `GUARD_ON_FAIL` reactions (`block`, `needs_owner`, `skip`), and human approvals for
  changes that need sign-off.
- **Multiple hosts.** Place builds or test runs on worker nodes or SSH hosts through
  [execution profiles](/fleet/profiles/), and keep shared sources available where the work runs.

## Research and knowledge

- **Indexed project knowledge.** Add [knowledge roots](/knowledge/roots/) and use
  [indexing](/knowledge/indexing/) (full-text or embeddings) so agents can search local documents
  and code.
- **Web research.** Configure the [browser pack](/integrations/browser/) with search providers
  (including a self-hosted SearXNG URL), and let agents use the web tools to search and fetch
  pages inside approved permissions.
- **Durable memory.** Agents can write [memory](/knowledge/agent-memory/) facts; organization-level
  [memory](/knowledge/org-memory/) adds pins, promotion rules, and consolidation passes.
- **Research workflows.** The bundled workflow templates include deep research, cross-check, and
  decision-triage graphs; see [Workflows](/workspace/workflows/) and
  [built-in templates](/agents/graph/templates/).

## Personal automation

- **Desktop companion.** The [desktop app](/install/desktop/) runs the host sidecar on
  `127.0.0.1:47474`, keeps a tray menu of agents, can start minimized at login, and auto-updates
  from signed releases.
- **Phone or tablet app.** Install the HTTPS-served desk as a [PWA](/install/pwa/) with a cached
  shell, home-screen icon, and optional Web Push notifications.
- **Recurring personal tasks.** Schedules and webhooks can run an agent on a dedicated thread;
  files and the [editor](/workspace/editor/), knowledge search, and connectors are available
  without building a multi-team board structure.

## Team supervision

- **Shared organization with roles.** Invite members with role presets or hand-picked
  capabilities under [Members](/security/members/). People and agents share one actor directory.
- **Approvals and questions.** Pending tool, file, spend, memory, agent-change, and question
  approvals appear in [Inbox](/desk/inbox/) and can also be delivered by push or notification
  channels. Thread view also shows inline approval cards.
- **Visibility and control.** Use [audit](/security/audit/) for security and fleet events,
  [usage](/models/usage/) and [limits](/reference/limits/) for budgets and concurrency, and
  [content guard](/security/guard/) to screen untrusted content before agents read it.
- **Shared threads.** Thread settings include **Share with org**, member management, archive,
  mute, and thread policies; see [Threads](/desk/threads/).

## Choosing a starting point

| Goal | Start with |
| --- | --- |
| Try the app on one machine | [Desktop app](/install/desktop/) then [Quick start](/start/quickstart/). |
| Run a host for a team | [Docker and Compose](/install/docker/) or [Dokploy](/install/dokploy/), then invite members. |
| Automate a recurring task | [Quick start](/start/quickstart/), then [Automations](/automation/) and [Your first agent](/start/first-agent/). |
| Work on code | Attach a source, pick the Coder preset, and read [Projects](/workspace/projects/). |
| Distribute work across machines | Read [Hosts and fleet](/fleet/) and [Execution profiles](/fleet/profiles/). |
