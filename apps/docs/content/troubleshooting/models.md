---
title: "Models and providers"
order: 4
description: "Diagnose provider authentication failures, empty model discovery, missing tool calls, context-window limits, and local Ollama issues."
---

# Models and providers

Providers are configured in **Settings → Providers** with a driver, endpoint URL, API key (stored in the org Secrets/Vault as `secret:<name>`), optional headers (edited as `Name: value` lines in the provider add dialog and side sheet, or sent as a `headers` map over the REST API), concurrency limit, and per-provider rate limits. Models attached to a provider carry kind (`chat`, `embed`, `decision`, image/audio kinds), context window, max output, pricing, modalities, features, effort levels, and per-model rate limits. The project default chat model is chosen on the same page; agents pick models on graph nodes. See [Providers](/models/providers/), [Model settings](/models/settings/), and [Models and context](/agents/context/).

## Auth errors

Provider rejections surface as run failures with `Provider error (<status>, <provider>): <cause>. <hint>` (message truncated to 500 characters) and code `provider_unauthorized` for HTTP 401/403, `provider_rate_limited` for 429/rate-limit errors, `provider_unavailable` for 5xx, and `provider_error` otherwise. Media/audio adapters wrap failures as API error `MODEL_PROVIDER_ERROR` with message `model provider request failed (<driver>/<model>, HTTP <status>): <body preview>`; status is 422 for 4xx provider responses and 502 otherwise, or `no response` when no status is available.

| Check | What to look for |
| --- | --- |
| Key present | The provider sheet shows **No key yet. The key is stored in the vault as a secret and never shown again.** if no key exists. Paste a key or link `apiKeySecretName` to an existing secret in **Settings → Secrets**. Rotating that secret updates every provider that references it. |
| Key source | A legacy inline key is migrated to the vault when the provider is opened. A missing/deleted Vault secret yields `Secret "<name>" is missing.` / `Secret store is locked` rather than a provider request; see [Vault secrets missing](/troubleshooting/approvals/#vault-secrets-missing). |
| Driver and URL | Each driver has a default endpoint (for example `https://api.openai.com/v1`, `https://api.anthropic.com/v1`, `https://openrouter.ai/api/v1`, `http://localhost:11434` for Ollama). `openai-compatible` has no working default and requires an explicit `apiUrl`; a wrong host/version path returns 404/401. |
| Provider disabled | Disabled providers are skipped by model resolution (`model_unresolved`) and by embedding/decision model auto-selection. Enable the provider in the provider card. |
| Local model auth | `ollama` normally needs no API key; `ollama-cloud` requires an API key, sent as `Authorization: Bearer <key>` on chat, embeddings, `/api/tags`, and `/api/show`. Stored headers can add or override auth headers; a stray `Authorization` header or key against an unauthenticated local Ollama may be rejected depending on its configuration. |
| Test the model | Edit a model and press **Test model**. A failure shows `Probe failed` with the first 400 characters of the provider error under the button; the toast `Model test failed` appears if the probe request itself fails. `Save the provider first` means the provider is still unsaved; `Fill in the model fields first` means the draft is incomplete. |

Retries: only rate-limit/429 and 5xx errors retry automatically, with schedules 10s/20s/40s/80s/160s/300s for rate limits and 2s/4s/8s/16s/32s/60s for server errors, respecting `Retry-After`/`retry-after-ms`/`x-ratelimit-reset` up to 600 seconds. 401/403, 400 validation, and exhausted quota errors fail without retrying. A failed request shows a retry stream event/message such as `Rate limited (429, <provider>): <cause> Retrying 1/6 in 10s.` or `Provider unavailable (503): ...`. `providerRetryAttempts` is the total attempt count including the first request: `1` disables retries, `2` allows one retry, and blank uses the full 6-retry schedule.

## Model discovery

**Discover** in the provider sheet calls the driver's listing endpoint using the provider `apiUrl`, resolved key, and headers. Failures:

- `openai-compatible requires apiUrl` — the provider has no endpoint URL.
- `discover failed: <status>` — the listing endpoint returned a non-OK status other than 404/405/501 (commonly 401/403 from a bad key, or 429/5xx from the provider). 404, 405, and 501 are treated as "no listing endpoint" and return an empty list instead of an error.
- Raw network errors (DNS, TLS, timeout, refused) are propagated from the fetch and fail discovery.
- `unknown driver <driver>` — the stored driver is not in the supported driver list.
- Ollama model autofill: `autofill from Ollama is only available for ollama providers` and `Ollama has no details for model <name>` come from the `/ollama-info` endpoint, which reads `/api/show` on the Ollama host.

If discovery returns nothing, confirm the provider endpoint answers with the same credentials (for example `curl <apiUrl>/models` with the key), or add the model manually with **Add model**. OpenRouter lookup helpers also match models against the OpenRouter catalog, but a lookup failure leaves manual entry available. The model list is filtered/searchable in the sheet; **Discover** does not overwrite already attached models.

## Tool calling

- **Agent never calls tools.** Verify the model is a chat model with tool support and that the agent actually has tools granted for this run (deferred tools require `load_tools`; see [Agents and runs](/troubleshooting/agents/#tool-errors)). Some OpenAI-compatible endpoints stream text but never emit tool-call deltas. Harnesys downgrades a provider finish reason of `tool-calls` with zero parsed calls to `stop`, so the run ends with the text response and no tool step; if the model claims a tool call with malformed JSON args, parsing falls back or fails according to `tool-call-args` handling. Switch to a model/provider that emits structured tool calls, or test with **Test model**.
- **Structured output.** When a node declares an output schema, drivers with native structured output use it; others use a forced tool-call fallback. Invalid structured output triggers repair attempts (default 5, `structuredOutputRepairAttempts`); after the limit, runs fail with `structured output invalid after N repair attempt(s): <error>` / code `structured_output_invalid`. Each repair emits a `structured_output_invalid` retry event. Reduce schema complexity or raise repair attempts.
- **Unknown or unavailable tools.** The model receives `tool not found ...` messages (deferred, not granted, permission denied, runtime unavailable, misconfigured, nearest matches) and must not retry them; see the table in [Agents and runs](/troubleshooting/agents/#tool-errors).
- **Tool result errors.** Tool exceptions are returned to the model as error tool messages; check the tool's own input/connection rather than the provider.
- **No context window errors.** Missing model context metadata fails the run before calling the provider; see next section.

## Context limits

- **Run fails immediately:** `model <name> has no context window set; set it in project settings or on the node model generation` (code `model_context_window_missing`). Add `context_length` to the model in the provider catalog or set `generation.contextWindowTokens` on the node/agent.
- **Provider rejects the request for size:** a 400/413 whose message/name/code mentions `context`, `token`, `length`, or `too many` is treated as context overflow. The engine attempts one forced compaction and retries the step; if compaction does not shrink history the run fails with `context overflow: forced compaction did not shrink history`, or continues failing with the provider error. Lower `maxTokens` (output reserve), reduce large tool results/attachments, or set a smaller/larger `contextWindowTokens` that matches the real model window.
- **Output truncation:** when the model stops at its output token limit, the run fails with `output limit exceeded: the answer was cut off` (closing phase) or, in a workflow LLM step, `llm "<node>" output was truncated by the model output token limit...`. Raise `generation.maxTokens` within the model's supported max or shorten the prompt; reasoning tokens count toward the output limit.
- **Compaction disabled notes:** `Compaction is disabled: Max tokens reach the model context window...` and `Compaction is disabled: the context window of this model is unknown...` — adjust max tokens or provide the context window. Full details are in [Compaction issues](/troubleshooting/agents/#compaction-issues) and [Models and context](/agents/context/).

## Local models

- **Ollama endpoints.** Driver `ollama` defaults to `http://localhost:11434`; `ollama-cloud` defaults to `https://ollama.com`. Chat calls normalize the base URL to `<apiUrl>/v1` (OpenAI-compatible), adding `/v1` if missing. Discovery and autofill use the native Ollama API at `/api/tags` and `/api/show`, so `apiUrl` should be the Ollama root (not `/v1`) for listing/autofill.
- **Reachability from the host.** The URL is resolved by the host process. In Docker, `localhost` is the container itself; use the host gateway address or a LAN address, and make sure Ollama listens on an interface the container can reach. On the desktop, the sidecar runs on the same machine, so `http://localhost:11434` works if Ollama listens on loopback.
- **Model present and loaded.** Pull the model (`ollama pull <name>`) and confirm it appears in discovery. A first request loads the model and can take tens of seconds; the knowledge status hint notes that local Ollama vector indexing can have a ~20-second cold start and expects `keep_alive=10m`. Set `OLLAMA_KEEP_ALIVE` or equivalent on the Ollama server if requests time out on load. Provider stream idle timeout (`streamIdleTimeoutMs`, default 300000 ms) and the model stall watchdog (default 120s) can still abort a genuinely hung stream.
- **Embeddings.** A model used for vector search or memory must be attached with kind `embed` under an enabled provider (for example an Ollama embedding model). Chat-only models are ignored by embedding resolution; see [Embedding errors](/troubleshooting/knowledge/#embedding-errors).
- **No key vs unexpected key.** Ollama accepts requests without a key; if you set one, the host sends `Authorization: Bearer <key>`, which an unauthenticated local Ollama ignores (some proxies may reject it). `ollama-cloud` requires a real key; without one no auth header is sent and the hosted API rejects the request. Stored provider headers are merged after the key-derived header and can override or add auth headers.
- **Connection failures** appear as `provider_unavailable`/`no response` or fetch errors in the model probe/run; verify `curl <apiUrl>/api/tags` from the host container or machine first.
