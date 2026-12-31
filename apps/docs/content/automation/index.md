---
title: "Automations overview"
order: 0
description: "How automations connect add-on triggers and platform event subscriptions to agent threads, scripts, notifications, and workflows."
---

# Automations overview

## What can be automated

An automation is a stored trigger instance. It watches one source and, when that source fires, delivers to one target. Sources come from two places:

- **Add-on trigger kinds.** Installed add-ons declare trigger kinds with their own configuration fields, limits, and actions. Harnesys ships `harnesys.scheduler` (`scheduler.cron`), `harnesys.webhook` (`webhook.http`), and integration add-ons such as GitHub, Gmail, Telegram, and calendar triggers. See [Schedules](/automation/schedules/) and [Webhook triggers](/automation/webhooks/).
- **Platform event subscriptions.** The `platform` owner provides the built-in `subscription` kind. You pick event names from the catalog as comma-separated glob patterns (`platform:issues:*`, `platform:runs:failed`, `harnesys.scheduler:schedules:missed`) and optionally filter the payload with dot-path matchers. A matcher is an equality value, a non-empty value list, or a `{"glob": "pattern"}` object; malformed filter JSON, double-encoded strings, and other matcher shapes are rejected on create and update with a 422. The catalog includes `platform:threads:created`, `platform:runs:started|finished|failed|parked|cleared`, `platform:issues:changed|deleted|execution-settled`, `platform:approvals:requested|decided|cancelled`, workflow run and human-task events, add-on/account events, `platform:sources:changed`, and events declared by add-ons. A pattern that matches no catalog event is rejected with the nearest names listed. The full catalog is read with `automation_logs` action `events`, or the event picker in the subscription form.

A fire has exactly one target kind:

| Target | Behavior |
| --- | --- |
| Thread | Wakes an agent in a chat or group thread with the event text, fields, and payload. |
| Script | Runs pre and post shell commands on the host in a selected folder; no agent or thread is created. |
| Notification | Sends to a notification channel (`inbox`, `telegram`, `email`, `webhook`) with no agent run. Offered for every trigger kind in the WebUI and accepted by `automation_create`/`automation_update` for any trigger kind. |
| Workflow | Starts a workflow run with resolved arguments; no agent run in this chat. See [Workflows](/automation/workflows/). |

```mermaid
flowchart TD
  A["Trigger event arrives"] --> B{"Instance exists, matches add-on, enabled and not archived?"}
  B -->|"no"| Refused["Refused: not_found, permission_denied, archived or disabled"]
  B -->|"yes"| C{"Duplicate runKey?"}
  C -->|"yes"| Dup["Refused: dedup"]
  C -->|"no"| D{"Suppressed: archived thread, limits or once already fired?"}
  D -->|"yes"| Sup["Journal suppressed with reason"]
  D -->|"no"| G{"Content guard trigger_event blocks?"}
  G -->|"yes"| SupG["Journal suppressed: content_guard"]
  G -->|"no"| T{"Target kind"}
  T -->|"notification"| N["Deliver to notification channel"]
  T -->|"workflow"| W["Start workflow run"]
  T -->|"script"| S["Run pre/post script job on host"]
  T -->|"thread"| P["Resolve target and run optional pre script or gates"]
  P -->|"blocked or unmatched gate"| SupP["Journal suppressed"]
  P -->|"agent mode never or conditional"| J["Run detached script job"]
  P -->|"agent mode always"| Ag["Dispatch agent run in target thread"]
  N --> Out["Record fire outcome in journal"]
  W --> Out
  S --> Out
  J --> Out
  Ag --> Out
```

Every instance stores a label, kind config, target, optional instructions, optional pre/post scripts, `enabled`, and `once`. Config is validated against the kind's `configFields`, defaults are filled in, and errors read `config rejected: <path>: <reason>`. Kinds that declare a `connection` cannot be created until that account is connected on the add-on page. A one-shot instance (`once: true`) archives itself after the first accepted fire; suppressed fires do not consume it.

In the WebUI, the **Automations** section in the sidebar lists instances grouped by kind. **New automation** opens the kind picker and then the configuration dialog; **Configure** on an automation page reopens it. The same subscription instances also appear under **Settings → Notifications → Subscriptions**, where **New subscription** opens the platform subscription form. Agents use the `automations` pack: the unified flat `automation` tool (`action`: `kind_list`, `list`, `get`, `create`, `update`, `invoke`, `set_enabled`, `archive`, `unarchive`, `delete`, `events`, `fires`, `script_runs`, `script_test`) or the equivalent standalone tools `automation_kind_list`, `automation_list`, `automation_get`, `automation_create` (single or `items` batch of 1–20), `automation_update`, `automation_action`, `automation_lifecycle`, `automation_logs`, and `automation_script_test`; both formats remain supported and forward to the same handlers. The unified tool's schema keeps the full structure and enums but strips field descriptions; its description is a compact action/fields cheat sheet and the `automations` skill `references/tool-reference.md` carries field meanings, nested object forms (`workspace`, `scripts`, `script`, `gate`, `recipient`, `args`), enums and limits. Creating with a `clientKey` is retry-safe and returns the stored instance with `deduplicated: true`.

## Agents, threads, and runs

For a thread target, the form sets **Name**, **Agent**, **Mode**, and **Wake thread**:

- **New dedicated thread** creates a chat thread for the selected agent, titled with the automation label, with origin `automation` and history mode `none`. The agent tools call this `targetKind: "new"`; `current` wakes the calling thread and agent, and `existing` wakes a named thread whose membership already includes the agent. Personal chat and issue threads hold one agent; a group thread must include the agent.
- **Workspace** can be inherited, bound to a folder, or bound to a thread/source/worktree. Issue and group threads keep their own location and reject trigger workspaces. Several triggers on one thread must share the same workspace (or none), and their fires serialize through the thread queue.
- **Mode** pins an agent mode preset for every fired run. **Instructions** are appended to every fired run; the trigger supplies the event text, fields, and payload.

A fire is journaled and dispatched. On a free thread an agent run starts (`fired`); on a busy thread the wake queues (`queued`) and the post script is deferred until the queued run settles. A deleted wake thread leaves the instance in the list with a missing-target warning: an enabled row looks active but fires nothing, and enabling it again is rejected until it is retargeted. Deleting a thread pauses automations that wake it and the delete dialog names them.

For script targets the pre script needs `scripts.agent: "never"` (scripts only) and a concrete folder/source; for thread targets `scripts.agent` can be `always` (default: pre script filters, then agent runs), `conditional` (agent starts only when a failed script or an `escalate` gate says so), or `never` (pre script is the whole job). A non-`always` pre script runs as a detached job and the fire reports `script-running` until the job settles. Pre-script exit `2` blocks; unmatched gates suppress; `onError: run-with-note` or `ignore` lets the run proceed. See [Workflows](/automation/workflows/) for workflow targets.

The create/update result on the tools carries `delivery` (thread and agent, notify channel, script job, or workflow), `createdThread` for a new target, `readback` calls, and a `warning` whenever fires do not run the calling agent in the calling chat. It also reports deleted wake threads.

## Permission modes for automations

The WebUI automation list and pages are readable by org members, while creating, editing, pausing, archiving, and deleting trigger instances goes through the add-on trigger endpoints, which require the `org.update` capability (owner/admin presets). Platform subscriptions use the same endpoints and rule. Notification channel readiness (for example a connected Telegram bot or Gmail account) is checked before a notify target can save.

Agent-created automations depend on the `automations` pack and the normal tool permissions of the agent's mode preset. Because `automation_action` takes a free-form add-on action id, individual actions can be gated with explicit permission keys such as `tool:automation_action:rotate_secret`: `deny`. The Tools section of an agent lists existing keys and can add one. Mode presets and pack assignments are described in [Modes and mode presets](/agents/modes/) and [Tool permissions](/tools/permissions/).

Trigger settings show the fire limits declared by the add-on (per-24h fire cap, minimum interval and burst cap, read-only because limits are add-on-owned) and note that fires over a limit appear in the fire journal as `suppressed` with reason `limits`. The Mode field (`modeId` on `automation_create`/`automation_update`) pins the mode used by every fired run, overriding the agent's default for those runs. Mode presets control packs, tool lists, disabled tools, skills, and permission gates. For script and notification targets no agent mode applies. Pre/post scripts run on the host with the user's permissions in the target workspace, not inside the agent container or sandbox; they are not governed by the agent's tool policy. Workflow targets run under the workflow runtime's own policy (including the organization `workflowsEnabled` switch and node permissions).

## Monitoring

Each automation page shows its status (**On**, **Off**, or **Failed**), icon buttons for **Open thread** (when a wake thread exists) and **Pause** / **Resume**, and an overflow menu with **Configure**, **Refresh history**, and **Archive automation** (or **Restore automation** when archived). The page contains two histories:

- **Run history** — the per-fire journal, newest first: outcome (`Fired`, `Queued`, `Notified`, `Script running`, `Script only`, `Busy`, `Suppressed`, `Failed`), reason, event title and summary when the fire carried them (for example an email subject and sender/snippet), time, and a link to the thread (opening at the triggering message with a brief highlight) or workflow run plus copyable run id and event key. The journal is kept for 7 days. `automation_logs` action `fires` reads the same data (filterable by `instanceId`, `outcome`, `since`) and returns `{ instanceId, runKey, outcome, reason, runId, title, summary, firedAt }`. Outcomes: `fired` (agent run started), `queued` (thread busy, wake queued), `notified` (channel delivery), `script-only` (script job finished without an agent), `script-running` (detached job started), `suppressed` (with reason such as `limits`, `no_target`, `disabled`, `archived`, `no-scripts`, or a pre-script verdict), and `failed`.
- **Script runs** — per-stage rows from pre/post scripts: stage, status (`running`, `ok`, `blocked`, `failed`, `timeout`, `skipped`, `denied`), exit code, gate verdict (`passed`, `unmatched`, `not-applied`), duration, output tails, and summaries. `automation_logs` action `script_runs` reads the same rows.

Add-on-specific operations are invoked with `automation_action` and `automation_get`/`automation_kind_list` list them. Typical actions include `status`, `test`, `deliveries`, `check_cron`, `rotate_url`, and `rotate_secret`. `automation_script_test` runs a pre script and gate without creating a run or audit row. Platform subscriptions have platform limits `{ perDay: 200, throttleSec: 1 }`; duplicate events are collapsed by the event declaration's dedup fields, and invalid stored filter JSON matches nothing and logs a warning. Missed schedule escalations and workflow human tasks surface in the [Inbox](/desk/inbox/). Failed automations are counted in the sidebar attention signal and shown as **Failed** in the Automations section.

Lifecycle actions: pause/resume keeps config, target, and scripts and fires nothing (`automation_lifecycle` `set_enabled`); **Archive** stops and hides the row while keeping the journal, and is reversible with **Restore** / `unarchive`; **Delete** removes the row permanently (`confirm: true` on the tool). See the API surface in [Automations API](/api/rest/automations/).
