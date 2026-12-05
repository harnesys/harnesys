# Plan: worktree race, tools-only agents, my_inbox permission, event payload schemas

Status: plan only, no code changed. Branch `main`.

Work order: Part 1 → Part 3 → Part 4 → Part 2 (Part 2 is the largest and touches skills).
Gates after each part: `biome check .`, `tsc --noEmit`, `bun test`, boot check after any DI edit.

## 0. Decisions baked into this plan

| # | Decision | Default | Alternative |
|---|---|---|---|
| D1 | Carrier for "worktree became ready" | In-process event port + existing 30s reconcile sweep as fallback | Persistent outbox table |
| D2 | `agents_update.tools` and packs | Adds packs for the new tool names, never removes a pack | Packs become exactly the packs of the new tool list |
| D3 | Name of the agent-facing tool catalog | `tools_catalog` (replaces `packs_tools`) | Keep the name `packs_tools` |
| D4 | Payload schema for add-on events | Platform events only; add-on field deferred | Add `payloadSchema` to the add-on `event` descriptor now |
| D5 | Tool group labels in the run prompt ("Capabilities available in this model call:", grouped by `tool.group`) | Unchanged: a display label, not configuration | Remove grouping |

D1 rationale: the worktree row (`repository_worktrees.state`) is already the durable record. An outbox would add a table and a relay for a wake-up whose truth lives elsewhere.

---

## 1. Worktree race: `worktree <id> is not ready`

### 1.1 Cause (verified)

1. `update-issue-status.use-case.ts:154` calls `applyResolvedFire`, which dispatches at `:281`. Auto-create runs later, at `:171-182`, fire-and-forget (`auto-create-issue-worktree.ts:52`). So the first dispatch sees no worktree row and resolves plan `checkout` or `blocked`: it fires on the shared checkout or emits "issue needs a worktree".
2. Auto-create reserves a `creating` row (`create-repository-worktree.use-case.ts:94`, `:101-121`).
3. The `issue` event at `:166` wakes the reconciler (`issue-reconciler.adapter.ts:37-40`). `resolveIssueWorkspace` (`issue-dispatch-support.ts:69-77`) takes the `creating` row because `pickReusableWorktree` accepts `creating` (`issue-worktree-binding.ts:36`).
4. `assertWorktree` (`resolve-run-environment.ts:114-116`) rejects anything but `ready`. The run fails with `worktree <id> is not ready`, and `FAILED_RETRY_MS` (`dispatch-decision.ts:10-19`) retries after 2 minutes.

Two owners of "usable worktree" exist today: `pickReusableWorktree` (accepts `creating`) and `assertWorktree` (`ready` only). The fix makes `ready` the only rule and removes the ordering dependence.

### 1.2 Reserve the row before the first dispatch

- `create-repository-worktree.use-case.ts:56-99`: split `execute` into two public methods.
  - `reserve(input): Promise<RepositoryWorktree>` = lines 57-94 (validations, `existingOp` check, `reserveCreating`).
  - `provision(input, creating): Promise<PublicWorktree>` = lines 95-98 (`createLocal` or `dispatchRemoteCreate`). `createLocal` re-reads the materialization instead of taking it from `reserve`.
  - `execute` = `await provision(input, await reserve(input))`. REST callers keep their behavior.
- `create-issue-worktree.use-case.ts`: add `start(request)` returning `{ reserved: RepositoryWorktree; settled: Promise<RepositoryWorktree> }`.
  - Lines 42-66 (worktree already exists for the issue or branch) → `reserved` is the existing row, `settled` is an already-resolved promise.
  - Otherwise `reserved = await createWorktree.reserve(...)`, `settled = createWorktree.provision(...)` followed by the `findById` at lines 98-102.
  - `execute` = `(await this.start(request)).settled`.
- `auto-create-issue-worktree.ts`: add a fourth parameter `enteredStatusKey: string`; use it in `shouldAutoCreateWorktree` (`:43-49`) instead of `issue.statusKey`. Await `start`, then keep the existing `.catch` (`:54-63`) on `settled`. Deps type becomes `Pick<CreateIssueWorktreeUseCase, 'start'>`.
- `update-issue-status.use-case.ts`: move the `autoCreateIssueWorktree` call from `:171-182` to just before `:154`, passing `resolved.finalStatusKey`. Delete the old call. The trigger is unchanged (issue hook `worktreeOnStatus` equals the entered status); only the order changes.

Result: when `applyResolvedFire` dispatches, the row exists and is `creating` (remote host) or `ready` (local host, if provisioning finished). The status PATCH still returns before local provisioning completes.

### 1.3 One rule for a runnable worktree: `ready`

- `issue-worktree-binding.ts`: replace `pickReusableWorktree` (`:35-37`) with two named rules.
  - `pickRunnableWorktree(rows)`: `state === 'ready'` only. Used by dispatch and by thread workspace resolution.
  - `pickReservedWorktree(rows)`: `ready` or `creating`. Used only for create idempotency (`create-issue-worktree.use-case.ts:44` and `:64`).
  - `observeWorktreeBinding` (`:29`): accept `ready` only. Delete the `creating` branches at `:84-92` and `:125`.
- `domain/issue/issue-worktree-binding.ts:1`: add `'pending'` to `IssueWorkspacePlan`.
- `issue-dispatch-support.ts:69-77`: an active row in `creating` → `{ plan: 'pending', sourceId, branch, worktree: active }`. A `ready` row → `worktree` as today. Use `pickRunnableWorktree` at `:75`.
- `send-thread-workspace.ts:40-48`: use `pickRunnableWorktree([worktree])`. A manual message sent while the worktree is `creating` runs on the source checkout instead of failing.
- `assertWorktree` (`resolve-run-environment.ts:114-116`) stays as the last check.
- Not touched: `get-issue.use-case.ts:118`, `issue-mappers.ts:82`, `update-issue.use-case.ts:241-243`, `decide-worktree-field-patch.ts:14`. These are owner read models that legitimately show a `creating` worktree.

### 1.4 `pending` dispatch: no reservation, no run, no notification

- `dispatch-issue-execution.ts`:
  - `IssueDispatchEvaluation` (`:83-94`): add `{ kind: 'pending'; worktreeId: string }`.
  - `evaluateIssueDispatch`: return `pending` right after the `blocked` check (`:110-115`), before `resolveObservation` (`:116`).
  - `DispatchIssueExecutionResult` (`:62-65`): add `{ kind: 'pending' }`. `dispatchIssueExecution` returns it in the `:168` block.
  - `previewIssueDispatch` (`:151-162`): `pending` → `'waiting'` (value already exists in `IssueDispatchPreviewSchema`, `packages/contracts/src/boards.ts:248`).
- `nudge-issue.outcome.ts:41-47`: `pending` → `{ outcome: 'waiting', retryAt: null, message: 'the worktree for this issue is being created; the run starts when it is ready — do not nudge again' }`. `'waiting'` already exists in `IssueNudgeOutcomeSchema` (`packages/contracts/src/issues.ts:102`).
- `update-issue-status.use-case.ts:322`: `dispatch.kind !== 'dispatched'` already covers `pending`, so the status is persisted.
- `reconcile-issue.use-case.ts:231-245`: `pending` matches neither branch. No fire trail entry and no `retryAt`, which is the intended result.
- `update-issue.use-case.ts:168-191` ignores the result. No change.

### 1.5 Wake-up when the worktree settles

- New port `apps/server/src/app/domain/source/worktree-events.port.ts`, modeled on `materialization-events.port.ts:1-12`:
  ```ts
  export interface WorktreeSettledEvent {
    orgId: string; worktreeId: string; sourceId: string; branch: string;
    issueId: string | null; state: 'ready' | 'failed'; lastErrorCode: string | null;
  }
  export abstract class WorktreeEventsPort { subscribe(listener); emit(event); }
  ```
- New adapter `infra/source/worktree-events.adapter.ts` = `materialization-events.adapter.ts:8-28` with the new types. Register it in `source.module.ts:25-46` (providers and exports).
- New helper `application/source/settle-worktree.ts`: `settleWorktree({ worktrees, worktreeEvents }, event, patch, now)` calls `worktrees.setState` and then emits. One owner for the pair "write state, wake issues".
- Emit sites. Each writes first, then emits; no transaction wraps these writes.
  1. `create-repository-worktree.use-case.ts:200-214`: replace the `upsert` with `settleWorktree` (`state: 'ready'`, `baseCommit`), then `findById` for the response. `createdAt` now stays the reservation time.
  2. Same file `:145-149` (HOST_OFFLINE), `:220-224`, `:228-232`, `:235-239`: emit `failed` with the error code. Line 189 removes the row; no event there, the rejection path already notifies.
  3. `fleet-worker.source-frames.ts:101-107` (`ready`) and `:110-115` (`failed`, including the `removing → ready` branch). Add a `worktreeEvents` parameter at `:82-87` and pass it at `fleet-worker.ws.ts:171`, the same way `materializationEvents` is passed at `:166`.
  4. `recover-stale-worktrees.ts:39-44`: adopt → `ready`, fail → `failed`. Add `worktreeEvents` to `RecoverStaleWorktreesDeps`; pass it at `org-runtime.ts:91-97`; add `worktreeEvents?: WorktreeEventsPort` to `OrgRuntimeDeps` (`org-runtime.types.ts:159`, next to `worktrees`) and supply it in `local-executor.adapter.ts` next to `issueEvents` (`:256`).
- Subscriber: `IssueReconcilerAdapter` (`infra/issues/issue-reconciler.adapter.ts`).
  - Inject `WorktreeEventsPort`. Subscribe in `onModuleInit` (`:33-51`), unsubscribe in `onModuleDestroy` (`:53-58`).
  - Target issues = open issues on `(sourceId, branch)` from `this.issues.listByOrg(orgId)`, with the same branch normalization as `pickCheckoutSibling` (`issue-dispatch-support.ts:133-140`), plus `event.issueId` when set.
  - `failed` on an issue-bound worktree → emit `rule-notification` with `worktreeAutoCreateFailedText(event.branch, event.lastErrorCode ?? 'WORKTREE_FAILED')` (`issue-dispatch-support.ts:153`).
  - Then `reconcileIssue(orgId, issueId)` for each target. The `inFlight` guard (`:60-76`) and the execution reservation keep a double wake from starting two runs.
- Durability: the event is a hint, the row is the truth. A wake lost to a restart is covered by the existing sweep (`issue-reconciler.adapter.ts:34`, every 30s) and by `recoverStaleWorktrees` at org open, which now emits too. No timer is added. `FAILED_RETRY_MS` and `BUSY_RETRY_MS` stay for the `failed` and `thread-busy` outcomes.

### 1.6 Tests

No existing spec encodes `creating` reuse in dispatch (checked: `issue-dispatch-support.spec.ts`, `dispatch-issue-execution.spec.ts`). `resolve-run-environment.spec.ts:160` asserts the `creating` rejection and stays valid. A spec that breaks because of this change is deleted and reported, not adjusted. No new specs until hand-test.

---

## 2. Agents operate on tool names only

### 2.1 Current state

- Agent inputs carry packs: `agents_create.packs` / `capabilities` (`create-agents-tools.ts:188-196`), `agents_create_subagent.packs` (`:262-266`), `org_team_bootstrap` exposes the whole `TeamBootstrapBodySchema` including `agents[].packs` (`create-org-team-tools.ts:13`, `packages/contracts/src/team-bootstrap.ts:67`).
- `packs_tools` (`packs/agents/packs-tools-tool.ts`) lists tools per pack with pack availability states.
- Agent outputs carry packs: `agents_list` rows (`create-agents-tools.ts:60-72`), create results (`org-agents-catalog.port.ts:134-152`, `ports/agents-catalog.ts:81-82`).
- Tool → pack inference exists only on the create path (`agent-create-input.ts:181-229`). `agents_update` validates against the target's enabled packs instead (`create-agent-update-tool.ts:49-89`). `org_team_bootstrap` stores `packs` with `capabilitiesExplicit: true` without checking `tools` (`bootstrap-org-team.agents.plan.ts:98`, `:125-129`), so bootstrap agents can list tools their packs do not provide.
- Three private tool → pack mappings exist: `indexInventory` (`agent-create-input.ts:156-179`), `mapToolPacks` (`capability-set.ts:452-462`), `packsForTools` (`plugins/bind-agents.ts:118-132`).

### 2.2 Target

- Agents give exact tool names. The server resolves names to packs at the agent seams.
- Stored form is unchanged: `config.toolsJson`, `config.capabilitiesJson`, `capabilitiesExplicit: true`.
- Owner surfaces are unchanged: webui, REST `CreateAgentBody`/`UpdateAgentBody`, `CreateAgentUseCase` (`create-agent.use-case.ts:93-99`, `:251-315`), `UpdateAgentUseCase`, `agentPackDeclarations`, `DEFAULT_PACKS`, mode presets, `OWNER_CONFIG_KEYS` (`org-agent-patch.ts:10-23`), `OWNER_ONLY_INPUT_KEYS` (`agent-update-collect.ts:60-70`).
- No pack vocabulary and no "owner-disabled" wording in anything an agent reads.

### 2.3 Step A: one resolver (packages/harnesys)

- New `packages/harnesys/src/application/tools-to-packs.ts`, exported from the package root:
  ```ts
  export interface ToolPackIndex { owners: Map<string, string[]>; known: Set<string> }
  export function indexToolPacks(entries: Iterable<{ pack: string; tools: readonly string[] }>, hostTools?: Iterable<string>): ToolPackIndex
  export function packsForTools(tools: readonly string[], index: ToolPackIndex):
    { packs: Record<string, true>; unverified: string[] } | { error: string }
  ```
  - A tool provided by several packs resolves to the first owner in inventory order. This is the rule the runtime already applies in `mapToolPacks` (`capability-set.ts:452-462`).
  - A tool no pack provides and that is not a host or core service tool → `{ error }` with the nearest names (`nearestToolNames`, as `agent-create-input.ts:100-108` does today).
  - `plugins/bind-agents.ts:118-132` keeps its own function: it indexes plugin manifest data, a different input and owner. Not merged.
- `agent-create-input.ts`: `indexInventory` (`:156-179`) becomes a mapper onto `indexToolPacks`; `resolveCreatePacks` (`:203-229`) calls `packsForTools`. Delete the `packs` input branch (`:215-223`), `selectPackForTool` (`:111-148`) and the `capabilities` alias handling (`:236-247`). Keep `forbiddenPack` (`:189-193`, the subagent nesting ban) and reword its error without the word "pack".
- Reword errors at `:29`, `:100-108`, `:302` to name `tools_catalog` instead of `packs_tools` and to drop "not provided by any wired pack".

### 2.4 Step B: agent tools

- `agents_create`, `agents_create_subagent` (`create-agents-tools.ts:153-266`): delete the `packs` and `capabilities` input properties. Descriptions (`:157-160`, `:171`, `:250-255`; `packs/agents/index.ts:46`, `:51`) drop every pack sentence.
- Create results: delete `packs` and `packsConfig` from `AgentCatalogCreated` (`ports/agents-catalog.ts:81-82`) and from `org-agents-catalog.port.ts:134-152` (`:132-138` becomes dead, delete it).
- `agents_list`: delete `packs` and `packsDisabled` from rows (`create-agents-tools.ts:60-72`) and from the descriptions (`:105`, `packs/agents/index.ts:41`).
- `agents_update.tools` (D2): delete `validateToolReplacement` (`create-agent-update-tool.ts:49-89`) and its call (`:119-129`). Resolve on the server in `OrgAgentsCatalogPort.patch` (`org-agents-catalog.port.ts:165-217`): when `patch.tools` is set, `capabilitiesJson = { ...currentPacks, ...packsForTools(patch.tools, index).packs }` and `capabilitiesExplicit = true`. Current packs come from `agentPackDeclarations(agent.config)` (`domain/agent/agent-pack-config.ts:79-104`); the index comes from `packInventoryOf(this.deps)` (`pack-inventory.ts:311-330`). An unknown tool throws; the error reaches the agent through `runGuard`. Reword the description at `:149-150`. A pack that the agent's owner configured with settings keeps them, because the union starts from the current map.
- `agents_spawn` description (`spawn-agents-tool.ts:72`): replace "its packs map is the exact allowlist of pack tools, plus core service tools (… when its core pack is on …)" with a sentence about the child's `tools` list and its core tools.
- `org_team_bootstrap`:
  - `packages/contracts/src/team-bootstrap.ts`: add `TeamBootstrapToolBodySchema` = `TeamBootstrapBodySchema` with `agents` items lacking `packs`. `create-org-team-tools.ts:13` uses it for the tool input schema. The REST body keeps `packs`.
  - `bootstrap-org-team.agents.plan.ts:125-129`: `capabilitiesJson = { ...(agent.packs ?? preset?.capabilities ?? {}), ...packsForTools(tools, index).packs }`, `capabilitiesExplicit: true` when the map is non-empty or was given. `TeamBootstrapPlanInput` (`bootstrap-org-team.plan.ts`) gets the index; the bootstrap use case builds it from `PackRegistryPort.registrations()` (`domain/capabilities/pack-registry.port.ts:8`), the same source the owner catalog uses (`application/capabilities/org-pack-catalog.ts:5-11`). `tools` at `:98` is unchanged. This closes the bootstrap tools × packs defect through the same rule.
- `tools_catalog` (D3): rewrite `packs/agents/packs-tools-tool.ts` as `tools_catalog`.
  - Input `{ query?: string, detail?: boolean }`. Result `{ tools: string[] }`, or `{ tools: [{ name, description, sideEffect?, operations? }] }` with `detail`.
  - Only names from sources with `availability === 'enabled'`, plus `CORE_SERVICE_TOOLS`. No source, availability or reason fields.
  - Cascade for the rename: `packs/agents/index.ts:34-46`, `packs-tools.spec.ts` (delete and report), `agents-model-input.ts:6`, the error texts in 2.3.
  - `OrgAgentsCatalogPort.packInventory()` stays: it is the server-side data source, not an agent tool.

### 2.5 Step C: runtime texts

- `capability-digest.ts:14-72`: the `<capabilities>` note keeps only causes the agent can act on or must report: `deferred`, `denied-by-permission`, `runtime-unavailable`, `denied-by-universe`. Drop pack entries and owner-side causes (`disabled`, `misconfigured`). Rewrite the note header accordingly. These causes stay in the server log (`create-runtime.ts:130`) and in the owner read model.
- `tool-availability.ts:77-143`: `packAvailabilityReason` and `unavailableToolMessage` lose the words "pack", "owner-disabled", "remove the pack". Owner-side causes read `"<name> is not available for this agent; ask the owner if the task needs it"`. Keep `deferred` and `permission-denied` texts.
- `create-load-tools-tool.ts:19-26`, `:50-52`, `:94-101`, `:112-116`: collapse the `unavailable` buckets into one `unavailable: string[]` of names. Update the description. `capability-runtime-wiring.spec.ts:212` encodes the old shape: delete and report.
- `unavailableSkill` (`tool-availability.ts:150-185`): reword the five messages without "pack". Codes stay.
- Pack tool descriptions that mention packs: `org-admin/shared.ts:7`, `create-org-agent-tools.ts:25`, `create-org-member-tools.ts:72`, `web/search-providers.ts:39`, `:71`, `image/create-image-tools.ts:88`, `issues/create-issue-link-tools.ts:122`. Say "tool" or "this workspace's settings". `org_member_update.capabilities` (`create-org-member-tools.ts:17-20`) is a person's permissions, a different concept: leave it.
- Not changed: fatal strings in `capability-set.ts:202-297` (`pack "x" is not registered by the host`). They abort the run before it starts and are shown to the owner.

### 2.6 Step D: skills and preset instructions

- `apps/server/assets/skills/agent-creator/SKILL.md`: `:25`, `:37`, §3 "Packs and the tools allowlist" (`:53-57`), `:74-77`, `:219-220`. Tools only; `packs` is never an input.
- `harnesys-system/SKILL.md`: `:3`, `:18`, `:57-63`. Replace `references/packs.md` with `references/tools.md`: a tool catalog by group, without value shapes, capability states or the packs map. Update the links at `references/packs.md:9`, `:16`, `:35`, `:47`, `:157`, `:159`.
- `harnesys-system/references/runtime.md:42-46`, `:165`, `:177`; `workspace-ops/SKILL.md:35-43`, `:111`; `issue-ops/SKILL.md:9`, `:213`; `automations/SKILL.md:3`, `:135`; `org-admin/SKILL.md:9`, `:11`, `:15`, `:85`, `:164`, `:173`.
- Preset instructions: `presets/agents/genie/instructions.md:11`, `:24`, `:28-32`; `presets/agents/coder/instructions.md:26-27` (delegate templates pass `tools`, not packs).
- Left alone: `addon-creator/**` (add-on authoring, where tool packs are the contribution model) and `capabilities` in preset `config.json` (owner configuration).
- Docs: `docs/TEAM_COLLABORATION.md:772`, `:781`; `docs/TOOL_CONTRACT_GUIDELINES.md:52`, `:64`.

---

## 3. `my_inbox` asks for permission on every call

### 3.1 Cause (verified)

`my-inbox.ts:24` declares `operations: ['read', 'write']`. Neither name exists in `DEFAULT_PERMISSIONS` (`constants.ts:305-313`), so both resolve to `'ask'` (`permissions.ts:12`, `:26`) and every call parks for approval (`tool-approve.ts:153-181`). The other core tools (`ask_user`, `map`, `wait`) declare no `operations`.

### 3.2 Fix

- `packages/harnesys/src/packs/core/my-inbox.ts`: delete `operations: ['read', 'write']`. Keep `sideEffect: 'write'`: both actions do write the acting agent's own notification state (`deliveredAt`, `readAt`), and the description already says so.
- Nothing else changes. `inbox-tool.adapter.ts:71-75` (`my_inbox needs a run agent scope`) is correct: outside an agent run there is no inbox to read.

Alternative, if owners must be able to restrict the tool: one named operation with an `allow` default in `DEFAULT_PERMISSIONS`. Not recommended: it adds an owner setting nobody asked for.

---

## 4. `automation_events` publishes payload schemas

### 4.1 Current state

- Catalog entries carry `name`, `title?`, `description?`, `source`, `dedup?` (`packages/contracts/src/events-catalog.ts:16-22`, `apps/server/src/app/domain/events/event-catalog.port.ts:5-11`).
- Filters are dot-paths into the payload (`event-subscription.ts:52-72`, `matchFilters` → `readPayloadPath`). The payload shape is invisible to the agent, so filters are guesswork. Example: `platform:issues:changed` has `issueId` and `boardId` at the top level and an `issue` snapshot without `boardId` (`issue-events-bridge.ts:46-53`), so `issue.boardId` never matches.

### 4.2 Fix

- `EventCatalogEntrySchema` (`events-catalog.ts:16-22`) and `EventCatalogEntry` (`event-catalog.port.ts:5-11`): add `payload: z.record(z.string(), z.unknown()).optional()` (a JSON Schema object).
- `event-catalog.adapter.ts:22-34`: set `payload: z.toJSONSchema(definition.payload)`. `HOST_EVENT_CATALOG[].payload` (`host-event-catalog.ts:10-17`) is the single source; nothing is hand-maintained. The tool already uses `z.toJSONSchema` elsewhere (`create-org-team-tools.ts:13`).
- `subscription-tools.ts:18-25`: input `{ name?: string }`. Without `name` the list stays compact. With `name` the matching entry includes `payload`. Description: "payload is the JSON Schema of the event payload; filters are dot-paths into it, e.g. `issue.statusKey`, `change`".
- `automation-admin.adapter.ts:213-215` passes the entry through. The REST `GET …/events` response gains the optional field; the owner UI is unaffected.
- Add-on events: no change under D4. `toAddonEntry` (`event-catalog.adapter.ts:86-103`) emits no `payload`.
- Skills: `automations/SKILL.md:45`, `references/config-fields.md:74`, `workspace-ops/SKILL.md:65`: mention `automation_events { name }` for the payload schema before writing a filter.
- Payload shapes and filter syntax are unchanged.

---

## 5. Not in this plan

| Item | Why |
|---|---|
| Handoff guard (`domain/issue/issue-execution.ts:62-81`) | Intentional: it blocks a new dispatch while the previous agent's worktree has uncommitted or unpushed work, so a new run cannot clobber it |
| `automation_create` side effect after a run stops | Automations exist to wake threads later |
| `my_inbox` from a main run without agent scope | Needs an agent scope; the error is correct |
| Closing step on `budget_exceeded`, unit workload view, `departmentId` in UI, approvals diff viewer, due-date guard, packs value-shape unification | Product decisions |
| Removing the 30s reconcile sweep | Separate decision; Part 1 adds no timer and does not depend on the sweep for the normal path |

## 6. Hand-test on the dev stand

One agent thread per check. No new fixtures, no browser.

1. Worktree, remote or local: set `worktreeOnStatus` on an issue with a branch, move it to that status.
   - Pass: one run starts after the worktree is `ready`; the thread has no `worktree … is not ready` message; the fire trail has no `failed` entry; `nudge` during creation returns `waiting` with the "being created" message.
   - Fail: a run on the shared checkout before the worktree exists; a "needs a worktree" notification; a 2-minute delay.
2. Worktree failure: make the host unreachable before the status change.
   - Pass: one notification `worktree auto-create for branch … failed: <code> — create it manually on the issue`; no run.
3. `my_inbox`: call `my_inbox` with `action: "list"` in any agent run.
   - Pass: items return with no approval prompt. Absent: a permission card.
4. `automation_events`: call with `{ name: "platform:issues:changed" }`.
   - Pass: the entry has `payload` with top-level `issueId`, `boardId`, `change`, `issue`. A subscription filter `{"issue.statusKey": "<key>"}` fires on a status change; `{"issue.boardId": …}` does not.
5. Tools-only: `load_skill("agent-creator")`, then create an agent with `tools: ["read_file", "grep"]`.
   - Pass: the result has `tools` and no `packs` or `packsConfig`; the agent's owner UI shows the `files` pack enabled; `agents_list` rows have no `packs`; `tools_catalog` exists and `packs_tools` returns "tool not found"; `agents_update` with `tools: ["web_search"]` succeeds and the owner UI shows the `web` pack added.
   - Absent: the words "pack", "owner-disabled" in any tool description, tool result or `<capabilities>` note in that thread.
6. `org_team_bootstrap` with an agent whose `tools` include a tool outside its preset.
   - Pass: the created agent can call that tool in a run.

## 7. Paste-ready agent check (live dev stand)

Preconditions set by the owner in the UI before the run: a board status with the hook "create worktree on entering this status" (for example `In Progress`), and a source with a default branch. Then paste this into one agent thread on the dev stand:

```
Run these checks one by one and report each as PASS or FAIL with the tool result excerpt. Do not create commits.

1. my_inbox: call my_inbox with action "list".
   PASS: items return and no approval card appears. FAIL: a permission prompt.

2. automation_events: call automation_events with name "platform:issues:changed".
   PASS: the entry has a "payload" object (JSON Schema) whose properties include issueId, boardId, change, issue.
   Call it again with no input: PASS: entries have name and source and no "payload".

3. tools_catalog: call tools_catalog with query "file".
   PASS: result is { tools: [names] } and contains read_file or write_file.
   Call load_tools with names ["packs_tools"]: PASS: the answer says the tool is unknown or suggests the nearest name tools_catalog; FAIL: a tool named packs_tools loads.

4. agents: call load_skill with "agent-creator", then agents_create with name "tools-only-check", role "checker",
   instructions "You check tool wiring.", tools ["read_file", "grep"].
   PASS: the result has a "tools" field and no "packs" or "packsConfig" field.
   Then agents_list: PASS: no row has "packs" or "packsDisabled".
   Then agents_update with agentId <that id> and tools ["read_file", "grep", "web_search"]:
   PASS if the run is in an org-wide host and the result shows tools containing web_search;
   PASS also if the error says tools can be replaced only on delegates created by you.
   FAIL: an error that mentions "pack", or a result with a "packs" field.

5. worktree wake-up: call issue_create with title "worktree wake-up check", board <board>, sourceId <source>, branch <default branch>.
   Then call issue_move with that issue to the status that has the worktree hook.
   Immediately call issue_nudge on it: PASS: outcome "waiting" and a message that the worktree is being created; FAIL: outcome "failed", or an error text containing "is not ready".
   Call issue_get on it after the run has started: PASS: a run is linked to the issue and it started after the worktree existed.
   FAIL: a notification "issue needs a worktree", or a failed run with "worktree ... is not ready".

6. agent text: in this thread, look at every tool result and system note you received in steps 1 to 5.
   PASS: none of them contains the words "pack", "packs", "owner-disabled" or "not-granted". Report each occurrence with the tool name.

Report a final line: "ALL PASS" or the list of failed checks.
```

Expected owner-side view after step 4: the agent `tools-only-check` in the owner UI shows the `files` pack enabled (and `web` as well if `agents_update` succeeded).
