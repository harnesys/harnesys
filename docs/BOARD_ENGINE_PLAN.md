# Board Engine: Reconciled Dispatch, Guards, Handoff

Status: approved direction A (level-triggered dispatch, edge-triggered mutations).
Scope: evolve the existing rule engine, not rewrite it. Reuse `resolveFire`,
`dispatchIssueExecution`, `IssueExecutionPort` + `correlationId` idempotency,
`IssueEventsPort`, Croner (precedent `infra/apps/connect-reaper.ts`).

## Problem

The engine is edge-triggered: a rule fires only on `status_entered` /
`issue_created` / `run_settled`. Cards already sitting in a column are never
re-evaluated. `thread-busy` is a silent loss (trail entry, no retry). Rules cannot
carry launch context (source/branch/worktree). Routing is encoded in labels that
duplicate agent grants. There is no guard with a visible failure policy.

## Design

Split the two concerns:

- **Mutations stay edge-triggered.** `set_status`, `add_label`, `remove_label`,
  `notify_owner`, `unassign`, `wake_agent`, `stop` run once per triggering event,
  exactly as today (`rule-engine.ts`, `resolve-fire.ts`).
- **Dispatch becomes level-triggered (reconciled).** "Who should be running on
  this card right now" is recomputed from rules + guards + execution state. A
  reconciler runs on events and on a periodic tick; it dispatches when an agent is
  wanted, guards pass, and no attempt is already active or completed.

This single shift closes the whole bug class: already-in-column, busy retry,
dependency unblock, stale cards. No second registry/table/scheduler is introduced;
the reconciler reads the existing `issue_executions` table.

### Dispatch decision (per issue, pure)

`decideDispatch(input)` in `domain/issue/dispatch-decision.ts`:

```
input: {
  desiredAgentId: string | null      // from resolveFire / explicit assignee
  guards: GuardFailure[]             // evaluated guards for the matched rule
  activeExecution: IssueExecution | null
  latestExecution: IssueExecution | null   // findLatestByIssue
  lastOutcome: IssueFireOutcome | null     // latest fireTrail entry outcome
  retryAt: string | null                   // issue.retryAt
  now: string
}
output:
  | { kind: 'idle' }                       // no agent wanted
  | { kind: 'blocked'; reason: string }    // guard onFail=block/needs_owner
  | { kind: 'running' }                    // active execution exists
  | { kind: 'done' }                       // latest execution released, lastOutcome=fired
  | { kind: 'wait'; retryAt: string }      // busy/failed, backoff not elapsed
  | { kind: 'dispatch'; agentId: string }  // fire now
```

Rules:
- `desiredAgentId === null` → `idle`.
- any guard failure with `onFail` `block`/`needs_owner` → `blocked` (reason joined).
- `activeExecution` (reserved/active/handoff) → `running`.
- `latestExecution` released AND `lastOutcome === 'fired'` AND
  `latestExecution.correlationId === desiredCorrelation` → `done` (attempt made;
  do not re-fire on tick). A new status entry or explicit `redispatch` resets this.
- `lastOutcome` `thread-busy`/`failed` AND `retryAt` in the future → `wait`.
- otherwise → `dispatch`.

`desiredCorrelation = issueExecutionCorrelationId(issueId, statusKey, agentId)`
(existing helper). Reconciliation never re-fires a completed attempt; it only
retries busy/failed and fires fresh entries.

## Contracts (locked seams)

### Outcomes — `packages/contracts/src/issues.ts`

Extend (additive, wire-compatible):

```ts
IssueFireOutcomeSchema = z.enum(['fired', 'thread-busy', 'failed', 'suppressed']);
IssueFireTrailEntrySchema = z.object({
  agentId, statusKey, reason,
  outcome: IssueFireOutcomeSchema.optional(),
  error: z.string().optional(),
  retryAt: z.string().optional(),      // NEW: backoff target for busy/failed
  at: z.string().min(1),
});
```

`IssueRecord` / `IssueInsert` / `IssuePatch` / `IssuePublicSchema` gain:

```ts
blockedReason: string | null;   // guard block / needs_owner reason, null when clear
retryAt: string | null;         // next reconciler retry target, null when none
```

`IssuePublicSchema` adds `blockedReason: z.string().nullable()`,
`retryAt: z.string().nullable()`. `IssueListItem` inherits.

### Guards — `packages/contracts/src/board-guards.ts` (new)

```ts
export const GUARD_CHECK_TYPES =
  ['has_source', 'has_branch', 'has_label', 'has_not_label', 'no_open_blockers'] as const;
export const GuardCheckSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('has_source') }),
  z.object({ type: z.literal('has_branch') }),
  z.object({ type: z.literal('has_label'), labelId: z.string().uuid() }),
  z.object({ type: z.literal('has_not_label'), labelId: z.string().uuid() }),
  z.object({ type: z.literal('no_open_blockers') }),
]);
export const GUARD_ON_FAIL = ['block', 'needs_owner', 'skip'] as const;
export const GuardOnFailSchema = z.enum(GUARD_ON_FAIL);
export const RuleGuardSchema = z.object({
  check: GuardCheckSchema,
  onFail: GuardOnFailSchema,
  reason: z.string().trim().max(500).optional(),
});
export type RuleGuard = z.infer<typeof RuleGuardSchema>;
```

`BoardRuleSchema` (boards.ts) gains `guards: z.array(RuleGuardSchema).default([])`.
`BoardRuleInputSchema` inherits via omit. `BoardRuleRecord` (domain/board.ts) gains
`guards: RuleGuard[]`.

### Guard evaluator — `domain/issue/guard.ts` (new, pure)

```ts
export interface GuardFailure { reason: string; onFail: GuardOnFail; }
export interface GuardContext {
  sourceId: string | null;
  branch: string | null;
  labels: string[];
  hasOpenBlockers: boolean;
  labelExists: (id: string) => boolean;
}
export function evaluateGuards(guards: RuleGuard[], ctx: GuardContext): GuardFailure[];
```

`has_source` fails when `sourceId === null`; `has_branch` when `branch` empty;
`has_label`/`has_not_label` mirror condition semantics (dead label ref → failure
with reason); `no_open_blockers` fails when `hasOpenBlockers`. Default reason text
per check; `guard.reason` overrides. `skip` failures are recorded as `suppressed`
but do not block.

### Reconciler port — `domain/issue/issue-reconciler.port.ts` (new)

```ts
export abstract class IssueReconcilerPort {
  abstract reconcileIssue(orgId: string, issueId: string): Promise<void>;
  abstract reconcileOrg(orgId: string): Promise<void>;
}
```

Infra adapter `infra/issues/issue-reconciler.adapter.ts`:
- Croner tick `*/30 * * * * *` → `reconcileOrg` for each active org (reuse the org
  enumeration the runtime already uses; do not invent a second org list).
- Subscribe `IssueEventsPort`: on `issue` (status/assignee change),
  `issue-execution-settled`, dependency changes, rule save → `reconcileIssue`.
- `reconcileIssue`: load issue+board, `resolveFire` for `status_entered` current
  status (desired agent), `evaluateGuards`, `decideDispatch`, then
  `dispatchIssueExecution` when `dispatch`. Persist `blockedReason`/`retryAt`.
- Backoff: busy → `retryAt = now + 60s`, failed → `now + 120s` (constants in domain).
- Module: `global: true` infra module exporting `IssueReconcilerPort`, composed in
  `api.module.ts` (application modules never import infra).

### Redispatch — `packages/contracts/src/issue-dispatch.ts` (new)

```ts
export const RedispatchIssueBodySchema = z.object({
  agentId: z.string().uuid().optional(),   // default: current assignee / rule pick
});
export type RedispatchIssueBody = z.infer<typeof RedispatchIssueBodySchema>;
```

Route `POST /orgs/:orgId/issues/:issueId/redispatch` → `RedispatchIssueUseCase`
→ clears `retryAt`/`blockedReason`, forces a fresh attempt in the SAME agent thread
(new execution attempt, conversation continues). Response `IssuePublic`.
Controller: new `issue-dispatch.controller.ts` (threads/issues controllers are at
the 350-line limit; follow `thread-issue.controller.ts` precedent).

### 409 ordering fix — `application/issues/update-issue.use-case.ts`

`fireAssignee` must check `executions.findActiveByIssue` BEFORE `issues.update`
persists the new assignee. Reorder so a conflict throws 409 without mutating the
assignee. (Today the assignee is persisted then the fire throws → assignee changed,
no fire, no trail.)

## Thread / handoff model

- Per-agent threads stay (`findByIssueAndAgent` + `insertAgentThread`). Ownership
  never transfers; a new agent gets a new thread. Tool grants are per-agent, so a
  shared thread would leak tool-events the new agent cannot use.
- `redispatch` = new attempt in the same agent's thread. Rule-driven agent change =
  new thread. One agent → one thread per issue, many attempts.
- Drawer shows ALL issue threads as a per-agent switcher (active = current
  assignee), extending `issue-thread-field.tsx`. Owner inspects each thread; the
  full prior conversation is never fed into the new agent's context.
- P2 handoff artifact: outgoing run produces a structured brief (changes,
  branch/SHA, acceptance status, next steps); incoming thread seeded with
  `threadEventText` (kind `issue`) + brief + workspace. Full history stays owner-visible only.

## Phases

### P1 — reliability core (this wave)
Outcomes + `blockedReason`/`retryAt` fields + persistence; guard schema + evaluator;
`decideDispatch`; reconciler (tick + events); `redispatch`; 409 ordering fix;
drawer thread switcher + fireTrail/outcome/blocked display + redispatch button.
Closes agent priorities 1, 3(partial), 4, 6, 8.

### P2 — context + routing
`AssignAgentAction` gains optional `sourceId`/`branch`/`workspaceSubpath`/
`worktree: 'auto'|'none'` (reuse `resolveIssueWorkspace`/auto-worktree). New
`assign_capability` action + agent capability declaration; router resolves agent by
capability instead of label-grants. Handoff artifact seeding. Closes 2, 5.

### P3 — expressiveness + tooling
OR-group conditions; predicates (assignee empty/equals, has artifact, last run X);
full-chain simulator (extend `launchPreview` in `get-issue.use-case.ts`); rule
versioning + audit journal. Closes 7, 9.

## File zones (parallel, disjoint)

- **Seams (owner: lead)**: `packages/contracts/src/{issues,boards,board-guards,issue-dispatch,index}.ts`,
  `domain/issue/{issue,issue-fire.port,guard,dispatch-decision,issue-reconciler.port,board}.ts`.
- **Agent A — persistence**: `infra/org-sqlite/schema/issues.ts`,
  `infra/org-sqlite/org-sql-migrations.ts`, `infra/issues/issue-repository.adapter.ts`.
- **Agent B — engine**: `application/issues/*` (reconcile/redispatch use-cases,
  update-issue fix, fire-issue outcomes, dispatch guards), `infra/issues/issue-reconciler.adapter.ts`
  + its module, `application/issues/issue.use-case.module.ts`, `api/api.module.ts`,
  `api/rest/issue-dispatch.controller.ts`.
- **Agent C — webui**: `apps/webui/src/features/manage-issues/**`,
  `apps/webui/src/shared/api/issues.ts`, thread switcher in issue drawer.

## Gates

Per agent: `tsc --noEmit` + `biome check` on its zone, boot verification on its own
port with its own temp `DEV_HARNEYSYS_HOME` (DI correctness only provable at boot).
Tests: only critical pure-logic specs (`decideDispatch`, `evaluateGuards`,
backoff) — 5–8 total, no e2e/HTTP. Final: one whole-branch review, one fix pass.
Live verification prompt delivered for the agent-facing behavior change.