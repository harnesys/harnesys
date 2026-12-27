---
title: "Models and providers API"
order: 10
description: "REST endpoints for LLM providers, provider models, import/export, discovery and probes, image generation, speech, transcription, and voices."
---

# Models and providers API

Paths are relative to the API base (`/api` by default). All routes require a session (`Authorization: Bearer <token>`) through the global guard and take the organization from `/orgs/:orgId` (with an optional matching `X-Org-Id` header). The controllers in this group do not attach an organization guard themselves; organization scope comes from the path segment. See [Models](/models/) for configuration concepts and [Authentication](/api/auth/) for sessions.

## Providers

A provider is stored per organization with `id`, `name`, `driver`, optional `apiUrl`, `headers` (string map, `{}` when empty), `enabled`, `maxConcurrent` (positive integer or `null`), `rateLimits` (`{ rpm?, rpd?, tpm?, tpd? }`), and `models[]`. API keys are never returned: `ProviderPublic` exposes `hasKey` and `apiKeySecretName`. When `apiKey` is supplied on create/update it is stored in the org vault as a secret named `apiKeySecretName` or an auto-generated slug; the `apiKey` column keeps a `secret:<name>` reference. Legacy keys are migrated to vault references on export.

Supported `driver` values: `openai`, `openai-compatible`, `anthropic`, `openrouter`, `google`, `groq`, `mistral`, `xai`, `together`, `kimi`, `zai`, `ollama`, `ollama-cloud`, `nvidia`, `cerebras`, `minimax`, `xiaomi`, `qwen`, `alibaba`, `deepseek`.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| GET | `/orgs/:orgId/providers` | — | `ProviderPublic[]` |
| POST | `/orgs/:orgId/providers` | `name`, `driver`, `apiUrl?`, `apiKey?`, `apiKeySecretName?`, `headers?` (string map), `enabled?`, `maxConcurrent?`, `rateLimits?` | `201` `ProviderPublic` |
| GET | `/orgs/:orgId/providers/:id` | — | `ProviderPublic` |
| PATCH | `/orgs/:orgId/providers/:id` | Any of `name`, `driver`, `enabled`, `apiUrl` (nullable), `apiKey` (nullable), `apiKeySecretName` (nullable), `headers` (string map; `{}` clears), `maxConcurrent` (nullable), `rateLimits` (nullable) | `ProviderPublic` |
| DELETE | `/orgs/:orgId/providers/:id` | — | `204` |
| POST | `/orgs/:orgId/providers/:id/discover` | — | `{ found: DiscoveredModel[] }` fetched from the provider |
| POST | `/orgs/:orgId/providers/:id/ollama-info` | `name` | `DiscoveredModel` details for an Ollama model |
| POST | `/orgs/:orgId/providers/:id/models/probe` | `name`, optional `kind` (default `chat`), optional `metadata` | `ProviderModelProbeResult` (`ok`, `kind`, `durationMs`, `summary`, optional `detail`) |
| POST | `/orgs/:orgId/providers/:id/models` | `name`, optional `kind` (default `chat`), optional `metadata` | `201` `ProviderModelPublic` |
| PATCH | `/orgs/:orgId/providers/:id/models/:modelId` | `name?`, `kind?`, `metadata?` | `ProviderModelPublic` |
| DELETE | `/orgs/:orgId/providers/:id/models/:modelId` | — | `204` |

Model `metadata` may include `rateLimits` (`rpm`, `rpd`, `tpm`, `tpd`) and `maxConcurrent`; arbitrary metadata from discovery is preserved. `ProviderModelPublic` includes model hints (`missing` fields, `verified`, `efforts`, context window, unit cost), timestamps, and the model `kind` as a string.

### Export and import

`GET /orgs/:orgId/providers/export` returns a `ProviderExportBundle`:

```json
{
  "version": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "providers": [
    {
      "name": "OpenAI",
      "driver": "openai",
      "apiUrl": "https://api.openai.com/v1",
      "apiKey": "secret:openai-prod",
      "headers": {},
      "enabled": true,
      "maxConcurrent": 4,
      "rateLimits": { "rpm": 60 },
      "models": [{ "name": "gpt-example", "kind": "chat", "metadata": {} }]
    }
  ]
}
```

Exported `apiKey` values are vault references (`secret:<name>`), not plaintext. `POST /orgs/:orgId/providers/import` takes `{ version: 1, exportedAt?, providers: [...] }` and merges by provider name: existing providers are updated (driver, URL, headers, enabled, concurrency, rate limits), new providers are created. A plaintext or `secret:` `apiKey` in the bundle is applied to the provider; models are matched by name and created or updated. Response: `{ providersCreated, providersUpdated, modelsCreated, modelsUpdated }`.

## Model execution endpoints

These routes call a configured provider/model directly and record usage in the model-call ledger. They return `400`/`404` for unknown providers/models, `409`/capability errors when the driver does not support the requested capability (`UNSUPPORTED_CAPABILITY`, e.g. `model kind "image" is not supported for driver "..."`, `VOICE_CATALOG_UNSUPPORTED`), and provider failures with their upstream message.

| Method | Path | Key inputs | Response |
| --- | --- | --- | --- |
| POST | `/orgs/:orgId/model-execution/image` | `provider`, `model`, `prompt`; optional `size`, `negativePrompt`, `seed` (0–2147483647) | `{ base64, mimeType, usage? }` (HTTP `200`) |
| POST | `/orgs/:orgId/model-execution/speech` | `provider`, `model`, `text`; optional `voice` | Raw audio bytes with the provider's `content-type` |
| POST | `/orgs/:orgId/model-execution/transcription` | `provider`, `model`, `audioBase64`; optional `mimeType`, `language` (2–16 chars), `prompt` (≤1000) | `{ text, durationInSeconds? }` |
| GET | `/orgs/:orgId/model-execution/voices` | Query `provider`, `model` | `{ voices: [{ id, name }] }` |

Image parameters are validated against model capabilities: if a model declares supported sizes, an unsupported `size` is rejected; `negativePrompt` and `seed` are rejected when the model does not support them. Usage for image calls defaults to `{ images: 1 }` when the provider does not report usage.

## Catalog

`GET /catalog` (authenticated session, not org-scoped) returns the Studio model-provider catalog: `{ drivers: [{ id, defaultUrl, endpoints: [{ id, label, apiUrl, group? }] }] }`. Each driver includes its default base URL; providers with regional or plan endpoints (for example `kimi`, `alibaba`, `qwen`) list multiple named endpoints with API URLs and optional groups. `openai-compatible` has an empty default URL because the user supplies the URL.

For provider/model settings and how the UI presents these fields, see [Providers](/models/providers/). Usage totals and repricing are documented under [Organizations and settings API](/api/rest/org/#capacity-usage-and-limits).
