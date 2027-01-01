---
title: "Built-in skills"
order: 5
description: "The fourteen system skills bundled with the server, what each covers, and its reference files."
---

## Overview

Fourteen skills ship in `apps/server/assets/skills/`. On every server start `seedSystemSkills` copies missing bundled skills to `<HARNESYS_HOME>/skills/<name>/` (origin `system`, priority 5) and writes a `.harnesys-seed.json` marker with each directory's bundled hash. New bundled skills are added, names no longer bundled are removed from the system directory, and changed or outdated installed copies are overwritten from the bundle automatically so app updates reach every installation on restart; do not edit system skills in place (create an organization skill instead). They appear in **Settings → Skills → System** ("Bundled with the app, seeded on first start.") and can be loaded by agents with `load_skill`.

A system skill edited while the server is running is marked `updateAvailable` and can be restored immediately with **Reset to bundled** (`POST /api/host/system-skills/:name/restore`), or use **Reset to bundled** in the System section header; the next server start also overwrites it from the bundle automatically. Edit a bundled skill only by changing `apps/server/assets/skills/`, or create an organization skill instead. Most bundled skills are routers: the `SKILL.md` body is the always-useful summary, and detailed contracts live in `references/*.md` loaded with `load_skill { "name": "<skill>", "file": "references/<file>" }`.

The skills are instructions only. Their tools (`skills`, `agents_*`, `board_*`, `issue_*`, `workflow_*`, `org_*`, etc.) must still be granted to the agent and enabled for the run.

## harnesys-system

Frontmatter description: reference manual for the Harnesys platform itself — runtime anatomy, the full tool catalog by group, skills system, bundled presets, data layout, and a full WebUI navigation map covering desk, inbox, agents, boards and issues, dashboards, channels, sources, automations, git, terminal, settings, onboarding, and the assistant panel. Triggered by "how does Harnesys work", "where do I configure X", "what does this screen do", and before authoring agents, presets, boards, or dashboards.

The body explains the platform in one paragraph (single server process hosting many organizations; agents driven by `packages/harnesys`; `tools`, `skills`, `mcpServers`; delegation, thread inbox, issue boards, workflows, dashboards, plan tools) and routes to seven references:

| Reference | Contents |
| --- | --- |
| `references/runtime.md` | One model call, system prompt sections, tail notes, budget/graph policies, direct vs deferred tools, capability states, `load_tools`, thread wake-ups, host event bus. |
| `references/tools.md` | Canonical tool catalog grouped by what grants them, with gates and aliases. |
| `references/shell.md` | `shell` / `shell_check` contract: fresh-shell rules, PTY and `open_in_terminal`, host/SSH/container targets, timeout handoff, background jobs, output budget. |
| `references/skills.md` | Skill roots, precedence, grant model, file format, seeding and restore. |
| `references/presets.md` | Agent preset archive format (`harnesys.agent-preset` ZIP), system seed layout, Save as preset / Presets import-export, presets-to-agents. |
| `references/webui.md` | Owner-facing WebUI routes, sidebar sections, boards and issues, dashboards, settings pages, onboarding, assistant panel. |
| `references/data-layout.md` | On-disk and database layout: `~/.harnesys/`, machine/org databases, skill roots, add-on data, seeds. |

## personal-setup

Frontmatter description: set up Harnesys around the owner with an evidence-first interview and produce compact, maintainable context documents (personal constitution, goals, business or project context). Triggered by "set up Harnesys for me", onboarding, configuring the app around the owner, creating or refreshing context documents, or when the owner says agents do not know them or keep asking the same questions. Genie recommends it and its instructions route owner-setup requests here.

The body requires one `ask_user` question at a time (10–15 answers in a session, 5 on refresh), pushes back on wants and vague claims instead of agreeing, and verifies externally checkable claims with web search/fetch, recording URL, date and `user-stated` / `verified-online` / `unverified` tags. It writes into `context/` of the default workspace source: `README.md` (<= 40 lines), `constitution.md` (<= 120), `goals.md` (<= 80), and `business.md` or `project.md` (<= 120). Files carry `updatedAt`, `reviewBy`, `status` and `confidence`; updates merge instead of rewriting, respect budgets, avoid secrets and warn that workspace files are visible to organization members. Procedures stay in skills, durable facts in memory/pins, and the skill offers (without creating automatically) a briefing automation and the `proactive-pulse` dashboard afterwards. After saving it reports files written, verified/contradicted/unverified claims, open questions and the next review date. References:

| Reference | Contents |
| --- | --- |
| `references/question-bank.md` | Questions per phase (constitution, goals, business/project), pushback probes and the claim verification buckets. |
| `references/templates.md` | Frontmatter and section templates for all four files plus the update/hygiene checklist. |

## content-guard

Frontmatter description: configure and operate the organization content guard with the `content_guard` tool — policy fields, screening seams, scoped overrides for agents/triggers/threads, rules and rubric, trusted paths, tool scope, findings, releases, preview scans and verification. Triggered when the operator asks to configure, enable, tune, inspect or troubleshoot the content guard, its overrides, findings or releases.

Single file (`SKILL.md` only). It covers the privileged `content-guard` pack (`content_guard` actions `status`, `update`, `scan`, `trust_path`, `findings`, `findings_clear`, `finding_release`, `finding_revoke`, `releases`, `release_revoke`), the policy field reference and defaults (seams including `trigger_event`, mode, threshold, budgets, tools, trusted paths, rules, rubric, retention and overrides), scoped override targets and precedence (`organization → agent → trigger → thread`) with an example patch, findings/release semantics (trigger/inbound blocks are never released), guardrails for weakening changes, and a verification checklist.

## find-skills

Frontmatter description: helps users discover and install agent skills when they ask "how do I do X", "find a skill for X", "is there a skill that can...", or want to extend capabilities. Triggered by requests to search skills.sh, install/create a reusable skill from a git repo, and loaded before `skills` actions `search`, `install`, or `create`; explicitly not for one-off tasks.

Single file (`SKILL.md` only). It instructs the agent to use the `skills` tool: search the `skills.sh` registry with `action: "search"`, present options with install counts and source reputation instead of installing immediately, then install with `action: "install"` (`source` as git URL or GitHub `owner/repo`, optional `ref`, `skill` for one of several, `all: true`); if nothing fits, offer to create an organization skill with `action: "create"`. It notes that installing enters the organization skill directory but does not by itself grant a restricted-policy agent access, that approval prompts may appear for install/search permissions (sandboxed delegates return options to the parent), and that the registry is read-only metadata while installation uses the repository's git content. It mentions using the `browser` tool for web research; there is no `agent-browser` tool.

## issue-ops

Frontmatter description: use when planning work on an issue board, dispatching agents through issues, recording a run verdict, declaring board edges, or configuring board automation rules. Triggered by issue board workflows: dispatch cycle, `issue` action `verdict`, `run_settled` edges, column automation with `issue_board_rules` action `rule_save`, unattended issue-driven dispatch.

The body is a router over seven unified action tools (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`; legacy `board_*`, `issue_*`, `label` tools stay supported but deprecated) and its executor rule: a dispatched run ends by commenting the result or blocker; moving the card is not required when the platform moves it via a board transition. References:

| Reference | Contents |
| --- | --- |
| `references/dispatch-lifecycle.md` | Assignee fields, dispatch rules, reconciler, run lifecycle/capacity queue, run cap and attempts, `issue` action `get` `dispatch`/`reason`/`next`, nudge outcomes, move preview, escalation, watchdog/status SLA, worktree binding. |
| `references/board-rules-verdicts.md` | Board edges and edge model, verdicts vs outcomes, script/workflow steps, business-workflow-to-board-flow translation, `issue` action `verdict`. |
| `references/board-rule-save.md` | Field contract of `issue_board_rules` action `rule_save`: arguments, triggers, conditions, guards, actions, scripts, workflows, preview projection, save/delete flow warnings. |
| `references/issue-create.md` | `issue_write` action `create` single/batch, JSON dependencies, dates, source/branch/worktree binding, `clientKey` idempotency, validation errors. |
| `references/recipes.md` | Recipes for building a flow, dev loop, automation setup, blocked SLA, awaiting a dispatched run and its deprecated legacy wait signal. |
| `references/tools.md` | Seven unified action tools reference (`issue`, `issue_write`, `issue_edit`, `issue_dispatch`, `issue_links`, `issue_board`, `issue_board_rules`), field meanings, batch call shapes, `rule_save` defaults and legacy tool map. |
| `references/unattended-pipeline.md` | Turning a business process into unattended stages, gates, failure roads and timers; translation worksheet. |

`board-playbook` is a condensed single-file companion focused on board setup and card flow.

## workspace-ops

Frontmatter description: set up and run a Harnesys workspace — agents, tools, skills, schedules, memory, and delegation through spawn and handoff. Triggered by workspace-level operations: configuring the agent catalog, tool grants, schedules, memory roots, delegating multi-agent work, verifying workspace state.

The body is the operator view above agent definitions (agent definitions and graphs are owned by `agent-creator`). It documents the project layout (`~/.harnesys/orgs/<orgId>/` holds `org.db`, `mcp.json`, `skills/`, `plugins/`; default workspace source under `~/.harnesys/data/orgs/<orgId>/sources/Workspace/`; org settings backed by `org.db`), the five skill registries, and "inspect before any change" habits (`agents_list`, `tools_catalog`). References:

| Reference | Contents |
| --- | --- |
| `references/agents-and-tools.md` | Agent fields and tool-grant rules (`agents_create` action `agent`/`subagent`, `tools_catalog`, `load_tools` causes), Eval Lab optimization loop. |
| `references/schedules-and-memory.md` | `memory_read`, `memory_write`, `pin`, `knowledge_*`, `threads_search`, and `automation_*` instances, targets, scripts, event subscriptions and `wait`. |
| `references/delegation.md` | `agents_spawn` rules, `agents_handoff`, `threads_wake`/thread inbox, state accumulation and plan tracking. |

It also lists common operations, verification steps, and anti-patterns. It describes skill composition and grant behavior: under the default `open` policy all visible skills are loadable, while the `restricted` policy additionally requires the name in the agent's `skills` allowlist — see [Organization skills](/skills/org/#enabling).

## agent-creator

Frontmatter description: create and delegate to agents correctly — `agents_create` (action `agent` or `subagent`), `agents_spawn`, `agents_handoff`, `agents_get`/`agent_change_set`/`agent_change_revert`; tools allowlist, budget, permissions, graphs, and why delegate calls fail. Triggered before calling `agents_create`, before non-trivial `agents_spawn`, and before changing own capabilities.

The body covers: choosing between spawning an existing agent, creating a delegate, creating a durable top-level agent, or handing off; required `tools` allowlist from `tools_catalog`; delegate nesting bans (`agents_*`, modes, `tools_catalog`, `agent_change_*` unavailable to subagents); `agents_manage` update/delete scope; budget fields (`maxSteps`, `maxTokens`, `deadlineMs`, `policy`, `warnAtSteps`, `closeOnExhaustion`, `extendDefaultPct`) and the cycle budget rule; `agents_spawn` actions (`spawn`, `send`, `retry`, `stop`, `history`); permission policy keys and action overrides; declarative tool guard rules (`guards` by tool and path glob, first match wins, `allow` never bypasses permissions); handoff and custom graphs; instruction-writing guidance; failure playbook; hooks; self-administration; verification checklist. For an `agents_spawn` child the settle report carries the closing body, and the full transcript is `agents_spawn` action `history` with `threadId`. `agents_run` action `status` (including `toolUse`, budget, and usage) is only for in-thread background children keyed by `spawnId`. References:

| Reference | Contents |
| --- | --- |
| `references/tools-and-definition.md` | Anatomy of a created agent, tools allowlist, instructions that work, preset format. |
| `references/delegation-and-permissions.md` | Spawning children, permissions gate math and guard rules, failure playbook, verify after create/spawn, self-administration. |
| `references/graphs.md` | Handoff, default ReAct graph JSON, custom graph node types/validation/expressions, fixed-pipeline example. |

## addon-creator

Frontmatter description: build, ship, and operate a Harnesys add-on end to end — scaffold the package, write the manifest and handlers, build and install it on the host, then enable, connect, and configure it in an organization. Triggered by creating, extending, installing, enabling, connecting, or troubleshooting an add-on, and before changing an add-on under `add-ons/<id>/`.

The body describes an add-on as an `addon.json` manifest plus a self-contained JS bundle whose declared contributions are registered as data and started in one isolated process per (organization × add-on), with the authoring contract in `@harnesys/sdk`; includes ground rules (catalog directory equals manifest id, contribution/handler parity, `import.meta.main` guard around `startAddonProcess`, source of truth in `packages/sdk/src/families/*.ts`, secrets out of logs/config) and a trigger-scripts section. References:

| Reference | Contents |
| --- | --- |
| `references/workflow.md` | Copying a built-in, scaffold, dev loop, `bun run addon:build`, local checks, install, enable, connect, verify. |
| `references/manifest.md` | `addon.json` fields, validation, id/version rules, `activation`, `permissions`, `connections`, forbidden items. |
| `references/contributions.md` | All 16 contribution families with minimal descriptors and where to copy full examples. |
| `references/code-contract.md` | `defineAddon`, `startAddonProcess`, handler/contribution parity, idempotency, errors, code style. |
| `references/context-and-permissions.md` | `ctx.*` services, permission catalog, consent flow, skills shipped by add-ons. |
| `references/install-and-handoff.md` | Host directories, WebUI and REST install/enable/bind paths, curl recipes, health check, handoff notes. |

Add-on packaging, installation, and contributed skills are documented in [Add-ons](/integrations/addons/) and [Add-on authoring](/integrations/addons/authoring/).

## widget-creator

Frontmatter description: author dashboard widgets as JSON — the WidgetDoc contract, Org API catalog, expressions, events and actions, external sources with vault secrets, and recipes. Triggered before calling `dashboard_widget` actions `create`/`update`/`validate`/`delete`/`move`/`test`, when a widget shows no or wrong data, when wiring a source, event, or external API into a card, or when the server rejects a widget doc.

The body states a widget is one `WidgetDoc` JSON document (`schemaVersion: 1`) assembled into a dashboard card from Org API or external API data, local state, and primitives, reviewed and approved by a person. References:

| Reference | Contents |
| --- | --- |
| `references/workflow.md` | Inspect dashboard, read catalog, pick template or compose, validate, create, hand off for approval. |
| `references/doc-model.md` | Container, pixel rects, item subgrid, `state`, limits (30 items, 10 sources). |
| `references/data-flow.md` | Sources, `derived`, `state`, expression roots, `bindings`, every Expr form and function. |
| `references/actions-events.md` | Event names per primitive, action types, confirm rules, allowed paths. |
| `references/primitives.md` | Generated every primitive id, props schema, events, defaults. |
| `references/org-api-catalog.md` | Generated core catalog paths, query fields, response paths, refresh topics. At runtime `dashboard_catalog_get` also returns entries contributed by enabled add-ons (`<addonId>:<entryId>`), paths under `/orgs/:orgId/addons/<addonId>/r/...`. |
| `references/external-sources.md` | Vault refs, `{{param:name}}`, egress, intervals, cache TTL. |
| `references/recipes.md` | Valid complete docs for common widgets. |
| `references/troubleshooting.md` | Validation messages and fixes. |

`references/primitives.md` and `references/org-api-catalog.md` are generated by `scripts/gen-widget-skill-refs.ts` (`bun run skills:gen` / checked by `bun run skills:check`); when a reference and the contracts disagree, the contracts win.

## workflow-authoring

Frontmatter description: author, validate, publish and operate Harnesys Workflows with the `workflow_*` tools — WorkflowSpec JSON (nodes, edges, handles, expressions, templates, JSON Schemas), System One decision nodes (triage/confidence-gated judgment), fan-out/loop/parallel/subflow/human-gate patterns, bundled templates, validation errors and run control. Triggered whenever the task asks to create, edit, validate, publish, run, pause/resume/stop/retry or debug a multi-step workflow, add a decision/triage/judge node, choose between a workflow, issue board and agents, or interpret workflow validation/run errors.

The body defines workflows as durable, versioned multi-step orchestrations (agent steps, decision nodes, shell scripts, typed HTTP/webhook and direct tool-call steps, sandboxed JavaScript transforms, branches, parallel/foreach/loop containers, subflows, durable human gates, issue/notify effects) defined by a `WorkflowSpec` JSON (`schemaVersion: 1`) and run through immutable published versions; triggers are attached through `automation_*` targeting `workflow`. References:

| Reference | Contents |
| --- | --- |
| `references/spec-reference.md` | Exact WorkflowSpec contract: meta/inputs/outputs/phases/budget, every node type and fields, handles, expressions, templates, JSON Schema rules, limits, retries, errors. |
| `references/skeletons.md` | Copy-paste complete valid specs for common patterns. |
| `references/tools.md` | Every `workflow_*` tool: inputs, outputs, lifecycle order, error codes, next actions. |
| `references/patterns.md` | Recipes for fan-out, parallel worktrees, loops, FSM, subflows, human gates, decision triage, typed HTTP/tool steps, wait, issueOp/notify, triggers, anti-patterns. |
| `references/templates.md` | The 11 bundled starter templates, inputs/outputs/placeholder agent ids, instantiation and overrides. |
| `references/troubleshooting.md` | Validation issue codes and fixes, runtime error/stop codes, control-state errors, effect/indeterminate semantics. |

## automations

Frontmatter description: manage automations through the `automation_*` tools — add-on trigger kinds and config fields, platform event subscriptions, target threads and notification channels, pre/post scripts with gates, kind actions, and runtime verification. Triggered when creating, editing, pausing or debugging an automation (cron schedule, webhook, repository event, platform event subscription) for an installed add-on or the platform event catalog.

Single file with four references (`references/tool-reference.md`, `references/config-fields.md`, `references/scripts-gates.md`, `references/actions-and-lifecycle.md`); `tool-reference.md` maps every `automation` action/field, nested object form, enum and limit, because the tool schema keeps only types, enums and limits; it also documents that script `command`/`args`/`env` are not templated (payload arrives on stdin) and that stored thread targets normalize to `targetKind: "thread"`/`target.kind: "thread"` with an omitted unset `workspace`. The body notes that the standalone `automation_*` tools and the unified flat `automation` action tool (`kind_list`/`list`/`get`/`create`/`update`/`invoke`/`set_enabled`/`archive`/`unarchive`/`delete`/`events`/`fires`/`script_runs`/`script_test`) are equivalent and both stay supported. The tool flow: read installed kinds with `automation_kind_list`, choose the kind by the task (`Choosing the kind`: event kinds whose description says "Fires when …" for reactions, `scheduler.cron` for sweeps/digests/deadlines, `notify` for zero-token notices, and separate instances for reaction plus periodic pass) and build `config` from returned `configFields`; choose a target (`current` this chat/agent, `new` lets the host create a dedicated thread for another agent, `existing` a known thread); create with `automation_create` (`targetKind`, `addonId`, `kind`, `label`, `config`, optional `instructions`, `workspace`, `scripts`, or `items` for 1–20 independent creates). Later sections cover target rules and create results, event subscriptions, waiting for an event by subscribing then ending the run, config, target, one-shot and archive, scripts, and actions/verification.

## board-playbook

Frontmatter description: board setup and card flow with the `board_*`, `issue_*` and `label` tools — status categories, rule triggers/conditions/actions, flow edges and set_status cascade, run cap, verdicts, escalations and the verification checklist. Triggered when configuring a board or its rules, moving/assigning/retrying/unblocking cards, or diagnosing why a card is not running.

Single dense file (no references). It compresses the board model: statuses (`backlog` holds only; `started` is the only category that fires runs; `finished`/`cancelled` close and stop the active run; one `isEntry` column, immutable key); triggers (`issue_created`, `status_entered`, `run_settled` with outcomes/statusKey/verdict conditions); AND-combined conditions and actions (`assign`, `redispatch`, `set_status`, `notify`, labels, `unassign`, `stop`, first assign wins); flow edges with `set_status` cascade limit 5; verdicts via `issue_comment` → `issue_verdict`; escalations/watchdogs; run cap (`maxRunsPerStatus`, default 10) and explicit lifts; `issue_get.reason` values; recipes and a verification checklist (one card travels the flow with no `issue_move` from the agent).

## eval-playbook

Frontmatter description: optimize an agent with Eval Lab — presets and suites, variants, experiment, comparison, verdict and promotion, using the `eval_preset`, `eval_suite`, `eval_variant`, `eval_experiment`, `eval_participant`, `eval_trial` and `eval_runner` tools. Triggered when the owner asks to tune an agent, compare it with a model or an external runner, or benchmark a change before promoting it.

Single file (no references). It lays out the ten-step loop: baseline inspection, competitors (`eval_runner` list/models; external targets for opencode/codex), task/suite setup or fork, variants as focused immutable patches (`eval_variant action "create"`, iterate by forking a variant), experiment creation and start/wait, compare metrics (success rate, mean score, cost, steps, wall time, tool errors; check cost basis/coverage), diagnose via `eval_trial action "trace"`, verdict (`eval_trial action "set_verdict"`), and promotion (`eval_variant action "promote"` with `confirm: true` after owner confirmation/approval request). It includes ordering, winner criteria, and traps (eval tools change eval data only until promote; never fabricate scores; one change per variant).

## org-admin

Frontmatter description: configure the organization root layer — units and reporting lines, leads and deputies, primary units, agent owners, board owning units, people access, escalation policies and escalation audit history. Use only from the designated master/configuration agent.

The body is a root-configuration manual. It states the host prerequisite (the master agent must run on the host/main runtime; fleet runs do not register `org_*` tools), required tool groups (`org-admin`, `directory`, `issues`, `agents`, `automations`), the organization model (actors in one id space, unit tree with depth 20, leads/deputies promotion rules, primary unit effects, ownership, board owning unit fallback, departure behavior), the tool surface (`org_unit`, `org_member`, `org_agent_owner_set`, `org_board_unit_set`, `org_escalation_policy`, `org_team_bootstrap`), a mandatory read-before-write sequence, common recipes, guardrails (never grant to subagents/workers, person-only approvals), and a verification checklist. References:

| Reference | Contents |
| --- | --- |
| `references/structure-and-access.md` | Tool contracts for units, leads/deputies, primary units, agent owners, member roles/removal, board owning units, board rule target vocabulary. |
| `references/escalation-and-audit.md` | `org_escalation_policy` actions, event/step/target/action schema, selection rules, status SLAs, defaults, `effectiveFrom`, audit history. |
| `references/workflows.md` | Step-by-step recipes for unit tree, lead/deputy, primary unit, board unit, policy/status SLA, disabling policies, role changes, offboarding, audits. |
| `references/team-bootstrap.md` | Full field schema, nested trigger/condition/action/target shapes, limits, idempotency, example for `org_team_bootstrap`. |

For an overview of the skill system that runs these skills, see [Skills overview](/skills/); for adding your own, see [Authoring skills](/skills/authoring/).
