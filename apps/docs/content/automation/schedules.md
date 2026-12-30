---
title: "Schedules"
order: 1
description: "Cron schedules for agent threads, script jobs, and workflow runs, including timezone handling and missed-run policies."
---

# Schedules

## Creating a schedule

Schedules are provided by the `harnesys.scheduler` add-on, a resident trusted add-on with its own trigger kind `scheduler.cron`. When it is installed and enabled, the WebUI automation picker shows **Cron schedule** (description: "Run an agent or a script on a cron schedule"). The form contains:

- **Name** and **Agent** — the automation label and the agent awakened by thread fires.
- **Mode** — optional mode preset pinned on every fired run.
- **What runs** / target — **Run an agent** (wake a new dedicated or existing thread), **Run scripts only**, or **Run a workflow**.
- **Cron** — the expression editor described below, evaluated in the organization timezone.
- **If a run is missed** — **Catch up** (default), **Skip**, or **Skip and ask**.
- **Fire once** — archive after the first accepted fire.
- **Instructions** — text appended to every fired agent run.
- **Scripts** — optional pre/post scripts, or the main script for a script target.

Saving creates the instance and starts it on the add-on; **Pause** stops it and clears its next run, **Resume** re-arms it from now, **Archive** hides it reversibly, and **Delete** removes it permanently. The add-on's own page shows a **Schedules** table with Name, Cron, Status, Next run, Last fired, and Thread columns.

Schedules are for sweeps, digests and deadlines (every tick wakes the agent); when a task reacts to arriving events, prefer an installed add-on event kind from `automation_kind_list` (a kind whose description says "Fires when …") and keep cron for the periodic pass. Agents create schedules with `automation_kind_list` (kind `scheduler.cron`), then `automation_create` with `addonId: "harnesys.scheduler"`, `kind: "scheduler.cron"`, `config: { cron, miss_policy }`, and a `targetKind` (`current`, `new`, `existing`, `script`, `notify`, or `workflow`). `automation_action` action `check_cron` with `{ "cron": "..." }` returns `{ cron, timezone, valid, nextRunAt?, error? }`. Invalid config is rejected as `config rejected: <path>: <reason>`; an invalid expression at start fails with `invalid cron: "<value>" — expected 5-6 fields matching a future date in timezone <zone>`.

## Cron expressions

Expressions have 5 or 6 whitespace-separated fields:

```
# 5 fields: minute hour day-of-month month day-of-week
0 9 * * 1-5

# 6 fields: second minute hour day-of-month month day-of-week
0 30 8 * * *
```

Each field accepts `*`, a single number, a range (`1-5`), a comma list, and an optional step (`*/15`, `1-5/2`). Croner parses the expression at start and computes the next run; the UI composer accepts 5 fields by prefixing second `0`, and writes 6-field expressions for its presets. The composer offers **Every minute** (`0 * * * * *`), **Hourly** (`0 <min> * * * *`), **Daily** (`0 <min> <hour> * * *`), **Weekdays** (`0 <min> <hour> * * 1-5`), **Weekly** (`0 <min> <hour> * * <0-6>`), **Monthly** (`0 <min> <hour> <1-31> * *`), and a **Raw expression** field for everything else. The default config value is `0 9 * * *` (daily at 09:00). Common field ranges are minute `0-59`, hour `0-23`, day-of-month `1-31`, month `1-12`, and day-of-week `0-7` (Sunday is `0`; the composer lists `0-6`).

| Expression | Meaning |
| --- | --- |
| `0 * * * * *` | Every minute at second 0 |
| `0 9 * * 1-5` | 09:00 Monday through Friday |
| `0 30 8 * * *` | 08:30:00 every day |
| `0 0 9 1 * *` | 09:00:00 on the first day of each month |
| `*/15 * * * *` | Every 15 minutes at second 0 |

An invalid expression is rejected when the schedule starts (`invalid_params`). If computing the next run fails after validation, the schedule state is marked `failed` with the error and stops arming.

## Binding agent, thread, mode

A thread schedule uses **Wake thread**:

- **New dedicated thread** creates a chat thread for the selected agent, titled with the Name, with origin `automation` and history mode `none`. The schedule's tool target `new` does the same; `current` wakes the calling chat; `existing` wakes a thread whose agent matches.
- The thread can carry several schedules. All schedules on one thread must use the same workspace (or none), and fires serialize through the thread queue. A fire on a busy thread is queued (`queued`) and delivered when the current run finishes; the schedule still advances to its next run.
- **Workspace** can inherit the thread default, use the thread/source/worktree workspace, or point to a folder. Issue and group threads keep their own location; a schedule workspace is unavailable there.
- If the wake thread is deleted, the schedule stays in the list with a missing-target warning and fires nothing until retargeted. Deleting a thread pauses schedules that wake it.

**Mode** pins a mode preset for every fired run (the target's `modeId`). **Instructions** are appended to the fired run, with the scheduled time in the event fields. The legacy `config.detail` value, when still present, is sent as the trigger body on that fire and migrated into **Instructions** by the next tick. A schedule can also target **Run scripts only** (requires a concrete folder or source and a main pre script; no agent or thread is created), **Send a notification** (choose a channel and recipient; no agent runs), or **Run a workflow** (choose a workflow, optionally pin a version, and pass JSON arguments whose string values may reference the fire context: `{{payload.path}}`, `{{title}}`, `{{text}}`, `{{fields}}`, `{{runKey}}`, `{{label}}`, `{{addonId}}`, `{{triggerId}}`, `{{instanceId}}`). Workflow and notification targets do not use trigger scripts. For notifications about missed runs specifically, subscribe to `harnesys.scheduler:schedules:missed`.

## Timezone

Schedules have no per-schedule timezone field. `scheduler.cron` evaluates the cron expression in the organization timezone (see **Settings → General → Time zone**, an IANA zone defaulting to `UTC`). The scheduler resolves the organization timezone when a schedule is started and on every tick; if organization settings are unavailable it logs a warning and falls back to `UTC`. The next run is stored as an absolute instant and recomputed after each fire or miss, so changing the organization timezone takes effect when a schedule is next armed or advanced. `check_cron` reports the timezone it used alongside `nextRunAt`.

The scheduler's planner job (`tick`) runs every 60 seconds with a 55-second timeout and no catch-up, so a fire can be up to about a minute later than its cron time.

## Missed runs

The add-on's **If a run is missed** setting (`miss_policy`) controls what happens when a due run is detected late:

| Policy | Behavior |
| --- | --- |
| `catch-up` (**Catch up**, default) | A due run up to 1 hour late still fires. A run more than 1 hour late is treated as stale: it is dropped and the missed event is emitted. |
| `skip` (**Skip**) | A due run more than 120 seconds late is dropped and the missed event is emitted; the next scheduled run fires as usual. |
| `escalate` (**Skip and ask**) | Same as Skip, and an approval inbox item asks what to do. |

The 120-second threshold is the tick grace (`TICK_GRACE_SEC`); catch-up uses a one-hour window (`CATCHUP_WINDOW_SEC`). One scheduler tick plans at most 50 due fires (`CATCHUP_BATCH`).

Every drop emits the add-on event `harnesys.scheduler:schedules:missed` with payload `{ instanceId, label, cron, scheduledFor, action, missPolicy }`. The planner distinguishes `miss_stale` (overdue beyond the window) from `miss_offline` (due while the host is offline), but the tick job treats every schedule as online, so the emitted action is always `miss_stale`; the `miss_offline` branch is unreachable from the running add-on. Its declared dedup fields are `instanceId` and `scheduledFor`, so a platform event subscription receives one fire per missed occurrence. For `escalate`, an agent-thread target with an agent and thread opens an approval request titled `Schedule "<label>" missed (stale|offline)` with options `approve` and `deny`; it appears in the [Inbox](/desk/inbox/). Script-only and workflow schedules have no agent/thread inbox target, so the inbox item is skipped and the miss is logged.

If a fire is suppressed or queued, the schedule still records `lastFiredAt` and advances. If dispatch fails, the schedule is marked `failed` with `run dispatch failed` and stops arming until it is re-enabled or reconfigured. A schedule paused while its fire is running is not re-armed.

## Permissions

Creating, editing, pausing, resuming, archiving, and deleting schedules from the WebUI require the `org.update` capability through the add-on trigger endpoints; reading them only needs org access. Agent tool access is governed by the agent mode's `automations` pack and tool permissions. The scheduler add-on manifest declares the permissions it uses: `trigger` (fire due instances), `lifecycle.resident` (stay running as planner), `org.read` (evaluate the organization timezone), `agents.read` (resolve target agents), `threads.create` (create a dedicated thread when selected), and `approvals.request` (open missed-run inbox items).

Scripts run on the host with the user's permissions in the selected folder, not inside the agent sandbox. Workflow targets are subject to the workflow runtime's policy, including the organization `workflowsEnabled` setting and the workflow's own permissions. The pinned **Mode** determines the packs, tools, and permission gates of fired agents; see [Modes and mode presets](/agents/modes/) and [Tool permissions](/tools/permissions/).
