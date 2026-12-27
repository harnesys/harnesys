---
title: "Models overview"
order: 0
description: "How providers, attached models, model kinds, agent model settings, and usage accounting fit together."
---

# Models overview

## Provider catalog

An organization talks to model APIs through **providers**. A provider is one connection: a unique name, a driver, an optional base URL, optional headers, a vault-backed API key, an enabled flag, a concurrent-request cap, and provider-level rate limits. Under a provider, **models** are explicitly attached records: a name, a kind, and metadata (context window, max output, pricing, modalities, features, effort levels, rate limits, concurrency, speech configuration). Discovered models are not usable by agents until attached.

The server validates attached model kinds against `SUPPORTED_MODEL_KINDS`: **`chat`, `embed`, `decision`, `image`, `speech`, `transcription`**. The model kind list also contains `audio`, `rerank`, and `video`, but attaching or creating those is rejected with `model kind "<kind>" is not supported yet` and the UI marks them **soon**.

Providers are managed in **Settings → Integrations → Providers** (page title **Providers**; description "LLM and embedding endpoints available to every agent. A provider owns its connection, its vault key, and the models agents can pick."). The page lists providers as cards with driver label, enabled/disabled status, key state, base URL, and attached model count, with search and **All / Enabled / Disabled** filters. Opening a provider shows a side sheet with **Enabled**, connection fields, provider rate limits, and the **Models** section with **Discover**, **Add model**, **Attached**, and **From provider** groups. See [Providers](/models/providers/).

The page also has **Export** and **Import** for provider bundles and a **Default model for new agents** selector. That default is a seed used only when creating agents: missing model-bearing graph nodes are filled with it; existing agents keep the model stored in their graph. Deleting the default, its provider, or disabling the provider makes agent creation fail until a valid default is chosen.

## Model roles

Model kind determines where a model can be selected:

| Kind | Role | Selected in |
| --- | --- | --- |
| `chat` | Agent thinking, tool loops, workflow LLM nodes, compaction, routing fallback, commit messages | Graph nodes (`llm:generate` and routers), workflow LLM steps |
| `decision` | System One typed decisions: graph routers, workflow decision nodes, memory promotion triage, content guard, decision pack, eval/tool decisions | Org decision model pin, router nodes, Decision pack, Content guard |
| `embed` | Vector search for knowledge chunks and memory facts | Org memory embedding pin (auto/pinned), per-source knowledge embed model |
| `image` | Image generation tool and REST endpoint | Image pack setting (first image model or pinned), `POST /model-execution/image` |
| `speech` | Text-to-speech for chat read-aloud and REST endpoint | Chat settings **Audio** read-aloud source, `POST /model-execution/speech` |
| `transcription` | Speech-to-text for chat dictation and REST endpoint | Chat settings **Audio** dictation source, `POST /model-execution/transcription` |

Every model can carry a capability matrix entry based on its provider driver. For example, image, speech, and transcription calls exist only on drivers with a non-`none` mechanism for that kind; decision calls require OpenRouter (`openrouter` mechanism) or Alibaba/Qwen (`typesafe`). The full matrix is documented in [Model roles](/models/roles/).

## Per-agent overrides

Model selection and generation parameters are defined on the agent graph, not on the provider or globally:

- Any model-bearing node (`llm:generate`, `control:route`) has its own `provider`, `model`, optional `effort`, and optional `generation` settings (`temperature`, `topP`, `frequencyPenalty`, `presencePenalty`, `seed`, `maxTokens`, `contextWindowTokens`, and runtime limits). Nodes never inherit each other's model settings; blank knobs use the provider default.
- The graph's **primary** node (marked **Default** on the node row) supplies the agent's `primaryModel`. The composer and non-graph services use that model as the agent default. See [Agent graph editor](/agents/graph/) and [Models and context](/agents/context/).
- Router nodes can be set to **Org decision model (System One)** instead of a specific model; that resolves the organization decision pin or the first attached decision model at run time.
- Pack settings pin models in some places: **Image** pack pins an image model (default `First available` = first image model attached to an enabled provider, in catalog order), **Decision** pack pins a decision model (default org decision model), and **Knowledge memory** sets `topK`, not a model. Knowledge sources choose an embed model per source.

Fallback lists exist in the runtime's `AgentDefinition.fallback`, and the graph execution loop tries those bindings in order after the node's primary binding; there is currently no UI or config mapper that populates the fallback list on an agent, so it is a runtime capability rather than a configurable agent field. See [Agent model settings](/models/settings/).

## Local models

Local models are ordinary providers with the `ollama` driver (local Ollama server, default `http://localhost:11434`) or the `openai-compatible` driver pointed at a local endpoint (vLLM, llama.cpp, LM Studio, and similar). Ollama Cloud is the hosted `ollama-cloud` driver (`https://ollama.com`). Discovery, metadata autofill (context length, tools, structured output, thinking efforts), embeddings, and vector indexing work through the same provider/model pipeline. Any model used for a run must have a context window, either in its model metadata or in the node's `contextWindowTokens`; otherwise the run fails with a message asking for it. See [Local models](/models/local/).

## Usage and costs

Every model call recorded through the ledger stores input/output/cache/reasoning tokens, images or request counts, kind, purpose, status, and cost. Cost comes from the provider-reported cost if present, else an optional manual price override, else the model's catalog pricing metadata; unpriced calls are counted separately. Organization **Usage** reports aggregate cost, tokens, calls, and runs with breakdowns by agent, model, purpose, kind, workflow, run, thread, issue, and member, plus CSV export and a pricing-coverage panel that can recalculate historical rows. Budgets cap daily spend per agent (`budgetUsdDaily`) and optionally per organization (`orgDailyBudgetUsd`), evaluated on the org timezone's calendar day and excluding content-guard calls. See [Usage and costs](/models/usage/) and [Budgets and limits](/agents/limits/).

## Page map

| Page | Covers |
| --- | --- |
| [Providers](/models/providers/) | Drivers, endpoints, adding providers, API keys, discovery, attaching models, import/export |
| [Local models](/models/local/) | Ollama, Ollama Cloud, OpenAI-compatible endpoints, context and tool support, troubleshooting |
| [Model roles](/models/roles/) | Defaults, decision, embedding, image, speech, transcription, voices |
| [Agent model settings](/models/settings/) | Per-node model, effort, generation knobs, context window, fallbacks, prompt caching |
| [Usage and costs](/models/usage/) | Token accounting, pricing, dashboards, budgets, rate limits |

Related references: [Models REST API](/api/rest/models/), [Limits and defaults](/reference/limits/), and [Troubleshooting models](/troubleshooting/models/).
