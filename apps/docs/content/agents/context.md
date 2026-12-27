---
title: "Models and context"
order: 8
description: "How an agent's model, generation parameters, context window, compaction, prompt caching, and context trimming are configured."
---

## Default model

An agent does not store a single flat model field. Model references live on model-bearing graph nodes; the graph's `primary` node determines the agent's reported primary model (`{ provider, model, effort? }`) and is the default for chat and non-graph model consumers. In the dialog, the model is chosen on the primary node in the **Graph** tab (the default ReAct primary node is `think`). Per-node model overrides are described in [Agent graph](/agents/graph/).

When a new agent is created without explicit graph node models, the server seeds model-bearing nodes from the organization's default model (Settings → Integrations → Providers). Missing, deleted, or disabled provider/model combinations fail creation with a validation message instead of leaving nodes unmodeled. General provider and model catalog configuration belongs to [Models](/models/) and [Model settings](/models/settings/).

`effort` is an optional reasoning-effort label on the model reference. The Effort selector appears only when the selected model declares effort levels; mandatory-reasoning models hide `none`. The UI placeholder for an unset value is "Provider default".

## Generation parameters

Agent-level generation settings are stored in `config.generation` and merged under the node model's own `generation` (node values win). The Context pane exposes only fields the selected model declares support for (`supported_parameters` plus standard chat generation parameters); unsupported sampling controls are hidden. Stored values can be inherited by nodes when a node model omits overrides.

| Setting | Bounds / UI | Notes |
| --- | --- | --- |
| `temperature` | slider 0–2, step 0.01, display default 1 | Sampling |
| `topP` | slider 0–1, step 0.01, display default 1 | Sampling |
| `frequencyPenalty`, `presencePenalty` | sliders −2–2, step 0.01, display default 0 | Sampling |
| `seed` | integer input, placeholder 42 | Sampling / reproducibility |
| `maxTokens` | positive integer, placeholder is model max output | Hard limit on one model reply |
| `contextWindowTokens` | positive integer, placeholder is model context window | Overrides the window used for context and compaction planning |
| `streamIdleTimeoutMs` | positive integer, Execution pane, placeholder 300000 | Aborts the provider stream when no data arrives for this long |
| `providerRetryAttempts` | integer ≥ 1, blank = full backoff schedule (6) | `1` = no retries; retries transient 429/5xx provider errors |
| `modelLimits` (`rpm`, `rpd`, `tpm`, `tpd`) | positive integers | Model rate limits; when set, they replace the model's rate limits entirely |
| `stallTimeoutMs`, `stallMaxRestarts` | ms; restarts 0–5 | Engine stall watchdog for the active model phase; default window 120000 ms, default max restarts 5. Config/API-level, not a Studio form field |
| `structuredOutputRepairAttempts` | integer 0–5 | Repair attempts after invalid structured output; default 5. Config/API-level |

Validation: numeric generation values must be finite; `maxTokens`, `contextWindowTokens`, `streamIdleTimeoutMs`, `stallTimeoutMs` positive integers; `providerRetryAttempts` integer ≥ 1; rate limits positive integers; the generation object is strict (unknown keys rejected).

## Context window

Context planning uses the model's declared context window, or `contextWindowTokens` when set. The effective window is used to compute reusable context and compaction thresholds. The model's maximum output is used for the reply reserve; compaction is disabled with an explicit notice when the context window is unknown or when `maxTokens` reaches the context window ("Compaction is disabled: Max tokens reach the model context window").

## Compaction

Compaction policy is stored in `config.compactionJson` as a port reference named `threshold-summary` with a `spec`. The Context tab shows a threshold preview bar computed from the current model window, reply reserve, and draft thresholds.

Defaults for a new agent: `thresholdRatio: 0.8`, `protectRecentRatio: 0.1`, `auto: true` (plus pre-threshold note and overflow retry enabled in the form defaults).

| UI field | Spec key | Meaning and defaults |
| --- | --- | --- |
| Summary model | `summaryModel: { provider, model }` | Optional; empty = agent model for the summary call. A chosen summary model uses its own context window for the compaction budget. |
| Auto compaction | `auto` | Compact automatically at the threshold; off means manual `/compact` only. |
| Threshold, % | `thresholdRatio` | Fires when context passes this percent of the model window (clamped 10–100, default 80). Ignored when Max context tokens is set. |
| Reply reserve cap, % | `outputReserveRatio` | Reserve = min(model max output, this percent of window), subtracted before the threshold applies (default 10, max 90). |
| Protect recent, % | `protectRecentRatio` | Tail kept out of every compaction, manual included (default 10). Ignored when Protect tail tokens is set. |
| Protect recent turns | `protectRecentTurns` | Trailing user+agent turns excluded from every compaction; empty = off (0). |
| Max context tokens | `maxContextTokens` | Absolute token budget that arms compaction; overrides Threshold %. Max 2,000,000. |
| Protect tail tokens | `protectTokens` | Absolute tail kept out of every compaction; overrides Protect recent %. Must be below `maxContextTokens` and leave at least 1024 tokens to cut. |
| Pre-threshold note | `preCompactNote` | Warns the agent shortly before the threshold so it can persist notes; needs auto compaction. |
| Pre-note gap, % | `preThresholdGapRatio` | Fraction below the threshold at which the note fires (default 10, max 90). |
| Microcompact tool results (experimental) | `microcompact` | Clears tool-result bodies of old rounds behind the kept tail in one pass; history stays byte-stable between passes so provider prompt caches keep hitting. Off by default. |
| Keep rounds / Step rounds / Min gain | `microcompactKeepRounds` (5), `microcompactStepRounds` (empty = keep), `microcompactMinGainTokens` (256) | Microcompact window tuning. |
| Pause after failures | `compactionFailureLimit` | Pause compaction after this many consecutive failed summary calls; 0 = never pause; default 3. |
| Rapid-refill window / limit | `compactionRapidRefillSteps` (3), `rapidRefillMaxCompactions` (3) | Pause compaction when this many compactions already ran in the recent step window; 0 disables. |
| Compaction retry on overflow | `overflowCompaction` | On provider context-overflow error, run a forced compaction and retry; off surfaces the error. Enabled by default. |

Mechanics of summarization, protected tail, and manual compaction are covered in [Thread compaction](/threads/compaction/). Compaction events can be observed by `PreCompact` and `PostCompact` hooks.

## Prompt caching

Prompt caching is provider-driven; the engine keeps the cacheable prefix stable:

- A deterministic prompt cache key is computed from agent id, provider driver, model name, the full system prompt, a digest of the sorted tool set with tool descriptions and input schemas, and the optional structured output schema. Dynamic runtime notes, history, and runtime values are intentionally excluded, so identical steps share the same prefix key.
- The cache key is reported in model stats for diagnostics. Any change to agent instructions, enabled tools or their schemas, model/provider, structured output schema, or agent id produces a different key and invalidates the prefix.
- For providers with explicit cache breakpoints (`anthropic`, `minimax`), the last two messages receive ephemeral `cacheControl` markers so the stable history tail is cached.
- Mode instructions and forced mode skills are injected as a tagged `<mode>` user context block rather than appended to the system prompt, so switching modes does not invalidate the cached system prompt prefix.
- Microcompact is designed to change history only during explicit passes and stay byte-stable in between.

## Model fallbacks

Per-agent fallback models are stored in `config.fallbackJson` as an ordered list of `{ provider, model }` entries (at most 10). The agent dialog edits them under **Context → Model fallbacks**; the picker records provider and model names, and the list is saved atomically with the rest of the agent. The server mapper (`toAgentDefinition`) maps the list onto the engine definition's optional `fallback: AgentModelRef[]`.

When a model call fails and fallback bindings are configured, the graph tries the selected node binding first and then each fallback binding before failing the step. Fallback entries are tried in order and only `provider`/`model` participate; effort and generation settings belong to the node model. This is separate from `control:route` nodes, which can take a default edge on routing errors (`onError: "default"`).

For per-node configuration see [Agent graph](/agents/graph/).

## Context trimming and runtime notes

To keep the context bounded, the Context tab also controls:

- **Spawn results.** `context.spawnResultHeadChars` (default 12000; 0 = unlimited head) and `spawnResultTailChars` (default 4000). Characters kept from the start and end of each subagent result; the full result is saved to a thread file.
- **Tool output.** Results longer than **Spill after (chars)** (default 30000) are cut to **Keep head** (default 8000) and **Keep tail** (default 8000), and the full text is written to a thread file that the model can read back. **Redact secrets in spilled output** masks known secret values before cutting and writing.
- **Estimation.** **Anchor estimates on measured usage** (`context.usageAnchor`, default on) uses provider-reported token usage instead of text estimates; turn off for providers with unreliable usage. **Length-cut continuations** (`context.lengthCutContinuations`, default 2, 0 = off) retries with a continuation message when output is cut by the token limit.
- **Runtime notes.** Memory projections, team card, budget notes, capabilities digest, hook context, and loop warnings are appended as runtime notes outside the cached system prompt and refreshed per step.
- **Observability.** `config.observabilityJson` accepts `rawRequests: "full" | "meta" | "off"` (default `full`) and `graphTrace: boolean` for graph trace events.
