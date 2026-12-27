---
title: "Agent model settings"
order: 4
description: "Where an agent's model, effort, and generation parameters live, how context windows and max tokens work, fallback behavior, and automatic prompt caching."
---

# Agent model settings

Model configuration is attached to the agent graph, not to providers or organizations. Each model-bearing node (`llm:generate`, `control:route`) stores its own model reference:

```json
{
  "provider": "OpenAI",
  "model": "gpt-4.1",
  "effort": "high",
  "generation": {
    "temperature": 0.4,
    "topP": 1,
    "maxTokens": 8192,
    "contextWindowTokens": 128000
  }
}
```

Nodes never inherit model settings from another node or from an organization default. A node's settings panel always shows its own stored values. At run time the runtime merges `agent.generation` with the node's `generation` (node values win), so agent-level runtime settings (stream idle timeout, provider retries, rate limits, context options) still apply when the node leaves them blank; blank model knobs otherwise use the provider default. The graph's **primary** node (marked **Default**) determines the agent's `primaryModel`, used by the composer and non-graph services such as consolidation, reflection, and commit-message generation. See [Agent graph editor](/agents/graph/) for node types and [Models and context](/agents/context/) for compaction and context-management settings.

## Model selection

- **Graph node inspector** — the **Model** picker groups models by provider name and passes a kind filter: `llm:generate` nodes offer chat models; `control:route` nodes offer decision and chat models plus a top option **Org decision model (System One)**. Selecting a model records `provider` + `model` on the node. Changing the model sanitizes effort and generation settings against the new model's metadata (unsupported knobs are dropped).
- **Routing nodes** can use a chat model (structured JSON routing with self-reported confidence) or a decision model (System One typed answers with calibrated probabilities); **Org decision model** resolves at run time as described in [Model roles](/models/roles/).
- **Primary node** — the **Default node** switch in the node editor moves the graph primary marker.
- **Workflow steps** choose their own models in workflow settings; those are not agent graph nodes and are described with workflows.
- **Packs** can pin models independently (Image pack image model, Decision pack decision model). Router nodes, run models, and pack overrides are the only per-agent model overrides in the system.

The model picker footer summarizes the selected model with its context window, max output, and input/output prices when present in metadata (`128k ctx · 16k out · in $… · out $…`).

## Effort

Effort is a reasoning-depth selector shown only when the model metadata declares `effort` levels. The slider runs from the lowest to highest declared level (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`); leaving it unset sends the provider default. Discovered levels come from OpenRouter/OpenAI naming and Ollama `thinking`.

- Models with `reasoningMandatory: true` hide and reject `none`.
- `max` is mapped to reasoning `xhigh`; for openai-compatible drivers (including `openai-compatible`, `xiaomi`, `openrouter`, `groq`, `together`, `cerebras`, `nvidia`, `zai`, `ollama`, `ollama-cloud`) it also sends provider option `reasoningEffort: "max"` under the provider name.
- DeepSeek thinking models: when effort is not `none` and the model is not a legacy `deepseek-chat`/`reasoner`/`v1–v3` name, sampling parameters `temperature`, `topP` are not sent. DeepSeek also ignores `frequencyPenalty`, `presencePenalty`, and `seed`.
- Alibaba/Qwen drivers do not send `frequencyPenalty`. The editor sanitizes effort against the selected model's declared levels; unexpected values are dropped when the model changes.

## Generation parameters

Per-node **Generation** fields (saved inside the node's model `generation` object):

| Field | UI control / range | Notes |
| --- | --- | --- |
| **Temperature** | Slider 0–2, step 0.01, default 1 | Omitted when blank |
| **Top P** | Slider 0–1, step 0.01, default 1 | Omitted when blank |
| **Frequency** | Slider −2–2, step 0.01, default 0 | Sent as `frequencyPenalty` |
| **Presence** | Slider −2–2, step 0.01, default 0 | Sent as `presencePenalty` |
| **Seed** | Free numeric input | Sent as `seed` |
| **Context window** | Free numeric input | Per-node override of the model window (see below) |
| **Max tokens** | Free numeric input | Caps output tokens for one model reply |

Which fields are visible depends on the model's `supported_parameters` (the model editor's **Features** set, with the standard chat generation parameter names added during checks). If the model metadata is empty, only the context window override is shown; fill **Features** or attach from a provider that provides parameters to reveal the sampling sliders and max tokens. Blank knobs are not sent, so the provider default applies. When you change a node's model, the editor removes unsupported values before saving.

Agent-level runtime settings live in **Execution** and **Context** tabs of the agent editor (some map into `generation` or `toolOutput`):

| Setting | Location | Effect |
| --- | --- | --- |
| **Stream idle timeout, ms** | Execution | Aborts a provider stream when no data arrives for this long; blank = 300000 ms (5 minutes); values below 1000 use the default |
| **Provider retry attempts** | Context → Estimation & retries | Total attempts including the first request for transient provider errors (429/5xx): `1` disables retries, `2` allows one retry, up to the 6-step schedule; blank = the full 6-retry schedule |
| **Length-cut continuations** | Context → Estimation & retries | Retries with a continuation message when output is cut by the token limit; 0 = off; blank default 2 |
| **Anchor estimates on measured usage** | Context → Estimation & retries | `context.usageAnchor`; default on. Uses provider-reported token usage to estimate context; turn off when usage reporting is unreliable |
| **Spawn head/tail chars** | Context → Spawn results | Trim subagent results in context; defaults 12000 head / 4000 tail; full result saved to a thread file; head 0 = unlimited |
| **Tool output spill thresholds** | Context → Tool output | Cut long tool results to head + tail and write full text to a thread file; defaults 30000 max, 8000 head, 8000 tail; optional redaction of known secret values in spilled output |
| **Model rate limits** | Context → Model rate limits | Agent-level `rpm`/`rpd`/`tpm`/`tpd`; when any value is set it replaces the model's and provider's rate limits entirely for this agent |
| **Tool output** | Context → Tool output | Stored separately on the agent (`toolOutput`) |

Two token caps with similar names are different: the node's **Max tokens** caps a single model reply (`maxOutputTokens`), while the agent **Limits → Max tokens** budget caps total tokens across one run (input + output). See [Budgets and limits](/agents/limits/).

## Context window

The runtime resolves a node's effective context window as:

1. Model metadata `context_length` or `top_provider.context_length`.
2. The node's `generation.contextWindowTokens` override.

If both are present, compaction uses the smaller value. A run cannot start if neither is present:

```
model <name> has no context window set; set it in project settings or on the node model generation
```

Compaction uses the window for threshold checks and reserves a share for the reply (`outputReserveRatio` in the compaction spec, shown as the reserve cap percentage, default 0.1, capped by provider metadata). If the configured **Max tokens** (`maxOutputTokens`) reaches the model context window, compaction is disabled and a note says `Compaction is disabled: Max tokens reach the model context window.` If the window is unknown, it reports that compaction is disabled and asks you to set the context window. Set the window on the model record when the provider reports one inconsistently or not at all (common for local endpoints), or override it per node for models with variants (for example a local server launched with a smaller context). Compaction behavior and other context controls are covered in [Models and context](/agents/context/).

## Fallbacks

Three mechanisms are often called "fallbacks" and they operate independently:

1. **Model fallback list.** Per-agent fallbacks are stored in `config.fallbackJson` as an ordered list of `{ provider, model }` entries (at most 10) and edited in the agent dialog under **Context → Model fallbacks**. The mapper (`toAgentDefinition`) populates `AgentDefinition.fallback?: AgentModelRef[]`; the graph loop resolves each ref to a binding and tries `[node binding, ...fallback bindings]` in order, recording the attempt that succeeded. Fallback entries only carry `provider`/`model`; effort and generation settings belong to the node model.
2. **Router `onError: "default"`.** A `control:route` node with **Fallback on error** enabled takes its unlabeled default edge when the route model is unavailable, returns no answer, is below `minConfidence`, or produces an invalid route. Otherwise the run fails with the router error (`model_unresolved`, `no-answer`, `below-confidence`, or `invalid-route`) and step details.
3. **Provider retries.** Transient provider errors are retried automatically before failing the step: rate limits use delays of 10s, 20s, 40s, 80s, 160s, 300s; server errors use 2s, 4s, 8s, 16s, 32s, 60s; `Retry-After`, `retry-after-ms`, and `x-ratelimit-reset` headers can extend the wait up to 600s; waits get ±20% jitter. Retries replay a request that emitted no output; if output was already emitted only a clean replay is allowed once. **Provider retry attempts** is the total attempt count including the first request: `1` disables retries, values `2..7` allow `value − 1` retries, and blank uses the full 6-retry schedule. The retry stream message reports the effective `maxRetries`. Model quota waits (rate-limit buckets) are separate and described in [Usage and costs](/models/usage/).

## Prompt caching

Prompt caching is automatic where the provider supports it:

- For `anthropic` and `minimax` drivers, the runtime marks the last two messages with `cacheControl: { type: "ephemeral" }` (Anthropic prompt-cache breakpoints) before sending. No agent setting enables or disables this.
- Prompt-cache pricing metadata (`input_cache_read`, `input_cache_write`) is used by usage costing. The model editor exposes **Input (Cache Hit)** (`cacheRead`) and shows a **Prompt Cache** feature chip; the chip is derived from cache pricing fields on save rather than being a runtime toggle. The usage ledger records `cacheReadTokens` and `cacheWriteTokens` from provider usage, and cost uses cache-specific prices when present, falling back to the input price. Cache write pricing can come from catalog metadata/import; the UI editor only edits cache read.
- Agents using a cached prefix report cached input tokens in the usage dashboard (**Cache share** KPI). There are no cache TTL, retention, or per-agent caching toggles; provider defaults govern retention.

Related pages: [Providers](/models/providers/), [Model roles](/models/roles/), [Usage and costs](/models/usage/), [Models and context](/agents/context/), [Agent graph editor](/agents/graph/).
