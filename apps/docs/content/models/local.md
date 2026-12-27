---
title: "Local models"
order: 2
description: "Configuring Ollama, Ollama Cloud, and generic OpenAI-compatible endpoints; discovery, context limits, tool calling, and failure recovery."
---

# Local models

Local models use the same provider and model pipeline as hosted providers. There is no separate "local" model type: a provider is local when its base URL points at a local service and its driver matches the API shape.

## Ollama

The `ollama` driver talks to an Ollama server (default `http://localhost:11434`). To add one:

1. In **Settings → Integrations → Providers**, click **Add provider**.
2. Set **Name** (for example `Ollama`), **Driver** `Ollama`, leave **Base URL** empty to use `http://localhost:11434` or enter the host root (for example `http://192.168.1.20:11434`; include a scheme and port, without `/api` or `/v1`), keep **Concurrent requests** as appropriate for your GPU, and optionally set an **API key** if the server requires bearer auth.
3. Save and open the provider's side sheet. Click **Discover** to call `GET /api/tags` on the server. Each model appears under **From provider** with kind `embed` if its `capabilities` include `embedding`, otherwise `chat`, and zero pricing metadata.
4. Click **Attach** on the models you want. Click the pencil to fill metadata; for Ollama drivers an **Autofill from Ollama** button calls `POST {base}/api/show` and fills:
   - kind (`embedding` capability → `embed`, otherwise `chat`),
   - **Context** from any `model_info.*.context_length` value,
   - input modalities `text, image` when the `vision` capability is present,
   - **Function Calling** / **Structured Output** / **Reasoning** features from `tools`, `structured outputs`/`structured_outputs`, and `thinking` capabilities (which map to `supported_parameters`),
   - effort levels from `thinking.values` and `thinking.default` (booleans map `true` → `high`, `false` → `none`; unknown strings map to `high`; a list without `none` sets `reasoningMandatory`).
5. Use **Test model** in the edit dialog to probe the model before relying on it, then save.

Ollama chat calls use an OpenAI-compatible client pointed at `<base>/v1` (the server appends `/v1` unless the configured URL already ends with `/v1`). `/api/show` strips a trailing `/v1` and calls the native endpoint. Embeddings use the provider's OpenAI-compatible embedding model against the same `/v1` base; vector knowledge indexing and memory embeddings work with an Ollama embedding model (for example an embed model attached from **Discover** with kind `embed`).

### Ollama Cloud

Use driver `Ollama Cloud` (`ollama-cloud`), base URL default `https://ollama.com`. Set an API key for the hosted service: the server sends it as `Authorization: Bearer <apiKey>` on chat and embedding calls to `https://ollama.com/v1`, on discovery (`GET /api/tags`), and on autofill (`POST /api/show`). Without a key no `Authorization` header is sent. Stored provider headers are merged after the key-derived header and can add or override auth headers (an explicit `Authorization` header wins; autofill lower-cases custom header names so the match is case-insensitive there, while discovery forwards header names as stored). Keep the base URL as the host root without `/v1`: discovery appends `/api/tags` directly to `apiUrl`, autofill strips a trailing `/v1` before `/api/show`, and chat appends `/v1`. Vision/tools/thinking metadata and embeddings behave the same as local Ollama.

The source **Knowledge** status panel shows a slow-index hint that refers to the configured embedding model; local Ollama can take ~20 seconds on the first batch to load the model, while any embedding provider works the same way.

## OpenAI-compatible endpoints

The `openai-compatible` driver targets any server exposing OpenAI-style endpoints (vLLM, llama.cpp server, LM Studio, LocalAI, Text Generation WebUI, a gateway, and so on). It has no default URL; **Base URL** is required and is used verbatim (no `/v1` is appended), so include the version path your server expects, for example `http://localhost:8000/v1`.

- **Discovery** calls `GET <baseUrl>/models` with an optional `Authorization: Bearer <key>` and stored headers. Response items are read from `data[].id`. A model id matching `/embed/i` becomes kind `embed`; everything else is `chat`. The driver does not infer context length, pricing, or modalities — those fields stay incomplete until you fill them or use **Autofill from OpenRouter** when the model is also present in the OpenRouter catalog.
- **Attach/Add model** allows manual metadata: context, max output, per-token prices, modalities, features (tools/structured/reasoning), and effort levels. For chat models without a context window the row shows an **Incomplete: Context** warning and the run later fails until a context window is set.
- **Chat** uses the AI SDK OpenAI-compatible provider with `includeUsage: true` and `supportsStructuredOutputs: true`. **Embeddings** use the same provider's embedding model. **Image**, **speech**, and **transcription** requests are sent to the OpenAI-compatible paths (`/images/...`, `/audio/speech`, `/audio/transcriptions`) when those model kinds are attached.
- Structured JSON output for `openai-compatible` uses the `json-schema` mechanism first with fallbacks to JSON mode and forced tool call if the server rejects the schema. Reasoning effort `max` is mapped to `reasoningEffort: "max"` provider options for openai-compatible drivers.
- Image generation sends `connection: close` headers to avoid keep-alive issues with local servers.

## Context limits

A run requires a known context window for the model's binding:

1. Model metadata: `context_length` or `top_provider.context_length` (Ollama autofill and OpenRouter sync fill this).
2. Or the node model's `generation.contextWindowTokens` override in the agent graph.

If neither is set, the run fails with `model <name> has no context window set; set it in project settings or on the node model generation`. When both are set, the compaction subsystem uses the lower of the model window and the node override. Compaction also needs the context window to decide when to summarize; without a window it reports `Compaction is disabled: the context window of this model is unknown`. If configured `maxTokens` reaches or exceeds the context window, compaction is disabled with `Compaction is disabled: Max tokens reach the model context window.` — lower **Max tokens**.

Local servers frequently report a default context window different from what you configured in the server; the model's **Context** field must match what the server actually allocates, or requests may be truncated or rejected. The model editor's **Max Output** maps to `top_provider.max_completion_tokens` and caps output tokens when the node does not set **Max tokens**.

## Tool calling support

Harnesys does not refuse to send tools based on metadata. On every agent step that exposes tools, the full tool definitions are sent to the model along with the conversation, and the run reacts to the tool calls the model returns. Whether tools work is determined by the model and its server/template:

- For Ollama, **Autofill from Ollama** detects the `tools` capability and marks the model's **Function Calling** feature. Models without tool support may still accept the request and simply never emit tool calls, or return an error.
- For OpenAI-compatible servers, set **Function Calling** (and **Structured Output** / **Reasoning** as accurate) in the model editor. This metadata controls which sampling/generation fields appear in the agent editor: parameters are shown only when `supported_parameters` includes them.
- Structured output for local models starts with JSON mode (`ollama`, `ollama-cloud`) or JSON Schema (`openai-compatible`), falling back to a forced structured tool call or JSON mode if the provider rejects the format. The graph retries structured output repair up to `structuredOutputRepairAttempts` (0..5) when the response does not match the schema.
- If the server rejects a generation parameter (for example frequency/presence penalties or seed are unsupported), leave those fields blank; the runtime omits blank parameters.

Media input gates: if a model's architecture input modalities include `image`, image attachments can be delivered to it; otherwise the runtime reports `model has no image input` rather than silently dropping the image. Set **Input → Image** on vision-capable local models.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Discovery fails with a connection error | Ollama/OpenAI-compatible server is not running or not reachable from the server host; verify URL from the host, not just your laptop. For `openai-compatible`, **Base URL** is required; omitting it produces `openai-compatible requires apiUrl`. |
| Discovery returns an empty list on a valid server | `fetchListedModels` treats 404, 405, and 501 as an empty list. Add the model manually with **Add model**. |
| Model runs fail with `model <name> has no context window set` | Fill **Context** in the model editor (or set a node `contextWindowTokens` override in the graph). |
| Model returns errors about unknown parameters | The model metadata advertises a feature/parameter your server does not support (or vice versa); edit **Features** and leave generation knobs blank. |
| Tools never execute | Model lacks tool training/template support; verify with **Test model** or a local tool-calling prompt, and check that tools are enabled on the node/pack. |
| Embedding/vector indexing fails | Ensure the model was attached with kind `embed` (Ollama: discovered from `embedding` capability) and the source's embed provider/model names match the provider and model exactly. If the model was disabled or renamed, re-pin and reindex. |
| First local embed batch is slow | Loading a local embedding model can take tens of seconds; subsequent batches are faster if the server keeps the model loaded. Large files create many 1200-character chunks (with 150 overlap) — add them to `.harnesysignore` or use the FTS backend. |
| `vector` search rejects chunks from another model | Embed model changed since indexing; run **Reindex all** on the source. |

Use **Test model** to distinguish provider connectivity, model availability, and capability problems per kind. Probe errors are returned as `ok: false` with a clipped `detail` message. See [Providers](/models/providers/), [Model roles](/models/roles/), and [Troubleshooting models](/troubleshooting/models/).
