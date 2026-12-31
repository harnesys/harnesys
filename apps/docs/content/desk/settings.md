---
title: "Settings overview"
order: 7
description: "Every settings group and pane in the Harnesys desk, with links to the detailed documentation for each topic."
---

## Opening settings and navigation

Settings live at `/o/:orgId/settings/:category`. The default category is Appearance. You can open settings from:

- The gear button in the rail footer. Its quick menu lists a subset of common panes grouped by section (Organization → General, Structure, Members, Usage; Agent setup → Skills, MCP, Add-ons, Plugins; Integrations → Providers; Infrastructure → Hosts; Workspace → Appearance, Chat, Editor, Notifications, Updates), followed by **All settings…**.
- The account avatar in the rail footer, which opens Account directly.
- `Mod+,` on a non-editable target.
- Any direct link to a category, an addon detail page (`/settings/addons/:addonId`), or an app provider page (`/settings/apps/:providerId`).

The settings page has a desktop sidebar of groups and panes, a mobile drawer opened by the **Settings navigation** button, a breadcrumb header with the group and active pane, and a **Back to desk** link. The panes are permission-aware: some controls are read-only or hidden based on the signed-in member's capabilities (for example `org.update` for organization profile edits, `org.delete` for deleting the organization, `desk.read` for escalation policies, `member.manage` for thread/member actions).

## Account

| Pane | What it configures | Details |
| --- | --- | --- |
| Account | Profile (name, avatar upload up to 10 MB PNG/JPEG/WebP, avatar color, read-only login and org role), password change (signs out all other sessions, keeps this device signed in), and **My sessions** with per-session revoke and **Sign out everywhere**. | [Accounts and sessions](/security/accounts/) |

## Organization

| Pane | What it configures | Details |
| --- | --- | --- |
| Structure | Organization units, nesting, leads, unit membership, and reporting lines on an interactive org chart. Units can be reparented by dragging and opened in a side sheet to edit leadership and members. | [Teams, departments, and structure](/agents/teams/) · [Members and roles](/security/members/) |
| Members | Shared directory of people and agents, invitations, member access and capabilities, password resets, and owner roles. | [Members and roles](/security/members/) · [Accounts and sessions](/security/accounts/) |
| Escalation policies | Policies per event and scope (organization or unit) that notify, assign, or set status when work goes unanswered: `issue.unassigned`, `issue.stalled`, `issue.overdue`, and `approval.pending`. Steps run in order while unresolved, up to 10 steps per policy; the nearest enabled policy wins and units inherit from their parent and the organization. Board status-age watchdogs (`issue.status_aged`) are managed from the board (`board_watchdog_set`). | [Dispatch and escalation](/work/dispatch/) · [Inbox](/desk/inbox/) |
| Usage | Cost, tokens, calls, and runs for the organization in the selected range, including workflows: range and agent filters, CSV export, KPIs, trend chart, pricing panel, and breakdown by model, agent, issue, or run. The agent breakdown shows each agent's daily budget and today's spend against it. | [Usage and costs](/models/usage/) · [Budgets and limits](/agents/limits/) |
| Limits | The effective capacity matrix across organization, board, column, agent, provider, and model scopes. The effective run limit is the lowest applicable limit; the LLM limit is the lower of provider and model concurrency limits. Includes live queued counts and refresh. | [Budgets and limits](/agents/limits/) · [Limits and defaults](/reference/limits/) |
| Audit | Security and fleet event log for the organization. | [Audit log](/security/audit/) |
| General | Organization profile (name, color, description), timezone, delivery/concurrency settings, archive retention, and lifecycle actions. Backup and **Delete organization** (with name confirmation) are relay-only; worker hosts show **Leave organization**. | [Organizations](/security/organizations/) · [Backup and restore](/install/backup/) |

## Agent setup

| Pane | What it configures | Details |
| --- | --- | --- |
| Skills | System, host, organization, plugin, and source skills in load priority, with enable/disable, create, install, shared skill editor for organization and personal skills (organization edits keep version history/diff/restore), and skill management. | [Organization skills](/skills/org/) · [Skills overview](/skills/) |
| MCP | Organization MCP servers stored in `mcp.json`, shared by every agent, including server entries, tools, live connection status, and the current runtime start error when a server is offline. | [MCP servers](/integrations/mcp/) |
| Mode presets | Permission and pack presets that agents run as in the organization. | [Modes and mode presets](/agents/modes/) |
| Memory | Model pins, triage rubric, and background passes shared by all agents in the organization. | [Organization memory](/knowledge/org-memory/) · [Memory overview](/knowledge/memory/) |
| Content guard | Decision-model screening for untrusted content before agents read it, including scope, thresholds, tool coverage, trigger events, and per-agent/trigger/thread overrides. | [Content guard](/security/guard/) |
| Auto mode | Classifier model and policy prompt that auto-approve routine permission asks, deny irreversible actions, and ask a person when unsure. Agent settings can override each field. | [Permission gates](/tools/permissions/) |
| Packages | Capability packs and tool groups available to agents in the organization. | [Tool packs](/tools/packs/) · [Tools overview](/tools/) |
| Add-ons | Installed and discoverable add-ons, enablement per organization, and add-on detail pages for configuration, credentials, and connections. | [Add-ons overview](/integrations/addons/) |
| Plugins | Organization plugins, marketplaces, discovery, install/enable state, and plugin diagnostics. | [Plugins](/integrations/plugins/) |
| LSP | Language servers, linters, and runtime limits for the editor and agent diagnostics. | [Languages and LSP](/workspace/languages/) |
| Toolchain | Language runtimes, installed versions, version pins, and PATH resolution for terminals and language servers on this host. | [Languages and LSP](/workspace/languages/) · [Environment variables](/reference/env/) |
| Browser | Web search defaults and per-host browser engines for the web pack, plus website logins for credentialed site sign-ins. | [Browser and web access](/integrations/browser/) |

## Integrations

| Pane | What it configures | Details |
| --- | --- | --- |
| Providers | LLM and embedding endpoints available to every agent, models attached to each provider, vault keys, and the default model seeded into new agents. | [Providers](/models/providers/) · [Agent model settings](/models/settings/) |
| Apps | Provider applications and connected accounts shared by every add-on, with per-provider connection pages. | [Apps and connections](/integrations/apps/) |
| Secrets | Encrypted secrets (write-only) and readable variables for providers, MCP servers, and add-ons. | [Vault and secrets](/security/vault/) |

## Infrastructure

| Pane | What it configures | Details |
| --- | --- | --- |
| Hosts | Machines this organization can reach: the local relay, SSH connections, and fleet workers; host checks, doctor, invites, removal, and provisioning. | [SSH hosts](/fleet/hosts/) · [Fleet and workers](/fleet/fleet/) |
| Execution (category id `profiles`) | Pools of hosts where agents may run, including placement rules and the placement queue. | [Execution and placement](/fleet/profiles/) · [Execution and placement for agents](/agents/execution/) |

## Workspace

| Pane | What it configures | Details |
| --- | --- | --- |
| Appearance | Theme, sidebar layout, background, accent color, UI scale, and modal backdrop blur for this machine. | [Appearance and accessibility](/desk/appearance/) |
| Chat | Message font size, feed detail mode, always-show message actions, per-tool display rules (Hidden / Preview / More), and audio settings for voice input and read-aloud. | [Transcript and run details](/desk/transcript/) · [Threads and chat](/desk/threads/) |
| Editor | Editor font, ligatures, indentation, completion, display, and auto-save preferences, with **Reset to defaults**. Stored per machine. | [Code editor](/workspace/editor/) |
| VCS | Commit message generation model and instructions, Git identity for this host (`user.name`, `user.email` written to global git config), and Git status colors. | [Git and version control](/workspace/source-control/) |
| Notifications | Browser or desktop push registration, push categories, registered devices, add-on delivery channels, approval sound, and event subscriptions. | [Notifications](/desk/notifications/) |
| Updates | Current version, release notes, and auto-update for desktop builds; server installations show version and release information without an in-app updater. | [Updates](/install/updates/) |
| Install app | Whether Harnesys is installed as an app on this device, the platform, secure-context status, install steps or **Install app** button, and cached app-shell updates. | [Install as an app](/install/pwa/) · [Desktop app](/install/desktop/) |

## Support

| Pane | What it contains |
| --- | --- |
| Support | Community links, actions such as starring, reporting issues, contributing, and sharing, and optional donation methods when configured. Links open externally; nothing in the product is gated behind support. |

## Search behavior in settings

The settings sidebar has a **Search settings** field that searches categories, descriptions, and settings page content. Static page copy comes from a generated content index (regenerate with `bun run settings:search-index`); live data from panes you visit is added to the in-session index as it loads. Matching categories appear in the sidebar with a snippet and match count, and all query tokens are highlighted on the active page. A few large panes (for example Execution profiles and the member directory) provide their own local filter fields in addition to this search. Settings are loaded lazily per pane, so switching categories shows a spinner until that pane's data is ready.
