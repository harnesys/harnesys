---
title: "Providers"
order: 1
description: "Supported drivers and endpoints, adding providers, vault-backed keys, rate limits, model discovery and attachment, and provider import/export."
---

# Providers

Providers are configured per organization at **Settings → Integrations → Providers**, or through `GET/POST/PATCH/DELETE /orgs/:orgId/providers`. Provider names are unique within an organization.

## Supported providers

The driver determines the SDK/HTTP mechanism, default base URL, model discovery adapter, and capability support (see [Model roles](/models/roles/) for the ability matrix). Driver labels are shown in the provider form's driver picker.

| Driver | UI label | Default base URL | Notes |
| --- | --- | --- | --- |
| `openai` | OpenAI | `https://api.openai.com/v1` | Native OpenAI SDK for chat, embeddings, image, speech, transcription |
| `openai-compatible` | OpenAI compatible | none | Requires **Base URL**; uses OpenAI-compatible chat/embeddings; discovery requires a URL |
| `anthropic` | Anthropic | `https://api.anthropic.com/v1` | Chat plus Anthropic embedding endpoint; automatic prompt-cache breakpoints |
| `openrouter` | OpenRouter | `https://openrouter.ai/api/v1` | OpenAI-compatible chat; OpenRouter decision transport; catalog has pricing/limits |
| `google` | Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | Chat and embeddings |
| `groq` | Groq | `https://api.groq.com/openai/v1` | OpenAI-compatible chat; speech/transcription over OAI mechanism; static voice list |
| `mistral` | Mistral | `https://api.mistral.ai/v1` | Chat/embeddings; speech uses Mistral mechanism (`voice_id` default, forces WAV unless configured otherwise) |
| `xai` | xAI | `https://api.x.ai/v1` | Chat/embeddings |
| `together` | Together | `https://api.together.xyz/v1` | OpenAI-compatible chat; image capability |
| `kimi` | Kimi | `https://api.moonshot.ai/v1` | Endpoint presets: Pay-as-you-go International/China and Coding Plan International/China |
| `zai` | Z.ai | `https://api.z.ai/api/paas/v4` | OpenAI-compatible; image/speech/transcription; static voice list |
| `ollama` | Ollama | `http://localhost:11434` | Local; `/api/tags` and `/api/show` discovery/autofill; embeddings supported |
| `ollama-cloud` | Ollama Cloud | `https://ollama.com` | Hosted Ollama; requires API key (sent as Bearer on chat, embeddings, discovery, and autofill); same discovery/autofill and embedding support |
| `nvidia` | NVIDIA | `https://integrate.api.nvidia.com/v1` | OpenAI-compatible |
| `cerebras` | Cerebras | `https://api.cerebras.ai/v1` | OpenAI-compatible |
| `minimax` | MiniMax | `https://api.minimax.io/v1` | SDK driver; automatic prompt-cache breakpoints |
| `xiaomi` | Xiaomi MiMo | `https://api.xiaomimimo.com/v1` | OpenAI-compatible chat; speech/transcription over OAI mechanism |
| `qwen` | Qwen (Alibaba) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | Alibaba endpoints; Bailian System One decision transport; DashScope image |
| `alibaba` | Alibaba | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | Same endpoints and capabilities as Qwen |
| `deepseek` | DeepSeek | `https://api.deepseek.com` | SDK driver |

Kimi exposes four endpoint presets (Pay-as-you-go International/China, Coding Plan International/China). Alibaba/Qwen expose seven presets: Singapore, US (Virginia), China North 2 (Beijing), China (Hong Kong), Germany (Frankfurt), Japan (Tokyo), and Token Plan (Singapore). Frankfurt and Tokyo use a workspace-dedicated host (`https://{WorkspaceId}.eu-central-1.maas.aliyuncs.com/compatible-mode/v1` and `…ap-northeast-1…`); the form asks for the **Workspace ID** (Model Studio console → Workspace Management → API Host) and blocks saving until it is filled. Subscription plans use dedicated keys and keys only work in the region that issued them; the endpoint picker shows this warning. **Custom** is always an option in the endpoint picker and switches to a free-form **Base URL** field.

## Adding a provider

Click **Add provider** (or the **Add provider** card) to open the dialog:

| Field | Validation / behavior |
| --- | --- |
| **Name** | Required trimmed non-empty string; blocked when empty in UI; server rejects empty names |
| **Driver** | One of the 20 drivers above; changing driver resets the endpoint selection |
| **Endpoint** / **Base URL** | Preset picker when the driver has multiple endpoints or a default; **Custom** allows any URL. `openai-compatible` requires a URL |
| **Concurrent requests** | Optional positive integer; blank means unlimited. Caps concurrent *completion* requests only |
| **API key** | Optional; stored in the vault as a secret and referenced as `secret:<name>` (see below) |
| **Headers** | Optional `Name: value` lines; stored as a JSON map on the provider and sent with provider requests |

The dialog's **Add provider** button stays disabled until name is present, the endpoint has no unresolved `{WorkspaceId}` placeholder, concurrency is either blank or a positive integer, and headers are either blank or valid `Name: value` lines. The provider is created enabled unless **Enabled** is specified as false through the API. Headers are also accepted by the REST create/update bodies (`headers`), preserved by export/import, and editable in the provider side sheet (invalid lines show an `Invalid headers` toast and revert).

The provider side sheet (**Manage**) shows **Enabled** with the description "Turn off to stop agents from using this provider's models. Nothing is deleted.", then **Connection** fields (driver, endpoint/base URL, API key, concurrent requests, provider rate limits, headers), the models section, and **Delete provider** ("Its attached models are removed. Agents that use them cannot start new runs until another model is chosen."). Provider changes save automatically.

## API keys and base URLs

- API keys are never returned by the API. A provider view reports `hasKey` and, when linked to a vault secret, `apiKeySecretName`; the UI shows either **Linked vault secret: `secret:<name>`** with a link to **Settings → Secrets** or **Key is stored in the org vault. Opening Providers migrates legacy keys automatically.** When no key is stored, no hint is shown.
- On create/update, a non-empty key is written to the vault under a derived or supplied secret name (`slugVaultName(providerName, first8OfProviderId)` with collision suffixes `-2`, `-3`, …) and the provider row stores `secret:<name>`. Rotating that secret in the vault updates every provider that references it. Listing/fetching providers and exporting them migrates legacy per-provider vault keys into named secrets.
- A provider without a key is valid for local endpoints that do not require authentication. The server resolves the key by reading the linked vault secret (or legacy key) at call time; if the linked secret is missing or empty, no authorization header is sent.
- Base URL precedence per driver: the provider's `apiUrl` if set; otherwise the driver default from the catalog (for `openai-compatible`, a missing URL makes it fail discovery; for `ollama` and `ollama-cloud`, chat and embeddings append `/v1` if the configured URL does not already end in `/v1`, discovery appends `/api/tags` to `apiUrl`, and `/api/show` strips a trailing `/v1` and uses the native API).
- Headers stored on the provider are merged with authorization headers on requests. For OpenAI-compatible/SDK drivers the key-derived `Authorization: Bearer <key>` is applied first and stored headers are applied after, so a stored `Authorization` header overrides it. Ollama autofill (`/api/show`) lower-cases stored header names and applies them after the key-derived Bearer header; Ollama discovery (`/api/tags`) merges stored headers after it with their original names.

## Limits on a provider

The provider sheet exposes:

- **Concurrent requests** — positive integer or unlimited. This caps concurrent completion requests per provider; embedding, image, speech, and transcription calls are not counted and never pass through the concurrency gate.
- **Provider rate limits** — `Requests/min` (`rpm`), `Requests/day` (`rpd`), `Tokens/min` (`tpm`), `Tokens/day` (`tpd`). Blank clears a field. These are enforced by Harnesys before each call; `Invalid rate limit` toast resets invalid input. A model's own rate limits override provider values field by field; an agent's generation `modelLimits` replaces both entirely. Details in [Usage and costs](/models/usage/).

## Model discovery

Open a provider and use the **Models** section:

1. **Discover** calls the driver's model-listing adapter (for example OpenAI-compatible `GET /models`, Ollama `GET /api/tags`, OpenRouter catalog, Google, Anthropic, Mistral, etc.). Results appear under **From provider** unless already attached. A discovery error is reported by the API call; the section shows an empty-state hint "Discover to list what the provider returns, then attach the ones you want." until rows exist.
2. **Search models** filters the combined attached + discovered rows by name.
3. **Attach** on a discovered row creates the model record with the discovered kind and metadata. Non-supported kinds show **Soon** and the button is disabled; the API also rejects creating/updating to an unsupported supported-list gap with `model kind "<kind>" is not supported yet`.
4. **Add model** opens the manual dialog for a model the provider does not list. The dialog name field is required; kind is required; metadata fields are validated by the form schema (pricing requires input, and output with input unless embed/decision; embed supports only max input tokens and a per-token price).
5. Edit (pencil) opens **Edit model** / **Fill model fields**. For saved models it calls `PATCH .../models/:modelId`; for unsaved discovered rows, **Attach** saves the merged metadata first. **Detach** confirms and deletes the model record.

Model metadata fields in the editor:

| Field | Applies to | Notes |
| --- | --- | --- |
| **Kind** | all | `chat`, `embed`, `decision`, `image`, `audio`, `rerank`, `speech`, `transcription`, `video`; unsupported ones cannot be attached |
| **Description** | all | Free text |
| **Context** / **Max Output** | all non-embed/decision kinds (chat, image, speech, transcription, etc.); embed shows **Max input tokens** | Schema stores `context_length` and `top_provider.max_completion_tokens` |
| **Input (Prompt)**, **Output (Completion)**, **Input (Cache Hit)** | all non-embed/decision kinds (embed: **Price / token**) | UI labels prices as USD per 1 token (e.g. `0.000002`); API stores strings in the model's pricing metadata and usage computes per 1M internally. Pricing fields must be filled consistently with the output field |
| **Context** (decision) | decision | Description notes Bailian decision models need the workspace API URL in provider settings |
| **Model rate limits** | all | `rpm`, `rpd`, `tpm`, `tpd`; blank inherits provider values per field |
| **Concurrent requests** | chat, decision only | Upper bound is also constrained by provider max concurrency; other kinds show "other kinds never pass through the concurrency gate" |
| **Modalities** | all except embed (decision output fixed **Decisions**) | Input/output toggles: Text, Image, Audio, Video, File |
| **Features** | all non-embed/decision kinds (hidden for embed and decision) | Function Calling (`tools`), Structured Output, Streaming, Reasoning, Prompt Cache. Toggling features updates `supported_parameters` on save |
| **Effort Levels** | chat with Reasoning feature | `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. Discovered/autofilled `reasoningMandatory` metadata removes `none` from selectable efforts and rejects setting it |
| **Speech** | speech | Response format (`mp3`, `pcm`, `wav`, `opus`, `aac`, `flac`), voice field name, PCM sample rate (default placeholder 24000), and a voices catalog fetched from the provider or added manually (`name`, `id`, optional JSON string params) |
| **Manual price** | saved models | USD per 1M input/output tokens; when enabled it overrides catalog pricing in all spend calculations |

Shortcuts in the editor:

- **Autofill from OpenRouter** — enter an OpenRouter model id; fetches the public OpenRouter catalog, matches by id (or canonical slug / variant-stripped id), fills description, limits, prices, modalities, features, and efforts while keeping speech/rate limits/maxConcurrency. Ambiguous matches show "Metadata synced (check the model id)".
- **Autofill from Ollama** — available when the provider driver is `ollama` or `ollama-cloud`; calls `POST /api/show`, filling kind (embedding vs chat), context length from `*.context_length`, vision input modality, tools/structured/thinking supported parameters, and effort levels from `thinking.values`/`default` (boolean thinking maps to `high`/`none`; missing `none` sets `reasoningMandatory`).
- **Test model** — calls `POST .../models/probe` with the current form draft. The probe exercises the model by kind:
  - chat: `Reply with the single word OK.` (max 64 output tokens)
  - embed: embeds `harnesys model probe`
  - decision: boolean question `Is this state a model health check?`
  - image: small dot prompt
  - speech: `Harnesys model check.`
  - transcription: 1 second of silent 16 kHz WAV
  The result shows `ok` / `Probe failed`, duration, and summary/detail. The probe must be run against a saved provider; successful calls are recorded as usage purpose `model.probe`.

Unsupported kinds cannot be probed (`Kind <kind> cannot be probed yet`). Models marked unsupported in pickers show the **soon** chip; rows missing required metadata get warning icons for **Incomplete** (`Context` for chat-like models without a context window; `Input / output cost` / `Price / token` when discovery reports pricing missing). The verified badge is currently always treated as verified in the UI.

## Enabling models

There is no per-model enable switch. A model is available when it is attached to an enabled provider. Toggling **Enabled** off on the provider hides its models from agent selectors and makes run-time resolution fail with `provider <name> is disabled`; nothing is deleted and toggling it back restores access. Deleting a model detaches it while agents that reference it keep the stale reference and fail until the model is re-attached or the node is changed. Deleting a provider deletes its record and attached models and clears any legacy provider key; a named vault secret linked through `secret:<name>` is not deleted automatically, so remove it in **Secrets** if it is no longer used. Existing graph nodes that referenced deleted models must be updated. Provider deletion calls `DELETE /orgs/:orgId/providers/:id`.

Use **Default model for new agents** to seed newly created agents: `resolveOrgDefaultModelRef` loads org settings `defaultModelId`, fails with `Set a default model in Settings → Integrations → Providers before creating agents or graph nodes` when unset, and validates that the model, its provider, and an enabled provider still exist. Editing that selector writes `defaultModelId` through the org settings API.

## Import and export

**Export** downloads `harnesys-providers.json`:

```json
{
  "version": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "providers": [
    {
      "name": "OpenAI",
      "driver": "openai",
      "apiUrl": "https://api.openai.com/v1",
      "apiKey": "secret:openai",
      "headers": {},
      "enabled": true,
      "maxConcurrent": 4,
      "rateLimits": { "rpm": 60 },
      "models": [
        { "name": "gpt-4.1", "kind": "chat", "metadata": { "context_length": 1000000 } }
      ]
    }
  ]
}
```

Export runs the vault migration first; `apiKey` is written as `secret:<name>` when a named vault secret exists. Plaintext keys are never included in export output. (`GET /orgs/:orgId/providers/export` returns the same bundle; the UI file is pretty-printed JSON.)

**Import** reads a JSON bundle (UI accepts `application/json,.json`) and posts it to `POST /orgs/:orgId/providers/import`. Behavior:

- Providers are matched by **name**. Existing providers are updated (driver, base URL, headers, enabled, maxConcurrent, rateLimits) and counted as updated; new ones are created and counted as created.
- API key handling: `secret:<name>` stores that vault reference on the provider (the secret must exist in this organization's vault or the key resolves to none); any other non-empty string is written into this organization's vault and stored as a new secret reference.
- Models are matched by name within each provider. Existing models get kind/metadata updated; new ones are inserted. Counts are returned as `providersCreated`, `providersUpdated`, `modelsCreated`, `modelsUpdated` and shown in the toast `providers: X created, Y updated; models: A created, B updated`.
- Invalid JSON or a schema mismatch (for example wrong `version`) shows **Import failed**. Providers not present in the bundle are left untouched.

See the [Models REST API](/api/rest/models/) for request/response schemas and [Secrets](/security/vault/) for vault behavior.
