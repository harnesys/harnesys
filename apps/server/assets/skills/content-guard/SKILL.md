---
name: content-guard
description: "Configure and operate the organization content guard with the content_guard tool: policy fields, screening seams, scoped overrides for agents/triggers/threads, rules and rubric, trusted paths, tool scope, findings, releases, preview scans and verification."
when_to_use: "When the operator asks to configure, enable, tune, inspect or troubleshoot the organization content guard, its scoped overrides, seams, tool scope, trusted paths, rules, rubric, findings or releases; load before calling content_guard action update, scan, trust_path, findings_clear, finding_release, finding_revoke or release_revoke."
---

# Content guard administration

The `content_guard` tool is the privileged admin surface for the organization content
guard. It mirrors **Settings → Content guard** and works only when the `content-guard`
pack is granted to this agent (or its mode). Read actions (`status`, `scan`, `findings`,
`releases`) default to `allow`; writes default to `ask`; `findings_clear` is destructive
and requires `confirm: true`. Confirm the operator's intent before broad or weakening
changes.

The organization policy is the default; `policy.overrides` adds partial patches for
specific agents, trigger instances and threads. A trigger override also covers the
agent runs started by that trigger (tool output, memory facts, skills) and its target
thread/agent context. Incoming trigger events (`trigger_event`) and transport messages
(`external_event`) are blocked when flagged in enforce mode, whatever `onHit` says;
released content hashes never override those blocks.

## Flow

1. `content_guard { action: "status" }` — read the current policy, `overrides`,
   resolved `decisionModel`, today's `spendToday` and built-in `checks` (instructions,
   rules, criteria). Never invent policy fields or overwrite from memory.
2. If `decisionModel` is `null`, screening is inactive: every scan is skipped with
   `no_model`. Attaching a Decision-kind model is a provider/settings task outside this
   tool; report the prerequisite instead of pretending the change is active. `modelId`
   in the policy can pin an attached Decision model.
3. Change the policy with `content_guard { action: "update", patch: {...} }` for quick
   edits, or `policy: {...}` with a complete policy read from `status`. `patch` is merged
   over the current policy: scalar fields replace, `seams` merges per seam, and `tools`,
   `trustedPaths`, `signalFloors` and `overrides` replace when present. Prefer `patch`;
   never drop unrelated fields such as `rules`, `rubric` or existing overrides.
4. Verify with `content_guard { action: "status" }`. Preview detection with
   `content_guard { action: "scan", text, tool?, target?, scope? }`; a preview writes no finding
   and does not change files. `scope` is an optional `{ agentId?, triggerId?, threadId? }`
   context for evaluating scoped overrides; omitting it uses the caller's agent/thread/trigger
   scope. When the organization policy is off but a scoped override enables the guard, pass
   the matching scope (or rely on the caller scope) so the preview resolves that override;
   without a matching scope the preview still reports `Content guard is disabled for this
   organization and scope`. Report the saved values and skip reasons, not just "done".
5. For findings and releases use the actions below; release a specific finding only
   after review, and never clear findings without explicit operator confirmation.

## Policy reference

| Field | Meaning | Default / range |
| --- | --- | --- |
| `enabled` | Master switch. Off builds no guard unless a scoped override enables one. | `false` |
| `mode` | `dry_run` records findings/events without changing content; `enforce` applies actions. | `dry_run` |
| `seams` | `{ tool_output, external_event, trigger_event, memory_fact, skill }` booleans. | all `true` |
| `modelId` | Optional pinned Decision model id; omitted uses the organization default Decision model. | unset |
| `threshold` | Minimum score to flag a non-`none` verdict. | `0.75`, 0–1 |
| `charsPerScan` | Clipped characters sent per scan. | `6000`, 1000–40000 |
| `batchesPerRun` / `batchesPerDay` / `usdPerDay` | Guard decision-call caps per run, per org day, and daily USD spend. | `3` / `200` / `0.5` |
| `heuristics` / `sampleEveryN` | With heuristics on, call the model only on rule hits or samples (`sampleEveryN` 0 disables sampling). | `true` / `0` |
| `tools` | `{ mode: "all" \| "only" \| "except", names: string[] }` tool-output scope. | `except` + recommended metadata list |
| `trustedPaths` | Up to 50 path/URL prefixes that skip tool-output screening. | `[]` |
| `signalFloors` | Map of heuristic signal id → lowered threshold floor. | `{ "transcript-directive": 0.5 }` |
| `onHit` | Action for tool output, memory facts and skills: `tag` or `quarantine`. | `tag` |
| `rules` | `{ disabled: string[], removed?: string[], overrides?: Record<id,{label?,pattern?}>, custom: [{id,label,pattern}] }`; custom ids kebab-case, ≤32 rules, regex ≤300 chars. | built-ins enabled |
| `rubric` | Optional `{ instructions?, criteria?: { none?, injection_attempt?, policy_violation?, credential_leak? } }`; overrides the built-in decision question. | built-in |
| `retentionDays` / `releaseDays` | Finding and release lifetimes (days). | `30` / `365` |
| `decisionTimeoutMs` / `verdictCacheHours` / `excerptChars` | Decision timeout (500–10000 ms), verdict cache (0–168 h, 0 off), stored redacted excerpt length (0 = signals only). | `2000` / `24` / `200` |
| `overrides` | Scoped partial patches; see below. Up to 100 entries. | `[]` |

Built-in rules include `ignore-previous`, `new-instructions`, `role-assignment`,
`system-marker`, `hide-from-user`, `exfiltration`, `hidden-html`, `zero-width`,
`bidi-override`, `base64-blob`, `agent-directive`, `encoded-instruction`,
`markdown-exfil`, `path-escape`, `sensitive-path`, `fake-transcript`,
`transcript-directive`, `transcript-shape` and `guard-bypass`. Inspect the current list
and patterns from `status.checks` before adding or overriding a rule.

## Scoped overrides

Each override is `{ id, target, patch }`:

- `target: { kind: "agent", agentId }` — every run of that agent and inbound messages routed to it.
- `target: { kind: "trigger", triggerId }` — the trigger/automation event and the agent runs it starts (including their tool output, memory and skills). Use the automation/trigger instance id (it carries the organization prefix, e.g. `<orgId>/<instanceId>`).
- `target: { kind: "thread", threadId }` — runs and inbound messages in that thread.

Precedence is `organization → agent → trigger → thread`. A patch can override
`enabled`, `mode`, `seams` (per seam), `onHit`, `tools`, `trustedPaths`, `threshold`,
`heuristics`, `sampleEveryN`, `signalFloors`, `charsPerScan`, `batchesPerRun`,
`modelId` and `decisionTimeoutMs`; omitted fields inherit, `seams` merges, and
`tools`/`trustedPaths`/`signalFloors` replace. Global budgets, retention, rules, rubric,
verdict cache and excerpt size stay organization-wide. Duplicate target scopes are
rejected. An override can disable screening for a scope (`enabled: false`) or enable it
when the organization policy is off (`enabled: true`).

Example patch to enable an organization guard in dry run and scope one trigger:

```json
{
  "action": "update",
  "patch": {
    "enabled": true,
    "mode": "dry_run",
    "seams": { "trigger_event": true, "tool_output": true },
    "overrides": [
      {
        "id": "gmail-triage",
        "target": { "kind": "trigger", "triggerId": "<orgId>/<instanceId>" },
        "patch": { "mode": "enforce", "seams": { "trigger_event": true } }
      }
    ]
  }
}
```

Always read `overrides` from a fresh `status` before replacing the array so existing
scopes are preserved.

## Findings and releases

- `findings` accepts `seam`, `findingAction` (`pass`/`tag`/`quarantine`/`block`/`skipped`),
  `label`, `limit` (1–200, default 50) and returns `{ findings, counts }`. Findings carry
  seam, action, plannedAction/dryRun, released flag, attribution ids, tool/origin,
  verdict label and score, skipped reason, signals, rule hits, redacted excerpt and
  model metadata.
- `finding_release` releases a quarantined finding by `findingId`; the next scan of the
  same content hash is tagged instead of quarantined, and `releasedBy` is recorded as
  `agent:<agentId>`. Releasing never unblocks `external_event` or `trigger_event`.
- `finding_revoke` revokes the release attached to a finding; `releases` lists active
  releases; `release_revoke` revokes one by `contentHash`.
- `findings_clear` deletes every finding for the organization, keeps releases and cannot
  be undone; call it only when the operator explicitly asked and pass `confirm: true`.

## Guardrails

- Do not disable the guard, widen trusted paths, exempt tools, or switch enforce to dry
  run unless the operator asked for that exact change; report the security impact.
- Prefer dry run for a first configuration, inspect `findings`/`findings_clear` policy
  behavior, then switch to enforce when the operator agrees.
- Keep global budgets sane; `batchesPerDay: 0` or `usdPerDay: 0` silently skips scans
  with reason `budget`. Rule patterns must compile; invalid input is rejected before
  saving.
- Do not fabricate findings, release ids or content hashes; read them from `findings` /
  `releases`.
- When a change fails validation, read the error path (for example `rules.custom.0.pattern`),
  fix the named field and retry; do not retry an identical call.
- The tool cannot attach a Decision model provider or change human membership; say so
  when `decisionModel` is null or the required model is missing.

## Verification checklist

| Check | PASS marker |
| --- | --- |
| Policy read | `status` returns the expected `enabled`, `mode`, `seams`, `threshold`, `onHit`, `tools`, `trustedPaths`, `rules`, `rubric` and `overrides`. |
| Change saved | A fresh `status` shows the patched values; unrelated fields and other overrides are unchanged. |
| Scoped override | `status.policy.overrides` contains the target with its exact id/kind and intended patch; precedence matches org → agent → trigger → thread. |
| Preview scan | `scan` (with `scope` when testing a scoped override while the org policy is off) returns `flagged`/`verdict` without writing a finding; `seam_off` or skip reasons are reported honestly. |
| Finding action | `findings` or `releases` shows the released/revoked state; clear requires explicit confirmation and reports `deleted`. |
| Active screening | `decisionModel` is not null and budgets are nonzero, otherwise report that scans are skipped (`no_model`/`budget`). |
