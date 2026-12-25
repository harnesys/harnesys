# Bundled workflow templates

Bundled templates are JSON assets in `apps/server/assets/workflows/<slug>.json`, each
`{ name?, description?, tags?, spec }`. `workflow_template` action `list` returns them with
`source: "bundled"` and id `bundled:<slug>`; action `instantiate` copies one (by that exact id)
into a draft definition.

**Placeholder agent ids.** Templates ship with deterministic placeholder UUIDs so every spec is
contract-valid without org-specific ids. Map them to real agents from `agents_list` with
`specOverride` before running:

| Placeholder | Intended role | Used by |
|---|---|---|
| `11111111-1111-4111-8111-111111111101` | auditor / discoverer / reporter | `audit-and-verify` |
| `11111111-1111-4111-8111-111111111102` | independent verifier | `audit-and-verify`, `research-cross-check`, `deep-research` |
| `11111111-1111-4111-8111-111111111103` | fixer / implementer | `fix-until-check`, `pipeline-script-gate` |
| `11111111-1111-4111-8111-111111111104` | reviewer / verifier | `parallel-files-worktree`, `review-changes` |
| `11111111-1111-4111-8111-111111111105` | researcher / investigator | `research-cross-check`, `deep-research` |
| `11111111-1111-4111-8111-111111111106` | synthesizer / reporter | `fix-until-check`, `review-changes`, `research-cross-check`, `flaky-test-hunt`, `deep-research`, `pipeline-script-gate` |
| `11111111-1111-4111-8111-111111111107` | per-file worker | `parallel-files-worktree` |
| `11111111-1111-4111-8111-111111111108` | planner / triager | `pipeline-script-gate`, `decision-triage-gate` |

Instantiate with a real mapping:

```json
{
  "action": "instantiate",
  "templateId": "bundled:audit-and-verify",
  "name": "Audit src for null bugs",
  "specOverride": { "...": "copy of the template spec from workflow_template {action:\"list\",detail:true} with agentIds replaced" }
}
```

You can read the exact spec with `workflow_template { action: "list", detail: true }` (lists
return summary rows without spec by default) and pass a modified copy as `specOverride` (validate
it with `workflow_def` action `validate` first); for a template without placeholder agents you can omit
`specOverride` and instantiate by `templateId` alone. `workflow_template` action `instantiate`
creates a **draft**; call `workflow_def` action `validate` then `workflow_def` action `publish` before `workflow_run`.

## Bundled templates

| Template id | Scenario | Inputs (required) | Outputs |
|---|---|---|---|
| `bundled:audit-and-verify` | S1: discover candidates → foreach assessor + independent verifier → transform filters false positives → report | `target`, `focus` (`concurrency?` 1..64) | `summary`, `confirmed[]`, `dropped` |
| `bundled:fix-until-check` | S2: loop fix agent + check script (error-edge normalizes failed command), branch pass/fail, bounded by `maxRounds`/20 | `goal`, `checkCommand`, `maxRounds?` 1..20 | `passed`, `rounds`, `summary` |
| `bundled:parallel-files-worktree` | S3: foreach files with `workspace:{kind:"worktree-per-item"}` + bounded concurrency + work/verify agents + aggregate transform + summary | `files[]` (≤400), `task`, `concurrency?` 1..64 | `summary`, `results[]`, `processed` |
| `bundled:review-changes` | S4: foreach changed file review with structured findings → transform dedupe/rank by severity → summary | `files[]` (≤500), `context?` | `summary`, `ranked[]`, `count` |
| `bundled:research-cross-check` | S5: foreach source claims → transform marks cited/unverified (errors as data) → verifier cross-check → cited report with `unverifiedCount` | `question`, `sources[]` (≤64) | `report`, `claims[]`, `unverifiedCount` |
| `bundled:flaky-test-hunt` | S6: loop test script rounds until canonical failure set empty or rounds exhausted; branch stable/unstable; report | `testCommand`, `rounds?` 1..20 | `stable`, `roundsRun`, `failedTests[]`, `summary` |
| `bundled:deep-research` | Plan subquestions → foreach investigator + verifier → flatten transform → cited report | `topic`, `depth?` 1..5, `maxSubquestions?` 1..50 | `report`, `citations[]`, `unverified[]` |
| `bundled:human-approval-gate` | Durable `human` approval step (24h timeout, `onTimeout:"cancel"`, initiator assignee) → branch approved/denied → end; unexpected decision fails | `title`, `summary` | `decision` (`approved`\|`denied`) |
| `bundled:pipeline-script-gate` | Plan → implement → script gate (`onError:error-edge`) → branch pass → report / default → typed `script_failed` | `task`, `gateCommand` | `summary`, `gateDetails` |
| `bundled:decision-triage-gate` | `decision` triage gate (choice `route` + boolean `needs_review` + score `risk`, object state template) → branch on choice + confidence → confident urgent runs agent (`...108`), ignore ends, normal/low-confidence goes to standard queue; decision error → `decision_failed` | `request` | `route` (`urgent`\|`normal`\|`ignore`), `confidence`, `summary` |
| `bundled:confidence-human-escalation` | `decision` judge (boolean `approve` + score `quality`, string state template) → confidence gate → confident approve/reject ends, low confidence pauses on durable `human` question (24h, `onTimeout:"cancel"`) → branch approve/reject; no placeholder agents | `submission`, `minConfidence` (0..1) | `status` (`approved`\|`rejected`), `handledBy` (`decision`\|`human`), `confidence` |

Notes:
- `checkCommand`/`testCommand`/`gateCommand` scripts receive the workflow JSON stdin and must print
  one JSON object on stdout: `{"passed":true|false,"details":"..."}` for checks/gates, or
  `{"failedTests":["..."]}` for flaky-test-hunt. Exit 0 is expected; non-zero exits route through the
  script `error` edge to the normalization/handler node where wired.
- `foreach` `maxItems` in templates is deliberately below the 4096 hard limit so preflight max
  agent-call estimates stay under 1000. Raise it only after checking `preflight`/budget.
- Templates never contain secrets, org ids or user ids; only `human-approval-gate` and
  `confidence-human-escalation` use `assignee: { initiator: true }` and need no agent mapping;
  `decision-triage-gate` needs placeholder `...108` mapped for its urgent agent branch.
- Decision templates omit `model` so they use the org default decision model (preflight warns
  `decision_model_default`, marks cost unknown and requires confirmation); add explicit
  `model: { provider, model }` when the org has no default or you need a specific decider. For a
  `box` question, set exactly one `images` entry such as `["{{ inputs.image }}"]` where the input is
  a PNG/JPEG base64 data URL.
- Each template includes explicit `error` edges to a `fail` node (or handling transform) so failures
  are typed (`agent_failed`, `script_failed`, `decision_failed`, `internal_error`) rather than
  silent.
