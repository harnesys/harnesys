# Usage Analytics Audit

Date: 2026-12-08. Status: P0+P1 implemented on 2026-12-08; budget enforcement and project grouping remain.

Scope: the Usage page at `/o/:orgId/settings/usage`, the `/api/orgs/:orgId/usage*` REST surface, and the server-side usage write/read path.

Method: trace every displayed number from SQL to pixel, then check the result against two dev org databases under `~/.harnesys-dev`. Dev data is not production data; the measurements below show the class of error, not a forecast.

## Verdict

The page produces spend numbers, but they are not trustworthy as a billing or management view. Three independent classes of problems:

1. **Wrong totals.** Cache and reasoning tokens are counted twice; `Runs` counts model calls, not runs; table footers do not match the rows above them.
2. **Lost attribution and missing dimensions.** Usage outlives `runs`, so per-member and per-thread attribution disappears; model, thread, and project breakdowns do not exist.
3. **Unclear page.** No KPI summary, no cost chart, no model breakdown, no drill-down, filter traps, and no error state.

## Measurements

Two dev orgs, read-only SQL:

| Org | Usage rows | Distinct `usage.run_id` | Rows with no `runs` row | Input | Cache read | Output | Reasoning | Cost |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `cafdba2c` | 3,709 | 643 | 3,566 (96%) | 241.8M | 213.7M | 3.05M | 1.87M | $13.07 |
| `cff5d246` | 1,577 | 34 | 1,201 (76%) | 127.6M | 114.1M | 1.98M | 1.33M | $2.67 |

What these numbers mean:

- `input_tokens` already includes cache tokens. The runtime derives `promptTokens` from provider `inputTokens` and extracts `cacheReadTokens`/`cacheWriteTokens` from `inputTokenDetails` (`packages/harnesys/src/application/run-engine-events.ts:51-62,86-94`). The pricing code subtracts cached tokens from input before applying the input price (`apps/server/src/app/application/usage/pricing.ts:122-128`). The UI adds the same cache tokens back on top (`apps/webui/src/features/manage-usage/ui/usage-board.tsx:177-182`, `usage-runs-table.tsx:64`, `usage-issues-table.tsx:64`, `usage-chart.tsx:286-295`).
- For `cafdba2c`, the UI's "tokens" sum is 460.4M; billable input + output is 244.9M. The page overstates by 88%. `cff5d246` overstates by 89%.
- Reasoning is a subset of output (1.87M of 3.05M in `cafdba2c`), and the same member/runs/issues sums add it again.
- `Runs` in the grouped report is `count(*)` of usage rows (`apps/server/src/app/infra/usage/usage-report.query.ts:47`), not distinct runs. In `cafdba2c` that is 3,709 calls against 643 runs, about 5.8x.
- Only 33 of 643 usage run ids have a matching `runs` row in `cafdba2c`. The member report joins `runs` at query time (`usage-report.query.ts:84-88`), so most spend falls into `Unattributed`. Dev databases may have been reshaped by thread deletions and resets, but the structural problem is real: usage rows are kept while `runs` rows can be deleted (`apps/server/src/app/infra/runtime/sqlite-thread-truncate.ts:218-242`).
- All `project_id` values are `NULL`; `prepareUsageEvents` hardcodes `project_id: null` (`apps/server/src/app/infra/runtime/prepare-usage-events.ts:92`).

## P0: numbers cannot be trusted

### 1. Token totals double-count cache and reasoning

Evidence: `usage-report.query.ts:29-37` sums `input_tokens` and `cache_*` separately; `usage-board.tsx:177-182` sums all five columns into "Tokens"; `usage-runs-table.tsx:64` and `usage-issues-table.tsx:64` add cache but not reasoning; `usage-chart.tsx:286-295` stacks all five series in one stack. `usage-runs-table.tsx:48` and `usage-issues-table.tsx:41` use a different formula again (input + output only), so row sums and footer sums disagree even on their own terms.

Impact: every total is inflated; chart area is not a token count; users cannot reconcile rows with footers.

Fix: the API should return a single `totalTokens = inputTokens + outputTokens` and separate `cachedInputTokens`; the UI should never add token columns itself. Plot uncached input, cache read, cache write, and output as additive series; show reasoning as a marked subset of output, not as another stack layer.

### 2. `Runs` counts model calls

Evidence: `usage-report.query.ts:47` uses `count(*)`; the column header says `Runs` (`usage-table.tsx:56`). The member report uses `count(distinct run_id)` (`usage-report.query.ts:101`), and the runs report uses distinct run ids (`usage-runs.report.ts:65-71`).

Impact: three screens show three different meanings of "run". Grouped pages inflate the count by roughly the number of model calls per run.

Fix: expose both `calls` and `runs`; label them. Totals across group rows must not sum distinct runs; compute the range total separately.

### 3. Table footers total the whole range, rows are limited

Evidence: runs/issues rows are limited to 50 (`use-usage.ts:15,54-65`); totals are computed over the full range (`usage-runs.report.ts:65-76`, `usage-issues.report.ts:60-82`). The UI shows the full-range totals directly under 50 visible rows (`usage-runs-table.tsx:42-56`, `usage-issues-table.tsx:35-49`) without a "showing top 50" label.

Impact: clients read the footer as the sum of visible rows and see a mismatch.

Fix: return `rowsTotal`, `rowsReturned`, and `totals` with an explicit scope; render "Top 50 of N, totals for the whole range" or totals for returned rows only. Add pagination or "load more".

### 4. Price changes do not reprice history, but the UI says they do

Evidence: `set-price-override.use-case.ts` writes only `price_overrides`; cost is computed once at ingestion (`prepare-usage-events.ts:58-67,73-110`). The model page says the manual price "applies to this model in all spend calculations" (`apps/webui/src/features/manage-model/ui/model-price-override.tsx:130-133`).

Impact: a client sets a price to fix an unpriced run and sees no change; the copy is false. Unpriced historical rows stay unpriced forever.

Fix: either add an explicit "Recalculate costs" action with preview/apply, or correct the copy to "applies to future usage". Prefer the action, because unpriced rows otherwise have no remedy.

### 5. Attribution is lost when `runs` rows disappear

Evidence: `byMember` left-joins `runs` (`usage-report.query.ts:84-88`); `usage` stores no thread, project, or starter user (`apps/server/src/app/infra/org-sqlite/schema/usage.ts:3-20`); thread truncation deletes emptied runs (`sqlite-thread-truncate.ts:218-242`). Dev orgs show 96% and 76% of usage rows without a `runs` row.

Impact: "Usage by member" collapses into `Unattributed`; per-thread and per-project analysis is impossible; spend from deleted work remains in totals with no detail.

Fix: record `thread_id`, `project_id`, `user_id` (starter), and the run's `agent_id` on the usage row at write time. Decide explicitly whether deleted-thread spend stays in totals; if yes, keep the attribution and state it in the UI.

### 6. Retried appends can duplicate usage rows

Evidence: `writeRunOp` calls `prepare` (which inserts usage) before `findClientEvents` and sequence dedupe (`apps/server/src/app/infra/runtime/run-events-group-write.ts:95-110`). `prepareUsageEvents` inserts a new random-id row per event (`prepare-usage-events.ts:73-110`). There is no unique idempotency key on `usage`.

Impact: a retried append with the same client event id or sequence can record the same model call twice. Not observed in the two dev databases, but the ordering makes it possible.

Fix: dedupe the event batch before recording usage, and add a unique idempotency key derived from `(org_id, run_id, event identity)`.

### 7. A failed report looks like an empty range

Evidence: `use-usage.ts:106` exposes only `isLoading`; `usage-board.tsx:33-44` renders "No usage in this range" when `report` is undefined. Any API failure, 400, or 500 becomes an empty state.

Impact: clients cannot distinguish "no usage" from "the report broke", and lose all filters because the early return skips the chart and filter UI.

Fix: add `isError`/`error` handling with a retry button; keep the page header and filters visible in empty and error states.

### 8. Selecting a single agent blanks the chart, and a zero-result filter traps the page

Evidence: per-agent queries are enabled only when `agents.length >= 2` (`use-usage.ts:66-74`); the chart uses `perAgentRows` when exactly one agent is selected (`usage-chart.tsx:227`). A fresh single selection therefore has no data. The agent filter is rendered inside `UsageChart` (`usage-board.tsx:49-59`), after the early return at `33-44`; if the selected agent has no usage in range, the filter disappears and cannot be cleared.

Impact: an empty chart with a populated table, or a dead-end empty page.

Fix: use the main `rows` for a single selection; reserve per-agent queries for comparison of two or more. Move filters above the early return and keep them mounted.

### 9. Runs and issues ignore the agent filter

Evidence: the report sends `agents` (`use-usage.ts:27-31`); runs and issues do not (`use-usage.ts:54-65`); the API has no `agents` parameter for those endpoints (`apps/server/src/app/api/rest/usage.controller.ts:50-74`, `packages/contracts/src/usage.ts:11-16,94-99`).

Impact: the chart says "Agent A" while the runs and issues sections still show the whole org. Numbers appear inconsistent.

Fix: pass the selected agents and models to runs/issues; apply the same filters server-side.

## P1: incomplete or misleading analysis

### 10. Provider-reported cost is dropped by the core runtime

Evidence: `pricing.ts:139-141,173` supports `providerReportedCostUsd`, but `ModelUsage` has no cost field (`packages/harnesys/src/ports/model-usage.ts:1-12`) and `normalizeModelUsage` copies no cost (`run-engine-events.ts:46-102`). The dev databases contain zero `pricing_source = 'provider'` rows.

Impact: providers that report the actual charge (gateways, aggregators) are ignored; cost falls back to catalog or becomes unpriced.

Fix: carry `costUsd`/`providerCostUsd` through the usage event and prefer it over catalog pricing; expose `pricingSource` per row.

### 11. Usage timestamp is ingestion time

Evidence: `prepare-usage-events.ts:91` writes `new Date().toISOString()`; the event has no model-call timestamp and no duration.

Impact: delayed or batched appends shift spend between hours and days. Long runs cannot be aligned with wall-clock activity. Duration is not available for any latency analysis.

Fix: carry the provider call's start/end time and duration in the event, store `event_ts` and `duration_ms` on the usage row, and group by `event_ts`.

### 12. Issues report is SQLite-only

Evidence: `usage-issues.report.ts:41` uses `group_concat`, which Postgres does not have; the Postgres integration spec covers reports and runs but not issues (`usage.adapter.postgres.integration.spec.ts`).

Impact: `/usage/issues` fails on a Postgres org.

Fix: use `string_agg` on Postgres or a dialect-neutral aggregation; add the endpoint to the Postgres spec.

### 13. DST ranges use one fixed offset

Evidence: `reportRangeOffset` computes the offset at `from` and applies it to the whole range (`apps/server/src/app/infra/persistence/usage/usage-report.helpers.ts:14-19,29-35`).

Impact: a 30/90-day range that crosses a DST boundary mislabels one hour of rows; hourly grouping and day boundaries can be off by one hour.

Fix: group with the dialect's timezone support, or compute per-boundary offsets and split the range.

### 14. Two write paths and a dead port method

Evidence: `UsagePort.record` (`apps/server/src/app/domain/usage/usage-port.ts:172`) has no production caller; the runtime inserts into `usage` with raw Kysely (`prepare-usage-events.ts:73-110`). Pricing, dedupe, and attribution live in different files.

Impact: fixes must be repeated in two places; the port is not the source of truth; architecture rules are violated.

Fix: one application-level recording service behind the port; `prepareUsageEvents` calls it; the port owns pricing, idempotency, and attribution.

### 15. Budgets are only partially enforced

Evidence: `assertDailyBudget` is called only from `send-thread-run.use-case.ts:153`; group-thread and unaddressed branches return before it (`:141-151`); spawned children do not call it. The Usage page presents a `% of budget` column for every agent anyway.

Impact: clients trust a budget that does not block group or spawned runs. A budget can be exceeded without the expected failure.

Fix: enforce the guard at every dispatch path that starts paid work, or label the column as tracking-only. Do not mix both meanings.

### 16. Missing KPI header and cost view

The page starts with a token chart and a table. There is no total cost, total tokens, calls, runs, average cost per call/run, cache hit rate, or unpriced coverage. The only chart plots tokens; cost is only visible inside tables.

Fix: add a KPI row and a cost trend; make cost the primary metric for budget owners.

### 17. No model, thread, or project breakdown

The report groups only by day/hour/minute/agent (`usage.adapter.ts:313-321`). The runs table shows a model per run but never aggregates by model. Threads and projects are not stored on usage rows, so they cannot be grouped even after the UI asks for it.

Impact: clients cannot answer "which model costs the most", "which thread/project burned the budget", or "what did this board consume".

Fix: add `model`, `thread`, `project`, and `issue` groupings after the storage fields exist. Model can be added immediately from `usage.model`/`model_id`.

### 18. No drill-down

Run and issue ids are truncated buttons that copy the id (`usage-runs-table.tsx:68-80`, `usage-issues-table.tsx:68-81`). There is no link to the thread, board issue, or run journal. A client cannot go from "this cost $3" to "what happened".

Fix: link runs to their thread/run, issues to the board issue, and show the thread title/agent names.

### 19. No custom range, timezone label, refresh, or export

The only range control is 1/7/30/90 days (`usage-filters.ts:11-12`); the selected timezone is never shown; there is no refresh and no CSV export. The page also sits only under Settings, so clients may not find it (`settings-nav.ts:116-120`).

Fix: custom from/to with the org timezone shown, click refresh (no polling), CSV export, and a discoverable entry point.

### 20. Tables clip and truncation is silent

Evidence: wrappers use `overflow-hidden` (`usage-table.tsx:44`, `usage-runs-table.tsx:24`, `usage-issues-table.tsx:17`), so columns are clipped on narrow screens. The 50-row limit is not stated.

Fix: `overflow-x-auto`, sticky first column, and an explicit "showing N of M" line.

### 21. Comparison mode is mislabeled and misleading

Evidence: the title is hardcoded `Tokens by day, per agent` (`usage-chart.tsx:233`) even when grouping by hour; all agents are stacked in one `stackId` (`:286-295`), so the total height is the sum of agents, not a comparison.

Fix: line chart for agent comparison, title from the active grouping, agent names in the legend.

### 22. `zeroPriced` and `images` are stored but never surfaced

`zeroPriced` is computed in SQL (`usage-report.query.ts:42-46`) and returned by the contract, but no UI reads it; `images` is stored on the row (`usage.ts:17`) but no report selects it. Confirmed-free models look identical to missing prices in the table.

Fix: show "free" and "unpriced" as separate badges/coverage lines; expose image counts where non-zero.

### 23. Contract drift and validation

`UsageGroupBy` in the domain is `'day' | 'agent'` (`usage-port.ts:79`), the adapter accepts hour/minute (`usage.adapter.ts:313-321`), and the contract accepts any string (`packages/contracts/src/usage.ts:4`). Dates are not validated; an invalid `from` returns an empty or partial report instead of a 400.

Fix: one exported enum, validated dates, and a typed range echo in the response.

### 24. Member names are resolved with N+1 queries

`memberNames` loops memberships and calls `findById` per member (`usage.adapter.ts:49-58`). Large orgs pay one query per member on every report.

Fix: batch user lookup by ids.

## Target state

### Page

1. Header: org, exact range and timezone, custom date picker, refresh, export.
2. KPI row: cost, total tokens, calls, runs, average cost per call/run, cache hit rate, unpriced and free coverage.
3. Cost and tokens over time: additive series only; cost line; correct cache and reasoning semantics.
4. Breakdown tabs: Agent, Model, Member, Issue, Project/Thread (as data becomes available). Columns: cost, tokens, calls, runs, cache share, average cost, budget %.
5. Pricing coverage: unpriced calls/models, source breakdown (provider/catalog/manual), link to price override, recalculate action.
6. Runs: filters follow the page, pagination, "top N of M", links to thread/run, pricing source.
7. Budgets: dedicated table with daily budget, today's spend, percentage, status, and a clear statement of what is enforced.
8. Empty, loading, and error states all keep the filters visible.

### Data

Add to `usage`: `thread_id`, `project_id`, `user_id`, `event_ts`, `duration_ms`, `provider`, `request_kind` (chat/compaction/memory/spawn), `provider_cost_usd`, unit prices at record time, and `idempotency_key`. Keep `run_id` for compatibility but do not use it as the only attribution key.

### API

- `GET /usage`: return `range`, totals with `totalTokens`, `cachedInputTokens`, `calls`, `runs`, `unpricedCalls`, `zeroPricedCalls`, `pricingCoverage`; accept `groupBy=model|thread|project|issue` and `agents`, `models`.
- `GET /usage/runs` and `/usage/issues`: accept the same filters; return `rowsReturned`, `rowsTotal`, and totals scoped explicitly.
- Add `POST /usage/reprice` with preview and apply.
- Add `GET /usage/export.csv`.
- Validate `groupBy`, `from`, `to`, and limits at the schema boundary.

## Plan

### Phase 0: truthful numbers, no redesign

1. Single usage write path with idempotency; dedupe before recording.
2. Store thread, project, starter user, event time, request kind, and unit prices.
3. Add `totalTokens`, `cachedInputTokens`, `calls`, and distinct `runs` to the contract and SQL.
4. Fix token sums in member/runs/issues and chart stacking.
5. Keep filters mounted in empty/error states; add an error state.
6. Use main rows for a single-agent selection.
7. Pass agent filters to runs/issues.
8. Fix Postgres issues SQL and DST grouping.
9. Reprice or correct the manual-price copy.
10. Label totals with their scope and add "top N of M".

Acceptance: every displayed total equals the sum of the rows it claims to cover; `Runs` is distinct; a single agent renders; a failed request is not an empty range; the agent filter changes all sections; the Postgres issues endpoint passes its integration spec.

### Phase 1: clarity

1. KPI header and cost trend.
2. Model breakdown.
3. Drill-down links.
4. Custom range, timezone label, refresh, CSV export.
5. Responsive tables and truncation labels.
6. Pricing coverage panel and links.
7. Agent comparison as lines with names.

### Phase 2: budgets and dimensions

1. Enforce budgets on every paid dispatch path or label them tracking-only.
2. Budget overview with today's spend and status.
3. Thread/project/board breakdowns once stored.
4. Alerts and projected spend, if the product wants them.

## Decisions needed

1. Should spend from deleted threads remain in totals? Recommended: yes, with stored attribution and a visible note.
2. Should a manual price change reprice history? Recommended: explicit recalculate action, not silent.
3. Should budgets block group and spawned runs? Recommended: yes, at the dispatch layer, or clearly mark them as tracking-only.
4. Which dimension is the first-class citizen after model: thread, project, or board issue?
5. Is Postgres a supported production target? If yes, the issues endpoint needs the fix and a test; if not, remove the dead path.
6. Should Usage move out of Settings into a top-level nav entry?

## Implementation status (2026-12-08)

Implemented in the P0+P1 pass:

- Token totals now use `totalTokens = inputTokens + outputTokens`; cache and reasoning are marked as subsets, not added twice. The member, runs, issues, and chart totals share one formula.
- Grouped rows expose distinct `runs` and `calls`; run/issue tables show "showing N of M" and state the scope of the footer totals.
- Runs and issues accept the agent and model filters; empty and error states keep the toolbar mounted; a single-agent selection no longer blanks the chart.
- Usage rows now record `thread_id`, `user_id`, `duration_ms`, `request_kind`, provider cost, unit prices, and an idempotency key. Migrations: SQLite `migrateUsageTable`, Postgres `0062_usage_analytics`.
- Report supports `model` and `thread` groupings, a `byModel` breakdown, pricing coverage, and a range echo.
- The page has KPI cards, a token/cost trend, Agent/Model/Member/Thread/Issue breakdowns, a pricing coverage panel with preview/apply recalculation, custom date range, refresh, CSV export, and horizontal table scrolling.
- The Thread breakdown states that attribution is stored at write time, so spend from deleted threads stays in totals.
- Manual price recalculation applies current catalog/manual prices to historical rows; provider-priced rows are skipped.
- Provider-reported cost is carried through the runtime usage event and preferred over catalog pricing.
- DST-aware SQLite grouping and Postgres `string_agg` replace the fixed-offset and SQLite-only SQL.
- The runtime stores the approximated model-call start time from `durationMs`; missing duration falls back to ingestion time.

Deviations and remaining work:

- Budget enforcement is still limited to `SendThreadRunUseCase`; the page now says that budgets are tracked and enforcement applies to direct agent messages. Phase 2 still needs a decision on blocking group/spawned/scheduled runs.
- Project grouping is not shown: `project_id` has no server-side source; thread grouping is the available attribution. `project_id` remains `NULL`.
- The old per-agent comparison chart is replaced by the Agents breakdown table. Selecting multiple agents filters every section but the trend chart shows the aggregate.
- Member names are still resolved with one lookup per membership (N+1); acceptable for current org sizes, not for large fleets.
- `UsagePort.record` remains a test-facing write seam; the runtime records usage inside the run-event transaction. A single recorder service is still the target state.
- The Postgres issues query is fixed but the Postgres integration suite was skipped locally (no `DATABASE_URL`/`RUN_POSTGRES`).
