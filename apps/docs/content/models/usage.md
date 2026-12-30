---
title: "Usage and costs"
order: 5
description: "How model calls are metered and priced, how the Usage dashboard and CSV export work, and how daily budgets and rate limits are enforced."
---

# Usage and costs

## Token accounting

Every model call made through the server's ledger is written as one row in the organization's `usage` table with:

| Field group | Fields |
| --- | --- |
| Identity | `id`, `ts`, `thread_id`, `agent_id`, `run_id`, `model`, `model_id`, `user_id` |
| Call kind | `kind` (`chat`, `decision`, `embed`, `speech`, `transcription`, `image`), `purpose` (see below), `status` (`ok` or `error`), `duration_ms` |
| Tokens | `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `reasoning_tokens`, `images` |
| Cost | `cost_usd`, `pricing_source`, `provider_cost_usd`, and the price snapshot used (`input_price_per_1m`, `output_price_per_1m`, `cache_read_price_per_1m`, `cache_write_price_per_1m`, `image_price_usd`, `request_price_usd`) |

`measuredCall` records both successful and failed calls (failed calls record `status: "error"` and whatever usage the provider returned before failing). Usage inputs are normalized from many provider field names: `inputTokens`/`promptTokens`/`input_tokens`/`prompt_tokens`/`input`, `outputTokens`/`generatedTokens`/`output_tokens`/`completion_tokens`/`output`, cache read/write fields (including nested `inputTokenDetails`), reasoning fields (including nested `outputTokenDetails`), provider-reported cost keys (`providerCostUsd`, `cost_usd`, `costUSD`, `total_cost`, `cost`), image counts, and request counts. If none of input, output, provider cost, images, or requests is present the call is marked unrecognized and priced at zero with source `none`.

Derived token values:

- `cachedInputTokens = cacheReadTokens + cacheWriteTokens`.
- `uncachedInputTokens = max(inputTokens − cachedInputTokens, 0)`.
- `totalTokens = inputTokens + outputTokens`. `reasoningTokens` is reported separately as a detail of the output; it is not added on top of output tokens.
- Calls with a null `run_id` (embeddings, probes, some memory passes, guards) are included in totals and purpose breakdowns but not in the runs list; guard purposes `guard.*` are excluded from daily budget spend totals.

Purposes recorded by the system: `run.chat`, `run.compact`, `graph.route`, `tool.decide`, `tool.auto_mode`, `workflow.decision`, `workflow.llm`, `guard.tool_output`, `guard.external_event`, `guard.memory_fact`, `guard.skill`, `memory.triage`, `memory.consolidate`, `memory.reflect`, `memory.embed`, `knowledge.embed`, `speech.synthesize`, `speech.transcribe`, `image.generate`, `model.probe`, `source.commit_message`, `prompt.enhance`, `hook.prompt`, `eval.judge`. The Usage page translates these into labels such as **Agent chat**, **Compaction**, **Memory triage**, **Knowledge embeddings**, **Model probe**, and **Eval judge**.

### Pricing resolution

Cost is resolved in this order (`priceUsage`):

1. **Provider-reported cost** — if the usage payload contains a finite provider cost, that cost is used and `pricing_source` is `provider`. Provider-reported rows are never recalculated later.
2. **Manual price override** — if the org has a `price_overrides` row for the model id, input and output per-million USD values are used (`pricing_source: "manual"`). Cache prices, image price, and request price are not part of manual overrides and resolve to null.
3. **Catalog pricing** — the model's stored metadata `pricing` object (prompt, completion, input_cache_read, input_cache_write, image, request, plus optional `overrides` keyed by `minPromptTokens` threshold). This metadata normally comes from provider discovery or **Autofill from OpenRouter**; Harnesys does not ship a built-in static price table. Catalog pricing applies only when it matches the usage shape: token prices must have both input and output rates for token usage; image or request rates apply to images/requests. `pricing_source: "catalog"`.
4. **No price** — cost is 0 with `pricing_source: "none"`.

Cost formula for token-based pricing:

```
uncachedInput = max(inputTokens − cacheReadTokens − cacheWriteTokens, 0)
cost = uncachedInput × inputPrice/1M
     + outputTokens × outputPrice/1M
     + cacheReadTokens × (cacheReadPrice ?? inputPrice)/1M
     + cacheWriteTokens × (cacheWritePrice ?? inputPrice)/1M
     + images × perImagePrice
     + perRequestPrice
```

Prices in model metadata are stored per token and converted to per-million internally; the model editor labels placeholders as USD per 1 token, while manual overrides are entered as USD per 1M tokens. Tiered catalog overrides are chosen by sorting applicable `minPromptTokens` thresholds ascending and applying the last value for each field.

Pricing coverage counters classify calls: `providerCalls`, `manualCalls`, `catalogCalls`, `noneCalls`. In reports, `unpriced` counts successful (`status <> 'error'`) calls with source `none`; `zeroPriced` counts calls with cost 0 whose source is not `none` (free models with zero pricing). Provider errors with no price are not counted as unpriced.

### Repricing history

`POST /orgs/:orgId/usage/reprice` (body `{ from?, to?, modelId?, dryRun? }`, default `dryRun: true`, default range last 30 days) recalculates non-provider rows that have a `model_id` using current catalog and manual prices:

- Provider-priced rows and rows without a `model_id` are skipped.
- Rows whose model has no price after resolution are skipped (counted in `skipped`) and keep their previous cost.
- `dryRun: true` returns how many rows would be updated and the projected total cost without writing; `dryRun: false` updates costs and price snapshots.
- The Usage page's **Pricing coverage** panel lists models with unpriced calls (click one to edit its model pricing), **Preview recalculation**, then **Apply N rows · $total**, and shows `Preview: scanned, would be updated, skipped`. It also shows a **Models with calls that have no price** chip list (click a model to edit its pricing) and a link to **Open provider pricing**.

Manual price overrides: `PUT /orgs/:orgId/usage/price-overrides` with `{ modelId, inputPer1M, outputPer1M }`, `GET .../price-overrides`, `DELETE .../price-overrides/:modelId`. The model editor's **Manual price** section toggles the override and saves per-1M input/output tokens; the response of set includes both values. Overrides apply to the model regardless of which provider entry references it.

## Usage dashboards

**Settings → Organization → Usage** (page description "Cost, tokens, calls, and runs for this organization in the selected range, including workflows.") loads `GET /orgs/:orgId/usage` and shows:

- **Toolbar:** range presets `1d`, `7d`, `30d` (default), `90d`, and **Custom** with date inputs; the organization timezone is displayed; an agent filter (multi-select, **All agents** / **Reset to all**); **Refresh**; and **CSV** download.
- **KPIs:** **Total cost** (hint `N calls without a price` or `All calls priced`), **Tokens** (with cached input and reasoning in output), **Calls / runs**, **Cache share** (cached input / input), **Avg cost** (per call and per run), **Price coverage** (percentage priced, plus catalog/manual/provider call counts).
- **Chart:** cost/tokens over time grouped by **Day**, **Hour**, or **Minute**. Minute is only available up to 1 day; hour up to 7 days; the group auto-coarsens when the range is widened.
- **Pricing coverage:** described above.
- **Breakdown:** tabs **Agents**, **Models**, **Purposes**, **Kinds**, **Workflows**, **Runs**, **Threads**, **Issues**, **Members**, each with search and pagination (server-side for **Runs** and **Issues**, client-side for the rest). **Agents** shows daily budget and today's percentage when the agent has `budgetUsdDaily`; **Runs** shows newest run/model rows, excluding run-less background calls from the list; **Issues** aggregates by board issue; **Members** attributes cost to the person who started each run (unattributed when the run row is gone).
- **Empty/error states:** `No usage in this range — Run agents, workflows or widen the range to see cost and tokens.` or `Could not load usage` with **Try again**.

CSV export downloads `usage-<from>-<to>.csv` with header columns `section,key,label,cost_usd,total_tokens,input_tokens,cached_input_tokens,output_tokens,reasoning_tokens,calls,runs,unpriced_calls` and sections `totals`, `trend`, `model`, `purpose`, `kind`, `member`. It exports the currently loaded report's totals and time-trend rows (workflow calls are included there), plus model, purpose, kind, and member sections; workflow, run, thread, and issue breakdowns are UI tables only.

API queries: `GET /usage` accepts `groupBy` (`day`, `hour`, `minute`, `agent`, `model`, `thread`, `issue`, `workflow`, `run`, `purpose`, `kind`), `from`, `to`, `agents` (comma-separated ids), `models` (comma-separated model names). `GET /usage/runs` and `/usage/issues` accept date range, `limit`, `offset`, `agents`, `models`, and `q` search. `GET /usage/runs/:runId` returns `{ runId, tokens, costUsd }`. Summaries use the org timezone from settings when no timezone is supplied; timestamps are stored in UTC ISO strings.

## Budgets

Two daily USD budgets are evaluated against the organization's local calendar day (`timezone` in org settings, default `UTC`, validated as an IANA zone; edited in **Settings → Organization → General**):

| Budget | Field | Configured in | Day boundary |
| --- | --- | --- | --- |
| Agent daily budget | `budgetUsdDaily` on the agent | Agent editor **Limits** tab (**Daily USD**, blank = no cap) | Org timezone local midnight to next midnight |
| Organization daily budget | `orgDailyBudgetUsd` in org general settings | **Settings → Organization → General → Daily budget** (or `PATCH /orgs/:orgId/settings`); blank or `0` means no cap | Same org timezone day |

A budget is active only when it is a finite number greater than 0. Spend is the sum of `cost_usd` for rows in the local day range, excluding `purpose like 'guard.%'`. `assertDailyBudget` uses `[dayStart, dayEnd)`; when exceeded (`spent >= limit`), it writes a `budget_marks` row (scope `agent_day` or `org_day`, 100 percent; duplicate marks are ignored) and throws a `ConflictException`:

- Agent: `Daily budget exceeded for agent <agentId>: spent $X of $Y on <YYYY-MM-DD>` with details `{ agentId, day, spentUsd, limitUsd }`.
- Organization: `Daily org budget exceeded for org <orgId>: spent $X of $Y on <date>` with code `org_daily_budget_exceeded`.

Enforcement points:

- Sending a thread message to a runnable agent calls `assertStepDailyBudget` before dispatch: the organization budget is checked first (`org_daily_budget_exceeded`), then the agent budget; exceeding either rejects the request with the 409 conflict message above.
- Workflow agent-step admission (`AdmitAgentStepUseCase`) checks the org budget first (returning `org_daily_budget_exceeded` in admission decisions) and then the agent budget (`agent_daily_budget_exceeded`) before every step attempt, including retries, then checks run capacity. The execution snapshot carries `orgDailyBudgetUsd` to workers so they enforce the same limit.
- Run-level budgets configured in the agent **Limits** tab (`maxSteps`, `maxTokens` for a whole run, deadline, `policy: ask | error`, warning threshold, extension percent, close/report on exhaustion) are separate from daily USD budgets; see [Budgets and limits](/agents/limits/).
- Content guard has its own daily spend and batch limits and its calls are excluded from the daily USD budgets above; see the Content guard settings in the organization settings.

## Rate limits and concurrency

Harnesys enforces two different controls before chat/decision calls:

### Request/token rate limits (quota buckets)

Limits are configured in three places and resolved as:

1. Provider **rate limits** (`rpm`, `rpd`, `tpm`, `tpd`) on the provider sheet.
2. Model **rate limits** on the model editor; model values override provider values field by field (merged as `{...provider, ...model}`).
3. Agent **Context → Model rate limits** (`generation.modelLimits`); when any value is set on the agent, it replaces the merged model/provider limits entirely for that agent's calls.

Buckets are tracked per model key `<providerName>:<modelName>` in the org database (Postgres uses advisory locks and periodic reservation reconciliation; SQLite stores windows locally). Windows are fixed: `rpm`/`tpm` start at the UTC minute boundary, `rpd`/`tpd` at the UTC day boundary (not the org timezone). Before a call, the runtime estimates tokens as `ceil((prompt.length + JSON.stringify(messages).length) / 4)` and tries to reserve one request and the estimated tokens across all configured buckets. If any bucket would overflow, it emits a `throttle` stream chunk (`Model quota reached (<bucket>): waiting Ns until the window resets.`) and waits until the earliest blocking window ends, then retries admission; the request is not sent while throttled. On completion the reservation is settled with the actual total tokens (from usage total, or input + output); request count increments only when actual usage is returned. A failed call with no usage releases its reservation without counting requests or tokens. Limits that are `undefined` or ≤ 0 are ignored. These limits are enforced by this Harnesys instance only; provider-side limits still apply.

### Concurrent completion requests

`maxConcurrent` can be set on a provider and on a chat/decision model (not on embed/image/speech/transcription models; those calls never pass through the concurrency gate). The effective model limit is the lower of provider and model values. When all slots are in use, the call waits and retries every **250 ms** until a slot frees; the wait is part of the call (not an error). The **Settings → Organization → Limits** page shows the live **LLM calls** matrix per provider and model with limit, current usage, and over-limit status, refreshed on run lifecycle events and the **Refresh** button. It also shows **Runs** capacity: organization, board, column, and agent caps on admitted root runs (one slot per admitted root run until terminal status; child, compaction, and resume runs take no slot; a run waiting for input keeps its slot). The effective run limit is the lowest of org, board, column, and agent values; run starts over capacity queue and show position messages such as `queued: 3 of 2 runs busy in organization X, position 1 in the waiting queue`. Run capacity is configured in org **General → Run concurrency**, board/column settings, and agent **Execution → Concurrent runs**. See [Budgets and limits](/agents/limits/) and [Limits and defaults](/reference/limits/) for the shared/capacity rules.

API endpoints for usage are listed in the [Models API](/api/rest/models/) and [Organization API](/api/rest/org/). Pricing-related model fields are edited on [Providers](/models/providers/).
