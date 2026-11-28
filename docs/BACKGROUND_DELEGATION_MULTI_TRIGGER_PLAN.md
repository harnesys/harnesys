# Background Delegation + Multi-Trigger Threads — Release Plan

Goal: one delegation mode only — background. An agent finishes its turn; child settle reports and triggers wake it with a new run on the same thread (OpenCode model, [anomalyco/opencode#63382](https://github.com/anomalyco/opencode/pull/63382)). Blocking/foreground spawn is deleted everywhere, including the graph DSL. One thread accepts N trigger instances, including several cron schedules. Issues engine is not touched.

Status: implemented on `feat/background-one-mode-multi-trigger` (WP1–WP5 shipped, decisions D1–D3 applied).

## Verified ground truth

- The wake chain already exists: background child settles → `createBackgroundReportFn` enqueues a persisted SQLite message (`origin: 'background-agent'`) → `drainThreadQueueSoon` → new run on the parent thread with full history. Files: `packages/harnesys/src/application/graph-spawn.ts:1070-1124`, `apps/server/src/app/infra/runtime/org-runtime-run-control.ts:273-315`, `apps/server/src/app/infra/runtime/org-runtime-queue.ts:78-129`, `apps/server/src/app/infra/runtime/org-runtime.ts:127-129,190-191`.
- `agents_wait` is an in-memory `Promise.allSettled` inside the tool call; the parent stays `running`, holds the lease and the thread busy-lock. Files: `packages/harnesys/src/packs/agents/run-control-tools.ts:104-133`, `packages/harnesys/src/application/run-engine.ts:95-115,420-425`.
- The thread message queue is persisted (`thread_message_queue`, `apps/server/src/app/infra/org-sqlite/schema/thread-message-queue.ts:15-47`), FIFO, drained on every run completion, on user messages, and on report enqueue.
- N:1 trigger storage is ready: `addon_trigger_instances` has no unique thread constraint (`apps/server/src/app/infra/org-sqlite/org-sql-addons-platform.ts:31-48`). The 1:1 rule is one application guard: `apps/server/src/app/application/addons/triggers/manage-instance.use-case.ts:289-296` + `apps/server/src/app/application/threads/trigger-thread-binding.ts:3-17`.
- Blocking spawn is wired through the whole stack: `executeSpawn` worker pool/barrier/timeout (`graph-spawn.ts:980-1162`), carried-results checkpoint (`graph.ts:1985-1988,2048-2078`), tree-usage aggregation (`graph.ts:2190-2204`), delegated-permission-ask park/resume (`graph.ts:2110-2143`, `graph-spawn.ts:84-90,585-942`), DSL fields `barrier/concurrency/maxConcurrency/timeoutMs/onTimeout` (`graph-spawn.ts:94-104`), validators (`validate.ts:376,480,539,576`, `check.ts:141`), webui graph catalog (`agent-graph-catalog.ts:101-110`), presets (`react-preset.ts:22-27`, researcher/coder/genie configs), `agent-creator` skill.
- Fleet/placed runs (`apps/server/src/app/infra/fleet-hub/work-executor*.ts`) have NO `backgroundReport`, NO `runControl`, and a per-run engine that aborts background children when the parent settles (`work-executor.ts:222-230` → `run-engine.ts:258`). Background delegation cannot work there without new cross-node machinery.
- Restart: `recover-orphaned-runs.ts:78-122` fails every non-terminal child of a requeued/superseded parent with no report; the background registry is memory-only; there is no startup queue sweep; respawned children hit a PK conflict on the existing failed child row (`run-engine.ts:303-327` create swallows the error, row stays `failed`).

## Decisions (approve with the plan)

### D1 — One mode: background only, blocking deleted everywhere

User decision: do not maintain two variants. `agents_spawn` and the `control:spawn` DSL node always start background children. Deleted: blocking worker pool in spawn, `barrier/concurrency/maxConcurrency/timeoutMs/onTimeout` on spawn nodes, carried-results checkpoint, spawn tree-usage aggregation, `SpawnCall.background` / `QueuedSpawnCall.background` flags (everything is background), `agents_wait` and its whole await chain, and the delegated-permission-ask machinery (D2).

Old custom graphs in prod DBs may carry the removed spawn-node fields. Compile/validate must not fail on them: strip deprecated fields during graph normalization and emit a visible diagnostic (existing `printPackDiagnostics` pattern), never a silent ignore and never a run-start rejection. Webui catalog, validators, presets and `agent-creator` docs updated in the same diff.

### D2 — Delegated permission ask removed; children require upfront grants

With no blocking path there is no parent park for a child's permission ask. `DelegatedPermissionAsk`, `DelegatedAskResume`, `childResume` plumbing, the graph delegated park branch, delegated interrupt metadata and its approval-resume handling are deleted; a child hitting an `ask` gate settles with the existing `delegated_ask`/`sandbox_blocked` error result and reports it. Per-call `permissions` grants are the only pre-approval path (already taught by the tool description). Explicit downgrade, approved by the one-mode decision; preset instructions and skills updated to teach grants.

### D3 — Spawn is gated on placed/fleet runs with an actionable error

Background requires report wiring; the placed stack has none and its per-run engine kills children at parent settle. With one mode, spawn on a placed run is denied at the tool seam (`agents_spawn` returns an actionable error: delegation is available in thread runs; this run is placed on a worker) and at the DSL seam (`prepareSpawn` throws `spawn_unavailable_placed`). Explicit downgrade for fleet users; wiring reports/run-control/engine-lifetime across fleet nodes is follow-up work, not this release. Approve explicitly.

## Non-goals

- Issues engine, board rules, reconciler: untouched.
- Fleet background wiring (cross-node report routing, durable child handles): follow-up.
- Persisted background registry: not built. Restart honesty = reports + respawn fixes (WP2).
- `wait` tool, signals, `control:map`, `agents_handoff`: untouched. Map workers share `childJournal` and `runOneChild`-style state — do not delete those.
- Queue mark-before-send ordering: unchanged (narrow pre-existing crash window; at-least-once would risk duplicate user-message runs). Documented limitation.
- Legacy §14.1 zones: untouched.

## WP1 — One-mode spawn engine + tool contract

Zone: `packages/harnesys` (+ its specs).

1. `graph-spawn.ts` surgery: `SpawnNodeSpec` becomes `{ type, calls }`; delete `resolveConcurrency/resolveMaxConcurrency/resolveTimeoutMs/resolveOnTimeout`, `SpawnAbort/abortError`, `settleOne`, blocking pool, `ac`/timer, `delegatedAsk`, `childResume` param, `carried`, `SpawnNodeOutcome.results/timedOut`. `executeSpawn` starts every target via `startBackground` and returns handles + denied. `backgroundReport` becomes a required dependency of the background path (no optional-chain silent drop at `:1107`); `prepareSpawn` throws `spawn_unavailable_placed` when report wiring is absent (D3). `runOneChild` stays (shared with map-style child state); its `DelegatedPermissionAsk` throw branch becomes a `delegated_ask` error result; `childResume`/`childInterruptOutput` resume logic deleted.
2. Delegated-ask cascade delete: `DelegatedPermissionAsk`/`DelegatedAskResume` (`domain/errors.ts`, `graph-spawn.ts:84-90`), graph delegated park branch and `childResume` reconstruction (`graph.ts:1989-2011,2110-2143`), `cursor.interrupt.delegated` writes/reads, `PERMISSION_RESUME_SCOPE_SCHEMA` usage in spawn (keep for normal permission asks), approval-resume delegated handling in `apps/server` (coordinate WP2), webui delegated approval rendering (WP4). Grep absence: `delegated`, `DelegatedAsk`, `childResume`.
3. `graph.ts` spawn node: delete `STATE_SPAWN_RESULTS_KEY` checkpoint/carried and `onChildDone` commit chain; keep `STATE_SPAWN_STARTED_KEY` (respawn dedup of `agent.spawned` events); output = denied items + started-background note (existing `appendAssistantNote` at `:2174-2186`); delete tree-usage aggregation (`:2190-2204`); `appendSpawnResultsMessage` only for denied items.
4. Graph normalization: strip deprecated spawn-node fields (`barrier/concurrency/maxConcurrency/timeoutMs/onTimeout`) in compile/validate with a visible diagnostic; update `validate.ts:376,480,539,576` and `check.ts` rules to the new node shape. Old graphs load and run; no prod agent breaks at boot.
5. Tool contract: `spawn-agents-tool.ts` — remove `background` schema property and flag passthrough (`graph-agent-controls.ts:37,68` `QueuedSpawnCall.background` deleted); D3 tool-seam denial when `ctx.runControl` is absent (placed runs); rewrite description: fire-and-forget, settle report wakes the thread, full output via `agents_status spawnId output:true`, grants upfront, placed-run denial; keep budget/closingStep prose verbatim (`docs/AX_AUDIT_2_FIX_PLAN.md:212` verified-good).
6. Delete `agents_wait` cascade: `agentsWaitTool` + `statusPayload` (`run-control-tools.ts:35-42,104-133`), `AGENTS_WAIT_TOOL` (`constants.ts:211`), pack meta entry (`packs/agents/index.ts:58-61`), `RunToolControl.waitBackground` (`ports/tools.ts:54`), `createOrgRunControl.waitBackground` (`org-runtime-run-control.ts:179-182` — shared file, WP1 edits first), `RunEngine.awaitBackgroundByThread` (`run-engine.ts:420-425,442`, `run-engine-types.ts:94`), registry `awaitByThread/awaitAll/pendingCount/waitEntries` (`run-engine.ts:95-115,170-186`, `graph-spawn.ts:166-168`). Update surviving descriptions referencing `agents_wait` (`run-control-tools.ts:156,236`, `packs/agents/index.ts:55`).
7. Public exports cleanup (`packages/harnesys/index.ts:77-79,80`): remove deleted types (`ChildRunner` stays — map uses its own; verify), keep `BackgroundSpawnHandle/Registry/ReportInput`.
8. Specs: delete blocking-semantics tests (`graph-spawn.spec.ts` concurrency/timeout/delegated-resume/partial-fail cases, `graph-spawn-delegated-cycle.spec.ts` whole file, `graph-spawn-background.spec.ts` blocking test + `awaitAll/pendingCount` assertions, `graph-budget.spec.ts` spawn tree-accounting case, `run-control-tools.spec.ts` `waitBackground` fake) — deletions reported. Keep/extend: background settle/report/abort/effects tests, permission-grant caps, budget-exceeded salvage, capability allowlists. Add: old-graph normalization spec (deprecated fields stripped + diagnostic), placed-denial spec (tool error + `spawn_unavailable_placed`).
9. Respawn identity (R3 producer fix): with carried results deleted, a re-executed spawn node regenerates `spawnId` for every call whose persisted id is already in the `STATE_SPAWN_STARTED_KEY` checkpoint — the respawned child is a new attempt with a fresh lifecycle row, `childJournal.create` never hits a stale row, and the old attempt keeps its recovery-failed row + failure report as honest history. First execution keeps tool-assigned ids untouched. No lifecycle-row deletion anywhere. The narrow crash window between background start and the atomic node-completion commit can respawn a child that already settled (at-least-once, documented limitation).

## WP2 — Wake-chain release safety (runtime)

Zone: `apps/server/src/app/infra/runtime` (+ specs). Shared file `org-runtime-run-control.ts`: WP1 edits first, WP2 after.

1. Recovery reports (`recover-orphaned-runs.ts`): EVERY non-terminal child failed by recovery (both superseded and requeued paths) gets a background failure report (`backgroundReportTextOf` + `enqueueThreadMessage`, `origin: BACKGROUND_AGENT_ORIGIN`, `targetAgentIds: [parent agentId]`, deterministic `clientEventId: bg-report:<spawnId>`) + drain. A requeued parent whose spawn node already completed will NOT respawn its children — they are orphans and must report, same as superseded. No row deletion anywhere.
2. Respawn identity lives in WP1.9 (producer-side, `packages/harnesys`). WP2 owns the recovery half only: fail + report, never delete rows. Spec: orphaned children of both recovery paths are `failed` with queued reports; a requeued parent whose spawn node was mid-flight respawns under fresh spawnIds (WP1 spec).
3. Startup queue sweep (`org-runtime.ts` open, after recovery): distinct thread ids with undelivered queue rows → `drainThreadQueueSoon` each. New store helper.
4. Dead-run steering guard (`org-runtime-queue.ts:78-97`): never deliver run-targeted items (`targetRunId !== null`) whose target run is terminal/absent — mark delivered, no dispatch; thread-scoped items drain as before. Spec included.
5. Report text (`org-runtime-run-control.ts:288-315`): one added line — full output via `agents_status` spawnId `output: true`. Keep 4000-char clip; update golden spec strings.
6. Delegated-approval cleanup (with WP1.2): `approval-resume-sweep.ts` / `request-approval-for-park.ts` delegated-metadata branches deleted; normal permission/ask resume untouched (`permission-resume-cycle.spec.ts` non-delegated cases stay).
7. Stop semantics unchanged: user Stop on parent aborts its running background children (`run-engine.ts:406`); per-child `agents_stop` works. Make explicit in tool prose.

## WP3 — N triggers per thread + busy queueing

Zone: `apps/server/src/app/application/addons/triggers`, `infra/addons`, `infra/org-sqlite` (addon DDL), `packages/sdk`, `add-ons/*` (+ specs).

1. Remove 1:1 guard: delete `occupiedTriggerInstanceThreadId` + call (`manage-instance.use-case.ts:289-296`); keep `triggerInstanceThreadId` (`delete-thread.use-case.ts:48-54` is N-safe). No multiplicity schema change.
2. Workspace compatibility (bind time): second instance on the same thread must satisfy `sameWorkspace` (helpers at `manage-instance.use-case.ts:325-338`), else 422 naming the conflicting instance and the rule. Fire-time `applyWorkspace` stays. Specs: same/absent accepted, divergent 422.
3. Busy → queue: dispatch `busy` → `enqueueThreadMessage` (`origin: TRIGGER_HUMAN_ORIGIN`, `targetAgentIds: [target.agentId]`, `mode: target.modeId`, `clientEventId: trigger-fire:<instanceId>:<runKey>`) → outcome `queued`. Pre-script note already in text; `recordFire` dedup prevents scheduler double-fire.
4. Deferred post-scripts: addon-owned table `addon_trigger_deferred_posts (item_id PK, context_json)` in `org-sql-addons-platform.ts` + drizzle schema (idempotent DDL). Delivery seam: drainer deps gain optional `onDelivered(item, runId)`; `org-runtime.ts` wires to `TriggerPostScriptsService.registerDeferred(itemId, runId)` → existing `registerPost` with real runId → delete deferred row.
5. Outcome contract: `'queued'` in `TriggerFireOutcomeCode` (`domain/addons/run-dispatch.ts`), SDK (`packages/sdk/src/addon-context.ts:246`, `protocol/shared.ts:242`). Addon parity: scheduler `tick.ts:85-89` advances `nextRunAt` on `queued`; github `repo-events-streams.ts:333-336`, gmail `gmail-sync.ts:179-184`, telegram-account `feed-worker.ts:165-172` accept `queued` as delivered; webhook `hook-route.ts:200-208` 202 becomes truthful. telegram-bot/groups unchanged.
6. Specs: busy→`queued` + queue row + deferred post delivery; multiplicity + workspace 422; update `propagates dispatch outcome`.

## WP4 — WebUI

Zone: `apps/webui/src`. English only.

1. `section-signals.ts:85-98`: dedupe thread ids (N triggers → one attention count).
2. `trigger-target-field.tsx`: "New dedicated thread" is a choice, not a requirement; picker lists threads regardless of existing triggers; description updated.
3. `agent-graph-catalog.ts:101-110`: spawn node template loses barrier/concurrency fields; description becomes "Children run in background; each reports back into the thread when it settles."
4. Delegated approval card rendering removed (grep `delegated` in webui); normal approval cards untouched. `feed-spawns` child tracking stays (background children already fold on lifecycle terminals).

## WP5 — Prose contracts (same diff as behavior)

- `docs/external-addons/contributions.md:145-146`: N allowed + shared-workspace rule + `queued` semantics.
- `packs/automations/tools.ts:180`, `skills/automations/SKILL.md:20-22`, `skills/workspace-ops/SKILL.md:63,111`: N triggers, shared workspace, fires serialize via thread queue.
- `skills/agent-creator/SKILL.md:17-26,68,80,124,134,152,162,205`: spawn node new shape (no barrier/concurrency/timeout), background-only semantics, grants upfront, no `agents_wait`, no delegated ask.
- Preset configs: spawn nodes in `react-preset.ts:22-27`, researcher/coder/genie `config.json` reduced to `{ type, calls }` (normalization also covers un-migrated prod rows).
- Preset instructions: `genie/instructions.md:21`, `researcher/instructions.md:11`, `coder/instructions.md:28` — children report back as thread messages; pre-approve gates; collect via `agents_status`.
- `skills/harnesys-system/SKILL.md:26,41`, `references/runtime.md:52,76`, `references/packs.md:119`: same contract.
- `add-ons/harnesys.scheduler/addon.json:32` reason + `notes.md`: dedicated thread optional.
- Do NOT touch: `inner-docs/` (gitignored), `tool-aliases.ts:18`, legacy zones.

## Regression ledger

| # | Regression | Fix |
|---|---|---|
| R1 | Fleet/placed runs cannot run background children (no reports, engine kills them) | D3 explicit denial at tool + DSL seams |
| R2 | Restart: children of completed parents die silently | Recovery failure reports (WP2.1) |
| R3 | Restart: respawned child row stays `failed` (swallowed PK conflict) | Fresh respawn spawnId for started calls (WP1.9); recovery fails+reports orphans, never deletes rows (WP2.1) |
| R4 | Crash: queued reports stuck without thread activity | Startup queue sweep (WP2.3) |
| R5 | Stale run-targeted steering delivered as bogus parent run | Dead-run drain guard (WP2.4) |
| R6 | Busy fires lost (webhook cached 202, telegram-bot drop), amplified by N triggers | Busy → queue + `queued` parity (WP3.3-3.5) |
| R7 | Post-scripts lost for queued fires | Deferred post table + delivery hook (WP3.4) |
| R8 | Divergent workspaces fight over thread binding | Bind-time compatibility 422 (WP3.2) |
| R9 | Sidebar attention badge counts one thread N times | Dedupe (WP4.1) |
| R10 | Prose promises blocking results / agents_wait / 1:1 triggers | WP1 descriptions + WP5 |
| R11 | Delegated permission ask gone (all children) | D2 explicit downgrade, grants taught (WP5) |
| R12 | `agents_status`/`agents_stop` descriptions reference deleted `agents_wait` | WP1.6 |
| R13 | Prod custom graphs with removed spawn-node fields fail validation | Normalization strip + visible diagnostic (WP1.4) |
| R14 | Delegated approval UI/resume branches orphaned | Cascade delete (WP1.2, WP2.6, WP4.4) |

Known limitations shipped knowingly: background handles are memory-only (post-restart `agents_status` board empty; events/history remain); respawn is at-least-once — a crash in the narrow window between background start and the atomic node-completion commit can respawn a child that already settled (WP1.9); mark-before-send crash window (pre-existing); one wake run per report, FIFO; a parent parked in `wait` blocks report delivery until its wait resolves (prose teaches "end the turn; reports wake you"); spawn unavailable on placed/fleet runs until fleet wiring lands.

## Execution order and zones

1. Seams first (one commit): `queued` outcome unions (SDK + domain), drainer `onDelivered(item, runId)` signature, deferred-post DDL + drizzle schema, spawn-node normalization shape, report-text hint. Agents code against these, not each other.
2. Parallel subagents, disjoint zones: WP1 (`packages/harnesys`), WP2 (`infra/runtime`), WP3 (`application/addons` + `add-ons` + sdk), WP4+WP5 (webui + assets/docs). Shared `org-runtime-run-control.ts`: WP1 deletes `waitBackground` first, WP2 edits report text after. WP1.9 respawn identity and WP2.1 recovery reports are independent (producer vs recovery) and can land in either order.
3. Gates per zone: `tsc --noEmit`, `biome check`, `bun test`, server boot on private port + temp `DEV_HARNEYSYS_HOME` (DI: deferred-post wiring, drainer hook). Live stand untouched.
4. One whole-branch read-only review, one consolidated fix pass, re-gates.
5. Test budget (8): spawn-forces-background + placed tool denial; `spawn_unavailable_placed` DSL denial; old-graph normalization + diagnostic; recovery fail+report + fresh respawn spawnId; startup sweep + dead-run guard; multiplicity + workspace 422; busy→queued + deferred post delivery; background settle/report/abort (existing spec kept). Deleted tests reported: blocking/delegated/await cases listed in WP1.8.

## Live verification prompts (dev stand)

Prompt A — background wake:
"Create a one-shot delegate with agents_create_subagent (packs: core only), then agents_spawn it with budget {maxSteps: 6} and input 'Reply with exactly the word PONG and nothing else'. Do not call any wait tool. End your turn immediately after the spawn returns. When you are woken again, report the child output."
Pass: spawn result lists the child as started background; the run completes; a `background-report` message appears; a NEW run on the same thread contains `PONG`; `agents_status` spawnId `output: true` returns full output. Fail: `agents_wait` exists anywhere in the tool list/descriptions; parent stays active after spawn; report never arrives; any `background` parameter in the spawn schema.

Prompt B — multi-trigger + busy queue:
"Using automation tools, create two scheduler.cron trigger instances bound to THIS thread (same workspace or none): one every minute 'say TICK', one every minute 'say TOCK'. Confirm both were accepted. Then stop and report how many runs arrived over three minutes."
Pass: second create succeeds; fires arrive as serialized runs (never two active); a busy fire delivers later (server log `trigger fired` outcome `queued`). Fail: 422 'thread already has a trigger'; any fire lost; concurrent active runs.

## Release notes summary

- One delegation mode: background. `agents_spawn` `background` parameter removed; blocking spawn, spawn-node barrier/concurrency/timeout, `agents_wait`, and delegated permission ask deleted. Old graphs normalize with a diagnostic.
- Children report into the thread on settle and wake a new run; full output via `agents_status spawnId output:true`; permission grants upfront only.
- Spawn denied on placed/fleet runs with an actionable error (fleet wiring is follow-up).
- N trigger instances per thread; shared-workspace rule; busy fires queue (`queued` outcome); post-scripts run after the queued run settles.
- Restart: orphaned children of failed parents report into the thread; respawned children get fresh rows; queued messages drain at boot.