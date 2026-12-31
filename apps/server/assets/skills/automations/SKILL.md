---
name: automations
description: "Manage automations through the automation_* tools: add-on trigger kinds and config fields, platform event subscriptions, target threads and notification channels, pre/post scripts with gates, kind actions, and runtime verification."
when_to_use: "Use when creating, editing, pausing or debugging an automation (cron schedule, webhook, repository event, platform event subscription) for any installed add-on or the platform event catalog."
---

# Automations: add-on triggers and platform event subscriptions

Use the `automation_*` tools whenever a user asks to react to something: a cron
schedule, an incoming webhook, a repository event, a host event, or any other trigger.
The same operations also exist in one flat action-based `automation` tool
(`kind_list`, `list`, `get`, `create`, `update`, `invoke` with `operation`,
`set_enabled`, `archive`, `unarchive`, `delete`, `events`, `fires`, `script_runs`,
`script_test`); both formats are equivalent and stay supported — pick one and stay
consistent. The steps below name the standalone tools.

References load with `load_skill` `{ "name": "automations", "file":
"references/<name>.md" }`: `tool-reference`, `config-fields`, `scripts-gates`,
`actions-and-lifecycle`. `tool-reference.md` maps every `automation` action and
field, nested object form, enum and limit; the tool schema itself keeps only types,
enums and limits, so load this skill before creating or debugging.

## Flow

1. `automation_kind_list` — read the installed kinds and pick the kind by the
   rules in Choosing the kind below, even when the request already names a
   schedule. Each item carries `addonId`, `kind`, `configFields`, `connection`,
   `limits` and `actions`. Never guess config keys: build `config` from
   `configFields`.
2. Check the target. A fire lands in a thread, so pick one whose agent
   should do the work. `targetKind` makes the choice explicit (see Target):
   `current` for this chat and you, `new` to let the host create a dedicated
   thread for another agent, `existing` for a thread you already know. Several
   trigger instances may share one thread as long as they all carry the same
   `workspace` (or none); their fires serialize through the thread queue, a
   fire on a busy thread is queued and delivered later.
3. `automation_create` with `targetKind`, `addonId`, `kind`, `label`, `config`, optional
   `instructions`, `workspace` and `scripts`.
   For several triggers pass `items` to the same `automation_create` (1-20 create
   objects, each created independently; do not mix `items` with top-level fields).
   Pass a `clientKey` per item when the call may be retried: the
   host returns the stored instance (`deduplicated: true`) instead of a duplicate,
   including the dedicated thread it already created.
4. `automation_get` — confirm what the host stored (config defaults are filled in).
5. `automation_script_test` — run the pre-script and its gate without firing.
6. Fire for real with `automation_action` (`test` on webhook-like kinds) or wait
   for the natural trigger, then read `automation_logs` (`action: "script_runs"`) and the thread.

For host events (an issue moved, a run failed, a schedule was missed) skip the add-on
and create a platform subscription — see Event subscriptions below.

## Choosing the kind

`automation_kind_list` is the only complete picture of the trigger kinds this
organization can use: kinds are declared by installed add-ons and differ from
org to org. Call it before the first `automation_create`, even when the request
already names a schedule — a kind whose description says "Fires when …" may fit
the task better.

- Event kind ("Fires when …"): use it when the task reacts to something arriving
  (a message, a commit, an issue change). Its config does the filtering (query,
  labels, exclude, repo, events) so the agent is woken only when there is work —
  keep filtering out of the agent instructions.
- `scheduler.cron`: use it for sweeps, digests and deadlines. It wakes the agent
  on every tick even when nothing changed: the sweep must be idempotent
  (clientKey / state on a board) and can be gated by a pre script.
- `notify` target runs no agent (inbox is always available): use it for
  "tell me about it" — zero tokens.
- A task that needs both a reaction and a periodic pass is two instances on one
  thread, not one cron with a wide brief.
- When briefing a delegate, do not fix the kind in the brief: say "call
  `automation_kind_list` and pick the kind by these criteria …".

## Target rules and create result

`targetKind` picks the destination: `current` wakes this chat and you; `new` creates a dedicated
chat thread titled with the label and wakes `agentId` there (defaults to you); `existing` wakes the
`threadId` you pass, where `agentId` (defaults to you) must already be a member — personal threads
hold exactly one agent, and a group thread must include the agent (`threads_member` with
`action: "add"` adds it when you are a member); `script` runs scripts only with no agent or thread and requires `workspace`
plus `scripts` with a pre job script; `notify` sends `channel`+`recipient` with no agent run.

The result's `delivery` names thread and agent, `createdThread` reports a thread made by
`targetKind: "new"`, `readback` gives the `automation_logs` (`action: "fires"`)/`threads action "tail"` calls to verify the
fire, and `warning` appears whenever a fire does not run you in this chat — read them before
concluding a fire was lost. A foreign target is for work that really belongs there (delegation, a
shared group thread); say why in the label or instructions instead of targeting another thread by
accident. `delivery.warning` also marks a deleted wake thread: such an instance fires nothing until
you retarget it to an existing thread or switch it to notify. `once: true` makes the instance
one-shot: after the first accepted fire it archives itself. `clientKey` makes a create retry-safe.

## Event subscriptions

The platform itself is a trigger source: `automation_create` with `addonId` and `kind`
omitted creates a `subscription` instance. Event names are `namespace:domain:event` —
`platform:*` for host events (`platform:runs:failed`, `platform:issues:changed`,
`platform:approvals:requested`, …), `<addonId>:*` for events an add-on declared (e.g.
`harnesys.scheduler:schedules:missed`).

1. `automation_logs` (`action: "events"`) — the catalog: every entry carries `name` and `source`
   (`"platform"`, or `{ addonId, available }` for add-on events). `title`/`description`
   appear when the declaration carries them — platform entries document a payload worth
   explaining there (e.g. `platform:sources:changed` lists `kind`/`fileKind`/`changedPath`).
   `available: false` means the declaring add-on is disabled: a pattern hitting
   only those events never fires until it is enabled again. List here first — never guess
   names. Call `automation_logs` with `action: "events"` and `name` to get that entry's `payload` — the JSON
   Schema of the event payload — and read it before writing a filter, whose keys are
   dot-paths into it (e.g. `issue.statusKey`, `change`).
2. `automation_create` with `config` `{ events, filters? }`: `events` is a
   comma-separated list of glob patterns over full names (`platform:issues:*`,
   `platform:runs:failed`, `harnesys.scheduler:schedules:missed`, `*:*:failed`). A
   pattern that matches no catalog event is rejected (422, nearest names listed) on
   create and on config update — fix the pattern. `filters` is an optional JSON string of dot-path matchers
   (`{"issue.id": "…", "change": ["status","closed"], "fileKind": {"glob": "*.md"}}`:
   equality, a value list, or a glob). Invalid filters JSON is rejected at save (422,
   fix the JSON); valid filters that simply do not match only suppress that event.
3. Pick the target: `targetKind` `current`/`new`/`existing` for a thread (the wake
   carries the event name, payload JSON and flattened payload fields), `script` for scripts only,
   or `notify` with `channel` + `recipient` (no agent run): `inbox` is always
   available (org inbox + bell), `telegram` needs `harnesys.telegram-bot` connected
   (`{ chatId }`), `email` needs `harnesys.google-gmail` connected (`{ to }`), `webhook`
   uses `harnesys.notify-webhook` (`{ url }`, unsigned v1: the unguessable URL is the
   protection). A notify fire runs no agent and journals outcome `notified`; scripts are
   rejected on notify targets.
4. Verify with `automation_logs` (`action: "fires"`) — the per-fire journal, kept 7 days:
   `{ instanceId, runKey, outcome, reason, runId, title, summary, firedAt }` (title is the
   event headline such as an email subject when it differs from the instance label; summary
   is a short preview of the event fields and text). Outcomes: `fired` (an agent
   run started), `queued` (the thread was busy; the wake serializes through the thread
   queue and is delivered later), `notified` (delivered to the channel), `script-only`
   (the script job finished without an agent), `script-running` (a detached script job is
   still running; the entry settles to `fired`/`script-only`/`failed` when it ends — read
   `automation_logs` (`action: "script_runs"`) for the live status), `failed`, `suppressed` with the
   reason (`limits`, `no_target`, a pre-script verdict).
   The subscription defaults are `limits { perDay: 200, throttleSec: 1 }`; the dedup
   identity comes from the event declaration (fallback: one fire per occurrence), so a
   burst of the same event is one fire. A thread can hold any number of subscription
   instances.

## Waiting for an event: subscribe, then end the run

When the task is "do something when X happens", the trigger waits — the agent does not.
Create the instance with this thread as the target (the default), then end the turn with
plain text: the fire starts a new run with the full thread history, and on a busy thread
it queues and delivers when that run finishes (a `delayMs` sleep in that thread is
preempted by the queued message). A parked `wait` — including its deprecated signal
mode — is still the wrong tool for external events: a signalled wait holds the thread and
its queued messages and wakes only on its own signal or timer (`harnesys-system` skill,
`references/runtime.md`).

Wake-me shapes: an installed add-on's event kind — whatever `automation_kind_list`
describes as "Fires when …" (mail, repository, …) — when the task is a reaction to
arrivals, an incoming webhook (`webhook.http`), a schedule (`scheduler.cron`), a
subscription on `platform:issues:execution-settled` with
`filters: '{"issueId": "<issueId>"}'` (a dispatched issue settles), or on
`platform:runs:failed`. Build each config from `automation_kind_list` and
`references/config-fields.md`; for fires that must spend no tokens, set
`scripts: { agent: "never" }`.

## Config

`configFields` is the contract: `type` (text, textarea, number, boolean, select,
group, …), `required`, `default`, `options`, `pattern`, `visibleWhen`, nested
`fields` for groups. Defaults are applied on create and on update; a field hidden
by `visibleWhen` is not validated. Invalid input comes back as
`config rejected: <path>: <reason>` — fix the field named in the path.

A kind with `connection` needs a connected account of that service before it can
be created: without one the host answers
`requires connection <id>; connect the account first`. Connecting an account is a
human action on the add-on page, never something to work around.

See `references/config-fields.md` for every field type, `visibleWhen` and limits, and
for the platform `subscription` config (`events`/`filters`).

Addon event kinds are read from the same `automation_kind_list`: for example a
mail add-on may declare a new-message kind with `query`/`labels`/`exclude`
filters and one fire per message. Build its config from `configFields`, never
from this file.

## Target

`targetKind` decides where fires wake an agent, and `threadId` + `agentId` fill it in:

- `current` — this chat and you; omit `threadId`/`agentId`.
- `new` — the host creates a dedicated chat thread titled with the label and wakes `agentId` there (defaults to you). This is the agent-side twin of the WebUI form's **New dedicated thread**, so no owner click is needed.
- `existing` — wakes the `threadId` you pass; `agentId` (defaults to you) must already be a member of that thread. In a group thread you are a member of, `threads_member` with `action: "add"` adds the agent first; `threads_manage action "create" { kind: "group", agentIds }` makes a new one.
- `notify` — `channel` + `recipient`, a notification with no agent run.

Personal threads (`chat`, `issue`) hold exactly one agent, so a trigger there can only run that agent; a group thread must include the agent (`threads_member` with `action: "add"` when you are a member; the owner still manages people). `modeId` optionally pins an agent mode preset (`modes_list`). The create result carries `delivery { threadId, agentId, runsInThisThread, runsThisAgent, warning? }`, `readback { fires: { tool, instanceId }, thread?: { tool, threadId } }` and, for `targetKind: "new"`, `createdThread { threadId, agentId, title }` — read them back so you can state exactly what you created and for whom. Thread kinds and membership: `harnesys-system` skill, "Threads and agents".

`automation_update` takes the same `targetKind` to replace the target wholesale
(`new` creates a fresh dedicated thread; `notify` switches to `channel` + `recipient`
and drops the agent run; without `targetKind` it patches the fields you send). The
updated instance is resynced with its add-on, so a scheduler picks up the new target.
`automation_logs` (`action: "fires"`) filters the journal by `instanceId`, `outcome` and `since` (ISO
timestamp) — use it to debug one failure instead of reading the whole 7-day log.

## One-shot and archive

Set `once: true` on any trigger (add-on kind or subscription) when the task is a
single occurrence: after the first accepted fire the instance archives itself —
`enabled: false`, `archivedAt` set, the add-on side stopped — and it never fires
again. Suppressed fires (dedup, limits, disabled, archived) do not consume it.
`automation_lifecycle` with `action: "unarchive"` restores the row to the enabled/paused
state it had before archiving; `once` stays true, so set `once: false` with
`automation_update` to make it recurring again.

`automation_lifecycle` with `action: "archive"` is the reversible alternative to
`action: "delete"`: it stops the instance, hides it from the live list and keeps
config, target, scripts and the fire journal for audit.
`automation_list { archived: true }` shows the archive. `action: "delete"` is the
permanent step (manually, or from a scheduled automation that calls it); it requires
`confirm: true` and also works on archived rows. Archived instances reject
update/enable/action with `automation is archived` until restored.

Another thread, another agent, or both is allowed — delegation and shared group
threads use it. The consequence stays visible: only the target agent is woken, so a
fire on another thread or for another agent never appears in your conversation.
`automation_create`, `automation_update`, `automation_get` and `automation_list`
return `delivery { threadId, agentId, runsInThisThread, runsThisAgent, warning? }`;
`warning` appears whenever the fire does not run you in this chat, names the
destination, and says where to read the outcome. Before reporting that nothing
arrived, read `automation_logs` (`action: "fires"`: outcome, reason, runId) and `threads action "tail"` on the
target thread. To wake yourself here, use `targetKind: "current"`; `new` creates a
dedicated thread for another agent (defaults to you), `existing` wakes a thread you
name. Pick a foreign target only when the work belongs
there (delegation, a shared group thread) and say why in the label or
`instructions`; never copy an id from `threads action "list"` without checking whose it is.

A deleted wake thread does not vanish from the automation: the row stays visible and
`automation_get`/`automation_list` (plus the WebUI list) mark the target missing
with a warning — an enabled row "looks active but fires nothing", a paused one says
its wake thread is gone. Re-enabling such a row is rejected with
`target.threadId not found … retarget the automation`; fix it with
`automation_update threadId` first. Deleting a thread pauses the automations that
wake it, and the WebUI deletion dialog names them before the delete.

`workspace` binds the thread's working directory for fired runs:
`inherit` keeps the thread default, `folder { path }` points at an existing
directory (protected system roots are refused), `thread`/`source`/`worktree`
pick the matching thread workspace. Issue and group threads reject a workspace.

`instructions` are appended to every fired run; the trigger's text is the event
body. Keep instructions short and task-shaped. A fire into a chat thread that still
has the default title renames it after the trigger title.

## Scripts

`scripts` is part of the target: `{ pre?, post? }`. A pre script runs after the
fire limits and can suppress the run; a post script runs after the run reaches a
terminal status. `acknowledged` is set by these tools; `scripts: {}` clears both.

- pre: `script`, optional `gate`, `onError` (skip-run | run-with-note | ignore),
  `injectStdout`, `onWorkspaceMissing` (skip-run | fail).
- post: `script`, `when` (always | success | failure).
- script: `command`, optional `args`, `shell` (bash | zsh | sh | powershell),
  `timeoutS` (1..600 before an agent run and for post scripts, 1..3600 for a
  scripts-only job; default 30), `env`. Script fields are NOT templated:
  `{{payload.x}}` / `{{issue.statusKey}}` stay literal; the fire payload and event
  fields arrive as one JSON document on stdin (parse it in the script). Templates
  exist only in workflow `args` and webhook `textTemplate`.
- `agent`: `always` (default — the pre script filters, then the agent runs), `conditional`
  (a pre script is required; the agent runs only when `escalate` matches a failure or its
  gate passes), `never` (a pre script is the whole job, no run and no gate applied). A
  non-`always` pre script is a detached job: the fire returns `script-running` at once,
  `automation_logs` (`action: "script_runs"`) carries the running row, the final status and the output tail,
  and the fire journal entry settles to `fired`/`script-only`/`failed` when the job ends.

Pre exit codes: `0` fire, `2` block, anything else is a failure handled by
`onError`. A gate turns the script into a condition: `on: exit-code` with `pass`,
`on: stdout` with `match: contains|regex` and `value`, `on: json` with `path`,
`op` (truthy | exists | equals) and `value`. An unmatched gate suppresses the run.

Never use scripts to poll: scripts run once per fire, not on a timer. Arm a cron
kind for recurring work.

See `references/scripts-gates.md` for the full matrix, stdin/stdout contract and
audit statuses.

## Actions and verification

Operations owned by the add-on are declared as actions: `automation_action` with
`instanceId`, `action` and optional `input`, validated against the action's
`inputSchema`. Typical actions: `status`, `test`, `deliveries`, `rotate_url`,
`rotate_secret`, `check_cron`. When an action is missing the error lists the
available ids. `automation_action` has a free-form action string (no static enum):
agents can gate individual action ids with per-action permission keys
`tool:automation_action:<action>` in `permissions` (the Tools section lists
explicit keys and lets the owner add an action name).

Verify with evidence: `automation_get` (stored config and target),
`automation_logs` (`action: "fires"`: per-fire journal with outcome, reason, runId — see Event subscriptions),
`automation_logs` (`action: "script_runs"`: stage, status, exit code, gate verdict, output tails),
`automation_action` returns, and the target thread's own runs. A paused instance
keeps config, target and scripts and fires nothing; prefer
`automation_lifecycle` `action: "set_enabled"` (or `"archive"`) over
`action: "delete"`, which needs `confirm: true`.

See `references/actions-and-lifecycle.md` for action semantics, paused instances,
delivery dedupe and troubleshooting.
