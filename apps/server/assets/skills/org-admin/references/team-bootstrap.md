# Org Admin — Team Bootstrap

Field contract for `org_team_bootstrap`. Load when bootstrapping or extending an org with one idempotent call: new units, agents, one board (statuses and rules) and unit-scoped escalation policies. For follow-up edits use the individual tools in `structure-and-access.md` and `escalation-and-audit.md`.

`org_team_bootstrap` creates everything in one transaction, parent-first: all units, then agents, then the board and its rules, then the escalation policies. Every key, parent, owner, source, preset and status reference is validated before the first write; any validation or plan error leaves nothing behind. The same `idempotencyKey` returns the stored result with `mode: "replayed"` and writes nothing. A first call returns `mode: "applied"`.

It does not send approvals, invitations or credentials, does not install integrations and does not create org-scoped escalation policies (use `org_escalation_policy` `action:"create"` with no `departmentId` for those). All ids for existing units, actors, sources and boards come from `org_directory`, `source_list`, `issue_board_list` and `org_member` (`action:"list"`).

## Top-level arguments

| Field | Required | Contract |
|---|---|---|
| `idempotencyKey` | yes | String, trimmed, 8–128 characters. Unique per bootstrap; reuse it to replay the stored result. |
| `name` | yes | Team name, trimmed, 1+ characters. Returned as `teamName`. |
| `defaultOwnerActorId` | no | Active person actor id from `org_directory` (uuid) or `null`. Applied to agents that omit `ownerActorId`; an agent's own `ownerActorId: null` opts out. |
| `units` | no | Array, 0–20. Created parent-first. Default `[]`. |
| `agents` | yes | Array, 1–20. |
| `board` | yes | Board object; always created (statuses 2–20, rules 0–50). |
| `escalationPolicies` | no | Array, 0–10 unit-scoped policies. Default `[]`. |

## Unit references

Any `parent`, `unit` or policy `unit` takes one of:

- `{ "kind": "new", "key": "<unit key>" }` — references `units[].key` from this call.
- `{ "kind": "existing", "departmentId": "<uuid>" }` — references an existing unit id from `org_directory`.

A new unit must appear in `units[]`; its parent may be another new unit regardless of order (creation is ordered parent-first). Unknown keys or ids are refused before writing.

## Units

| Field | Required | Contract |
|---|---|---|
| `key` | yes | Unique key within this call (trimmed, 1+). Referenced by unit refs, `leadAgentKey` and agent refs. |
| `name` | yes | Trimmed, 1+; must be unique across existing units and this call. |
| `kind` | no | `division`, `department`, `team` or `squad`; default `department`. Cosmetic. |
| `description` | no | String. |
| `parent` | no | Unit reference. Depth (existing ancestors included) is capped at 20; cycles are refused. |
| `leadAgentKey` | no | Agent key from `agents[]` that leads this new unit. Mutually exclusive with `leadActorId` and with another lead agent on the same unit. |
| `leadActorId` | no | Existing active person actor id (uuid) to lead the unit, or `null`. Mutually exclusive with `leadAgentKey`. |

A unit with no lead warns (`unit "<key>" has no lead`) but is created.

## Agents

Every agent needs `key`. Then provide either `presetId` or all three of `name`, `role` and `instructions`; supplying a preset fills any identity field you omit.

| Field | Required | Contract |
|---|---|---|
| `key` | yes | Unique key within this call. Used by `leadAgentKey`, rule `assign_role`/`assign_agent` `roleKey` and result rows. |
| `presetId` | conditional | Installed agent preset id `owner/slug` (lowercase letters, digits, hyphens; e.g. `local/lead`). Unknown presets are refused. |
| `name` | conditional | Trimmed, 1+; unique across existing agents and this call. Required without `presetId`. |
| `role` | conditional | Trimmed, 1+. Required without `presetId`. |
| `instructions` | conditional | Trimmed, 1+. Required without `presetId`. |
| `ownerActorId` | no | Active person actor id (uuid) or `null`; `null` disables `defaultOwnerActorId` for this agent. Non-person, inactive, departed or unknown actors are refused. |
| `unit` | no | Unit reference; adds membership and (with `isPrimary: true`) makes it the primary unit. |
| `unitRole` | no | `lead`, `deputy` or `member`; default `member`. At most one lead agent per unit; a `lead` conflicts with `leadAgentKey`/`leadActorId`. |
| `isPrimary` | no | Boolean, default `true`. Clears the actor's previous primary unit when true. |
| `budgetUsdDaily` | no | Non-negative number or `null`. |
| `sharedSourceIds` | no | Array of source ids from `source_list`; unknown sources are refused. |
| `sourceLevels` | no | Map source id → `read` or `edit`; keys must be known sources. |
| `skills` | no | Array of skill names; defaults from the preset. |
| `mcpServers` | no | Array of MCP server names; defaults from the preset. |
| `tools` | no | Array of tool names; packs are derived from the tool names. Unknown tools fail before any write. |
| `budget` | no | `{ maxSteps?, maxTokens?, deadlineMs?, policy? }`; positive integers, `policy: "ask" | "error"`. |
| `graph` | no | `{ nodes: record, edges: array }`; omit to use the default ReAct graph. |
| `permissions` | no | Map permission → `allow`, `ask` or `deny`. |
| `color` | no | `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `magenta`, `cyan`, `pink` or `azure`. |

Duplicate agent keys or names are refused. A new agent with no owner warns (`agent "<key>" has no owner`).

## Board

| Field | Required | Contract |
|---|---|---|
| `name` | yes | Trimmed, 1+. |
| `description`, `icon`, `color` | no | Strings. |
| `unit` | no | Unit reference; sets the board's owning unit. |
| `statuses` | yes | 2–20 statuses; exactly one `isEntry: true`; keys unique. |
| `rules` | yes | 0–50 preset rules. |

### Statuses

Each status:

| Field | Required | Contract |
|---|---|---|
| `key` | yes | Matches `^[a-z0-9][a-z0-9_-]{1,38}$`; unique on the board. |
| `label` | yes | Trimmed, 1+. |
| `category` | yes | `backlog`, `started`, `finished` or `cancelled`. |
| `order` | yes | Non-negative integer. |
| `isEntry` | yes | Boolean; exactly one entry status. |
| `color` | no | String. |
| `maxRunsPerStatus` | no | Positive integer or `null`. |
| `maxConcurrentRuns` | no | Positive integer or `null`. |

### Rules

Each rule is `{ trigger, conditions, actions, position, enabled }`; all five are required. `conditions` is an ANDed array (may be empty), `actions` is a non-empty ordered array, `position` is a non-negative integer and `enabled` is a boolean. Rule status references must name a status key declared in this board's `statuses`; `assign_role`/`assign_agent` `roleKey` must be an agent key from `agents[]`.

Triggers (`type` required):

- `status_entered` — needs `statusKey`.
- `issue_created` — no extra fields.
- `run_settled` — needs `outcomes` (non-empty subset of `completed`, `failed`, `budget-exhausted`, `cancelled`); optional `statusKey`, `verdicts`, `noVerdict`.
- `script_settled` — needs `step` (lowercase slug matching a `run_script` action step) and `outcomes` (non-empty subset of `completed`, `failed`, `timeout`, `cancelled`); optional `statusKey`, `verdicts`, `noVerdict`.
- `workflow_settled` — needs `step` (matching a `run_workflow` action step) and `outcomes` (non-empty subset of `completed`, `failed`, `timeout`, `cancelled`); optional `statusKey`, `verdicts`, `noVerdict`.

`verdicts` and `noVerdict: true` are mutually exclusive and filter settled events; omit both to match any verdict.

Conditions (`type` required): `has_label`/`has_not_label` + `labelId` (uuid), `has_priority` + `priority` (1–4), `has_type` + `issueType`, `has_open_blockers` + boolean `value`, `assignee_kind` + `value` (`user`, `agent`, `none`), `attempts` + `scope` (`status`, `assignee`, `rule`), `op` (`gte`, `eq`, `lt`) and non-negative integer `value`.

Actions (`type` required):

- `set_status` + `statusKey` (must be a status on this board).
- `notify` + `targets` (1–50) + `text` (trimmed, 1–2000 chars). Targets: `{ targetKind: "actor", actorId }`, `{ targetKind: "department-lead" | "department-members", departmentId }` (existing unit id), `{ targetKind: "org-role", role: "owner" | "admin" }`, or `{ targetKind: "assignee" | "assignee-department-lead" | "author" }`.
- `assign_role` / `assign_agent` + `roleKey` (agent key from `agents[]`); optional `executionProfileId` (uuid).
- `notify_owner` + `text` (trimmed, 1–2000 chars).

Board rule details also live in the `issue-ops` skill (`references/board-rule-save.md`); follow-up rule edits use `board_rule_save`.

## Escalation policies

Policies are unit-scoped only in bootstrap: `unit` is required and must reference a unit (new or existing). Org-scoped policies are refused here.

| Field | Required | Contract |
|---|---|---|
| `key` | yes | Unique key within this call. |
| `name` | yes | Trimmed, 1+. |
| `event` | yes | `issue.unassigned`, `issue.stalled`, `issue.overdue`, `approval.pending` or `issue.status_aged`. At most one policy per event per unit. `issue.status_aged` needs `statuses`, which bootstrap policies do not accept; create status SLA policies with `org_escalation_policy_create` (or `board_watchdog_set` for board scope) instead. |
| `unit` | yes | Unit reference. |
| `enabled` | no | Boolean, default `true`. |
| `steps` | yes | 1–10 steps. |

Each step is `{ afterMinutes, target, action }`:

- `afterMinutes` — integer offset from the event anchor. Negative values are allowed only for `issue.overdue`.
- `target` — one of:
  - `{ "kind": "subject-lead" }`, `{ "kind": "assignee" }`, `{ "kind": "assignee-department-lead" }`
  - `{ "kind": "department-lead", "departmentId": "<existing unit id>" }`
  - `{ "kind": "lead-chain", "departmentId"?: "<existing unit id>" | null }`
  - `{ "kind": "org-role", "role": "owner" | "admin" }`
  - `{ "kind": "department-members", "departmentId": "<existing unit id>" }`
  - `{ "kind": "actor", "actorId": "<person actor id>" }`
- `action` — `{ "kind": "notify" }`, `{ "kind": "assign" }` or `{ "kind": "set_status", "statusKey": "<board status key>" }`. `set_status` accepts only a status key declared in this bootstrap's `board.statuses`. `approval.pending` policies accept only `notify` and reject the issue-only targets `assignee`, `assignee-department-lead` and `subject-lead`. `assign` needs a single-actor target (`subject-lead`, `assignee-department-lead`, `department-lead`, `lead-chain` or `actor`).

Targets that name a unit (`department-lead`, `lead-chain` with an id, `department-members`) must reference an existing unit id validated before writing; they cannot point at a unit created in this same call.

## Errors and recovery

Validation errors are returned before any write with the failing field path (`agents.0.name`, `board.statuses.1.category`, `escalationPolicies.0.steps.0.target`), the invalid value, the fix and a pointer to this reference. Common fixes:

- `agents.N.name|role|instructions ... required when presetId is omitted` — pass `presetId` or all three fields.
- `board.statuses` — supply at least two statuses, exactly one `isEntry: true`, unique `key` values.
- `board.rules.N` — match the trigger/condition/action fields above; `roleKey` must exist in `agents[]`.
- `escalationPolicies.N` — use a unit ref (not org), unique event per unit, 1–10 valid steps, and board status keys for `set_status`.
- Unknown parent, unit, owner, source, preset, agent key or policy key — resolve it from a read and retry with the same `idempotencyKey` only after fixing the payload.

## Example

```json
{
  "idempotencyKey": "alpha-team-2026",
  "name": "Alpha",
  "units": [
    { "key": "platform", "name": "Platform" },
    { "key": "crawler", "name": "Crawler", "parent": { "kind": "new", "key": "platform" } }
  ],
  "agents": [
    {
      "key": "lead",
      "name": "Lead",
      "role": "lead",
      "instructions": "Lead the team",
      "unit": { "kind": "new", "key": "platform" },
      "unitRole": "lead"
    }
  ],
  "board": {
    "name": "Crawler board",
    "unit": { "kind": "new", "key": "crawler" },
    "statuses": [
      { "key": "todo", "label": "Todo", "category": "backlog", "order": 0, "isEntry": true },
      { "key": "done", "label": "Done", "category": "finished", "order": 1, "isEntry": false }
    ],
    "rules": []
  },
  "escalationPolicies": [
    {
      "key": "unassigned",
      "name": "Unassigned",
      "event": "issue.unassigned",
      "unit": { "kind": "new", "key": "crawler" },
      "steps": [{ "afterMinutes": 0, "target": { "kind": "subject-lead" }, "action": { "kind": "notify" } }]
    }
  ]
}
```
