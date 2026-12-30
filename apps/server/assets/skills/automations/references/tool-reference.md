# `automation` tool reference

The unified `automation` tool is one flat schema: `action` selects the operation and
the remaining fields are its arguments. The standalone `automation_*` tools remain
available and call the same handlers, so both formats stay supported; pick one
format and stay consistent.

Load the `automations` skill before creating or debugging automations. The tool
schema carries only types, enums and limits; this file carries field meanings,
nested object shapes and defaults.

## Actions and fields

| Action | Side effect | Fields |
| --- | --- | --- |
| `kind_list` | read | `addonId?`, `compact?`, `limit?`, `offset?` |
| `list` | read | `archived?`, `compact?`, `limit?`, `offset?` |
| `get` | read | `instanceId` |
| `create` | write | `label`, `targetKind`, optional create fields or `items` |
| `update` | write | `instanceId`, optional patch/target fields |
| `invoke` | write | `instanceId`, `operation`, `input?` |
| `set_enabled` | write | `instanceId`, `enabled` |
| `archive` | write | `instanceId` |
| `unarchive` | write | `instanceId` |
| `delete` | destructive | `instanceId`, `confirm: true` |
| `events` | read | `name?` |
| `fires` | read | `instanceId?`, `outcome?`, `since?`, `limit?` |
| `script_runs` | read | `instanceId`, `limit?` |
| `script_test` | write | `instanceId`, `script`, `gate?` |

## Field meanings

| Field | Actions | Meaning |
| --- | --- | --- |
| `action` | all | Operation from the table above. Required. |
| `instanceId` | `get`, `update`, `invoke`, `set_enabled`, `archive`, `unarchive`, `delete`, `fires`, `script_runs`, `script_test` | Trigger instance id from `list`/`get`. |
| `addonId` | `kind_list`, `create` | `kind_list`: filter by add-on. `create`: add-on providing the kind; omit together with `kind` for a platform event subscription. |
| `kind` | `create` | Trigger kind from `kind_list`. |
| `label` | `create`, `update` | Instance name (1+ chars). |
| `targetKind` | `create`, `update` | Destination: `current`, `new`, `existing`, `script`, `notify` or `workflow`. On `update` it replaces the whole target instead of patching fields. |
| `config` | `create`, `update` | Kind config validated against `configFields` from `kind_list`. For a platform subscription: `{ events, filters? }` with names from action `events`. On `update` it merges over the stored config. |
| `instructions` | `create`, `update` | Text appended to every fired run. |
| `threadId` | `create`, `update` | Thread to wake: required for `targetKind: "existing"` (ids from `threads` action `list`) and rejected for `current`/`new`/`script`/`notify`/`workflow`; without `targetKind` on `update` it moves the stored target to this thread. |
| `agentId` | `create`, `update` | Agent id from `agents_list` (not the actorId issue/board tools take); defaults to you. With `new` the host creates its dedicated thread; with `existing` it must already be a member; rejected for `current`/`script`/`notify`/`workflow`. |
| `modeId` | `create`, `update` | Optional agent mode preset id (`modes_list`) pinned for every fired run. |
| `workspace` | `create`, `update` | Workspace binding; see Workspace form. |
| `scripts` | `create`, `update` | Pre/post scripts and gates; see Scripts form. `scripts: {}` clears both stages. |
| `enabled` | `create`, `update`, `set_enabled` | `create`/`update`: stored enabled state. `set_enabled`: `true` resumes, `false` pauses. |
| `once` | `create`, `update` | One-shot: after the first accepted fire the instance archives itself (`enabled: false`, `archivedAt` set); suppressed fires do not consume it. Restore with `unarchive` and set `once: false` to make it recurring. |
| `clientKey` | `create` | Retry-safe idempotency key (1..128 chars): the same key returns the stored instance (`deduplicated: true`), including its dedicated thread. |
| `channel` | `create`, `update` | Notify channel for `targetKind: "notify"`: `inbox` (always available), `telegram`, `email`, `webhook` (the last three need their add-on connected). |
| `recipient` | `create`, `update` | Notify recipient validated against the channel configFields; see Recipient forms. |
| `workflowId` | `create`, `update` | Workflow definition id to run for `targetKind: "workflow"`; omit for thread/script/notify targets. |
| `workflowVersion` | `create`, `update` | Optional pinned workflow version id; omit to run the active published version. |
| `args` | `create`, `update` | Workflow inputs object for `targetKind: "workflow"`; string values support `{{payload.path}}`, `{{title}}`, `{{text}}`, `{{fields}}` and `{{runKey}}` templates resolved from the fire. |
| `items` | `create` | Batch mode: 1–20 create inputs, each with the same fields as top-level `create` (`label` and `targetKind` required; unknown fields rejected). Mutually exclusive with top-level create fields. Items are created independently: a rejected item returns `{ ok: false, label, error }` and does not roll back the others; batch result is `{ created, deduplicated, items }`. Give every item a `clientKey` when retrying. |
| `archived` | `list` | `true` lists archived instances instead of live ones. |
| `compact` | `kind_list`, `list` | `true` omits heavy fields (default `false`). |
| `limit` | `kind_list`, `list`, `fires`, `script_runs` | `kind_list`/`list`: page size 1..200, default 50. `fires`/`script_runs`: rows 1..100, default 20. |
| `offset` | `kind_list`, `list` | Rows to skip, default 0. |
| `operation` | `invoke` | Add-on operation name from `kind_list`/`get` `actions` (for example `status`, `test`, `deliveries`, `rotate_secret`, `rotate_url`, `validate`). |
| `input` | `invoke` | Optional object passed to the add-on operation; validated against the operation's `inputSchema`. |
| `confirm` | `delete` | Must be `true`; permanent removal of the instance (works on archived rows too). Archive first for a reversible stop. |
| `name` | `events` | Return only that event catalog entry, including its `payload` JSON Schema (filters are dot-paths into the payload). |
| `outcome` | `fires` | Filter fires by outcome: `fired`, `queued`, `notified`, `script-only`, `script-running`, `suppressed`, `failed`. |
| `since` | `fires` | ISO-8601 timestamp; only fires at or after it (journal keeps 7 days). |
| `script` | `script_test` | Script object `{ command, args?, shell?, timeoutS?, env? }`; see Scripts form. |
| `gate` | `script_test` | Optional gate arm object; see Scripts form and `scripts-gates.md`. |

## `targetKind` enum

- `current` — this chat and you; omit `threadId`/`agentId`.
- `new` — the host creates a dedicated chat thread for `agentId` (defaults to you), titled with the label.
- `existing` — wakes the `threadId` you pass; `agentId` (defaults to you) must already be a member. Personal threads hold exactly one agent; group threads must include the agent.
- `script` — scripts only, no agent or thread; requires `workspace` and `scripts` with a pre job script.
- `notify` — sends `channel` + `recipient`, no agent run; scripts are rejected. Runs no agent and costs zero tokens.
- `workflow` — starts a workflow run with `workflowId`, optional `workflowVersion` and `args`; no agent or thread. `channel`/`recipient` and scripts are rejected.

## Workspace form

```json
{ "kind": "inherit" }
{ "kind": "thread" }
{ "kind": "source" | "worktree" | "folder", "path": "/absolute/path", "subpath": "optional/relative" }
```

`path` is an absolute path on the host that runs this agent (the caller host): an
exact source root resolves to that source, a path inside a source resolves to the
source plus the relative subpath, a path inside a worktree resolves to the worktree
plus subpath, and a path outside every source is a folder outside protected roots.
A `script` target requires `source`/`worktree`/`folder`. A `new` target stores the
resolved source/worktree/folder reference and validates it on the target host when
the automation fires; `list`/`get` return `path` only when the target thread host is
this host, otherwise `pathUnavailable` explains why. Issue and group threads reject
a workspace.

## Scripts form

```json
{
  "pre": {
    "script": { "command": "make check", "args": [], "shell": "bash", "timeoutS": 120, "env": { "VAR": "x" } },
    "gate": { "on": "exit-code", "pass": [0] },
    "onError": "skip-run | run-with-note | ignore",
    "injectStdout": true,
    "onWorkspaceMissing": "skip-run | fail"
  },
  "post": { "script": { "command": "make notify" }, "when": "always | success | failure" },
  "agent": "always | conditional | never",
  "escalate": { "onFailure": true, "gate": { "on": "stdout", "match": "contains", "value": "x" } }
}
```

- `script`: `{ command, args?, shell?: bash|zsh|sh|powershell, timeoutS?, env? }`. `timeoutS` is 1..600 before an agent run and for post scripts (default 30), 1..3600 for a scripts-only job.
- Script fields are **not templated**: `command`, `args` and `env` are passed verbatim and `{{payload.x}}` / `{{issue.statusKey}}` placeholders are not substituted. The fire payload, event name, thread/agent ids and run context arrive as one JSON document on stdin (see `scripts-gates.md`); use `jq`/script parsing there. Templates exist only in workflow `args` and webhook `textTemplate`.
- `gate` arms: `{ on: "exit-code", pass?: [0] }` | `{ on: "stdout", match: "contains"|"regex", value }` | `{ on: "json", path, op: "truthy"|"exists"|"equals", value? }`.
- `pre` runs before fire limits and can suppress the run (exit 2, unmatched gate, or failed command under `skip-run`); `post` runs after a terminal run status.
- `agent`: `always` (default; pre filters then agent runs), `conditional` (requires a pre script and at least one live `escalate` rule; agent runs only when the script fails or its gate passes), `never` (pre script is the whole job, no agent run; post still runs on the script result). Non-`always` pre scripts run detached: the fire returns outcome `script-running` at once, `script_runs` shows the running row and final status/output, and the fire journal settles to `fired`/`script-only`/`failed`.
- `acknowledged` is set automatically; send it only if you build the object yourself.
- Shared script target applies the same script object (`{ command, args?, shell?, timeoutS?, env? }`) for its pre job script.

See `scripts-gates.md` for stdin/stdout contract and the full gate matrix.

## Recipient forms

Validated against the channel `configFields`:

- `telegram`: `{ "chatId": "123" }`
- `email`: `{ "to": "a@b.c" }`
- `webhook`: `{ "url": "https://…" }` (unsigned v1: the unguessable URL is the protection)
- `inbox`: `{}` for the org notice, `{ "actorId": "…" }`, `{ "departmentId": "…", "targetKind": "department-lead" | "department-members" }`, or `{ "targetKind": "org-role", "role": "owner" | "admin" }`. Validated at save and again at fire; an unresolved or departed target fails with the fix named.

## Results, delivery and readback

`create` returns `{ ok: true, instance, delivery, readback, deduplicated?, createdThread? }`;
`update`, `get` and `list` items carry `instance`/`delivery` and `readback` where
applicable. `delivery` names the destination (thread and agent, notify channel,
script job or workflow) and `delivery.warning` appears whenever a fire does not run
you in this chat or the wake thread was deleted. `readback` gives the
`automation` action `"fires"` and `threads` action `"tail"` calls that verify a fire.
Read them before concluding a fire was lost. A foreign or deleted wake thread is a
setup gap, not a lost fire: retarget it to an existing thread or switch to notify.

Stored target normalization: `targetKind: "current"`, `"new"` and `"existing"` are
request-side choices that all wake a thread, so the stored instance reports
`targetKind: "thread"` and `target.kind: "thread"` (the storage discriminant); this
is expected, not a lost target choice. `target.workspace` is omitted when unset
(inherit/default) rather than returned as `null`; a present workspace is returned as
the resolved view or `pathUnavailable` when the target host differs.

`kind_list` and `list` are paginated: `{ items, count, total, offset, limit, nextOffset? }`
(`kind_list` also returns `org { timezone }` for cron kinds). `events` returns the
event catalog; pass `name` to include its `payload` JSON Schema. `fires` returns the
newest-first 7-day fire journal; `script_runs` returns recent script runs with stage,
status, exit code, gate verdict and output tails.

## Validation and errors

The host validates the flat schema before execution: unknown top-level fields are
rejected, `action` must be one of the 14 enum values, and `additionalProperties` is
false. The tool also rejects fields that do not belong to the chosen action and
lists the valid fields in the error. Missing required action fields are named
explicitly, and `fires`/`script_runs` enforce `limit` 1..100. `delete` without
`confirm: true` returns an error instead of removing the instance.

The tool's default gate is `destructive` at maximum: read actions derive `allow`,
writes derive `ask`, and `delete` is destructive (`ask`). Per-action policy keys are
`tool:automation:allow|ask|deny`; a blanket `tool:automation: allow` also lets
`delete` run without an approval prompt, so keep `tool:automation:delete` at `ask`
(or unset) when deletion needs owner confirmation.
