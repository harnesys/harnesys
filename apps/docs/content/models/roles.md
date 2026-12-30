---
title: "Model roles"
order: 3
description: "Where each model kind is selected: default model seeding, the org decision model, embeddings, image, speech and transcription models, and voice catalogs."
---

# Model roles

Every model attached to a provider has a `kind` that determines the role it can play and the UI/API that selects it. See [Providers](/models/providers/) for adding and attaching models and [Agent model settings](/models/settings/) for per-node chat settings.

## Organization default

**Default model for new agents** is a seeding setting, not a runtime default:

- Stored in org settings as `defaultModelId` and edited on **Settings → Integrations → Providers**.
- Used only by `CreateAgent` when a newly created agent's graph has model-bearing nodes with no model. `resolveOrgDefaultModelRef` requires a non-empty `defaultModelId`, an existing model, an existing provider, and an enabled provider; otherwise creation fails with one of:
  - `Set a default model in Settings → Integrations → Providers before creating agents or graph nodes`
  - `The project default model no longer exists; pick another in Settings → Integrations → Providers`
  - `The provider for the project default model no longer exists; pick another in Settings → Integrations → Providers`
  - `Provider <name> is disabled; enable it or pick another default model in Settings → Integrations → Providers`
- Existing agents are never re-pointed. Imported or created graphs that already have a model on every modelable node do not need a default model.

## Decision model

Decision models produce typed answers (boolean probabilities, choices, scores, boxes) instead of free text. They are used by:

- **Memory promotion triage** (`memory.triage`): the org decision model (pinned in **Settings → Memory**, otherwise the first attached decision model on an enabled provider) evaluates promotion candidates. See [Organization memory](/knowledge/org-memory/).
- **Agent graph routers:** a `control:route` node can pin a decision or chat model, or select **Org decision model (System One)**. The org option resolves through the run's `decisionModel()` callback: the org decision pin if its kind is `decision`, else the first enabled provider's attached decision model. If none exists, routing fails with `model_unresolved` (or takes the default edge when **Fallback on error** is enabled). A pinned chat router answers via structured output and self-reported confidence; a decision router uses calibrated probabilities and enforces `minConfidence`.
- **Decision pack** (`decide` tool): defaults to the org decision model; the pack settings can pin another decision model for the agent. The runtime verifies the resolved model has `kind: "decision"` and otherwise errors with `model <provider>/<model> is kind <kind>, not decision: set Kind to Decision on the model editor or pin a decision model in the Decision pack settings`. With no decision model configured: `org <orgId> has no decision model configured: attach a provider model of kind Decision in Settings → Integrations → Providers, then retry`.
- **Workflow decision nodes:** a decision step uses the org decision pin (or first decision model) when no model is specified, and requires the binding to have `kind: "decision"`.
- **Auto mode:** the permission-request classifier resolves its pinned model (`decision` or `chat`) from organization settings or the agent override; without a pin it prefers the first decision model, then the organization default chat model, then any chat model, and fails closed to asking a person when no usable model exists. Chat classifiers run with `effort: none` unless the model requires reasoning.
- **Content guard:** screen checks (`guard.tool_output`, `guard.external_event`, `guard.trigger_event`, `guard.memory_fact`, `guard.skill`) resolve the guard policy's own `modelId` if set, otherwise the first attached decision model on an enabled provider; if no usable decision model resolves, the guard is skipped rather than blocking the content.

Decision transport support depends on the provider driver (`DRIVER_CAPABILITIES`). Only OpenRouter and Alibaba/Qwen expose decision transports; other drivers report `no decision transport` in the Decision pack picker.

| Driver | Decision mechanism | Question types | Image state | Max questions per request |
| --- | --- | --- | --- | --- |
| `openrouter` | `openrouter` | `boolean`, `choice`, `score` | Yes | 16 |
| `alibaba`, `qwen` | `typesafe` (Bailian System One) | `boolean`, `choice`, `score`, `box` | Yes | 16 |
| other drivers | `none` | none | no | 16 |

Bailian (typesafe) requires the workspace gateway URL on the provider (`https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1` style), which the Decision pack settings validate and show as an error when the provider API URL is empty. Decision models need a **Context** value and pricing fields; the editor allows output price `0` and hides output modalities (fixed **Decisions**).

## Embedding model

Embedding models (`kind: "embed"`) are used by two independent features:

| Feature | Model selection | Notes |
| --- | --- | --- |
| Knowledge vector index and query | Per source: `embedProvider` + `embedModel` in the source's Knowledge settings | Must be explicitly set for `backend: "vector"`; no org auto-fallback |
| Memory facts projection, search, backfill | Org **Settings → Memory** embedding pin; **Auto** picks the first available embedding model among enabled providers | Facts store per-fact model name; changing the model marks facts stale until reindexed |

Both record usage with kind `embed` and purposes `knowledge.embed` and `memory.embed`. The embedding model is resolved by provider name and model name; the provider must be enabled, the model must exist and have kind `embed`, and an API key must resolve from the vault if the provider needs one. Embedding drivers supported by the SDK bundle include `openai`, `anthropic`, `google`, `mistral`, `xai`, `minimax`, `alibaba`/`qwen`, `deepseek`, `openai-compatible`, `ollama`, `ollama-cloud`, `openrouter`, `groq`, `together`, `cerebras`, `nvidia`, `zai`, and `xiaomi`; `kimi` explicitly throws `driver kimi does not provide embedding models`. Embedding fields: **Max input tokens** and **Price / token** (stored as `prompt` pricing with completion `0`).

## Image models

Image generation (`kind: "image"`) is available through:

- The **Image** agent pack (`image_generate` tool). Pack settings choose an image model: default **First available** picks the first image model on an enabled provider in catalog order; picking a model pins `spec.provider` + `spec.model` for that agent. The tool asks for a detailed English prompt, saves the generated image as a thread attachment artifact, returns its path, and attaches it to the chat. Size rejections include the supported sizes when the port knows them and suggest omitting `size` to use the model default.
- `POST /orgs/:orgId/model-execution/image` with `{ provider, model, prompt, size?, negativePrompt?, seed? }`. Response is `{ base64, mimeType }`. Usage is recorded with kind `image`, purpose `image.generate`.

Driver mechanisms for `image`: `openai` (SDK), `openai-compatible`, `openrouter`, `together`, `zai` (OAI fetch), and `alibaba`/`qwen` (DashScope). Other drivers reject with `UnsupportedCapabilityException`.

Parameter capabilities:

| Driver / model | Sizes | `negativePrompt` | `seed` |
| --- | --- | --- | --- |
| `openai` with `gpt-image*` | `1024x1024`, `1024x1536`, `1536x1024`, `auto` | no | no |
| `openai` with `dall-e-3` | `1024x1024`, `1024x1792`, `1792x1024` | no | no |
| `openai` other models | no validation list | no | no |
| `alibaba` / `qwen` (DashScope) | no validation list (`[]`) | yes | yes |
| other OAI mechanisms | no validation list | no | no |

Unsupported optional parameters are rejected before the request (`image model <name> does not support negativePrompt/seed`); size is rejected when a known list exists and the size is not in it. The OpenAI SDK mechanism sends `connection: close` to avoid keep-alive issues. The image probe generates a small dot image for **Test model**.

## Speech and transcription

Speech (`kind: "speech"`, text-to-speech) and transcription (`kind: "transcription"`, speech-to-text) are used by the chat **Audio** settings and the model-execution REST endpoints.

### Chat Audio settings

**Settings → Workspace → Chat → Audio** has two sources chosen independently:

- **Read aloud** — **Browser (built-in)** if the browser supports speech synthesis, or a model source (`provider / model`) from any enabled provider whose driver has a `speech` mechanism and with attached `speech` models. The picker stores the chosen source per organization and remembers an optional voice ID. **Preview** speaks a test sentence using the browser or calls `POST /model-execution/speech` and plays the returned blob. For browser voices there is also a **Speed** picker (`0.75×`, `1×`, `1.25×`, `1.5×`).
- **Dictation** — **Browser (built-in)** if speech recognition is supported, or a model source from enabled providers whose driver has a `transcription` mechanism with attached `transcription` models. It offers a **Dictation test** recorder, a **Recognition language** picker (`System default` = browser locale or model auto-detect; `en-US`, `ru-RU`, `de-DE`, `es-ES`, `fr-FR`, `pt-BR`, `zh-CN`, `ja-JP`), and a **Dictation vocabulary** input (prompt terms, max 1,000 chars) sent to transcription models.

Model sources default to the first available model of that kind when nothing valid is stored.

### REST endpoints

- `POST /orgs/:orgId/model-execution/speech` — body `{ provider, model, text, voice? }`; returns raw audio with the provider's content type. Records usage kind `speech`, purpose `speech.synthesize`, with `{ requests: 1 }` from the adapter.
- `POST /orgs/:orgId/model-execution/transcription` — body `{ provider, model, audioBase64, mimeType?, language? (2..16 chars), prompt? (max 1000) }`; returns `{ text, durationInSeconds? }`. Records usage kind `transcription`, purpose `speech.transcribe`.
- `GET /orgs/:orgId/model-execution/voices?provider=&model=` — returns `{ voices: [{ id, name }] }` for the model.

Both endpoints reject drivers whose mechanism is `none` with `UnsupportedCapabilityException`. Speech configuration on the model record controls request details:

| Speech config | Default | Effect |
| --- | --- | --- |
| `responseFormat` | provider default; Mistral forced `wav` if unset | Sent as `response_format` for OAI fetch mechanisms; passed as output format to the SDK |
| `voiceParam` | `voice`; `voice_id` for Mistral mechanism; SDK/OAI/DashScope/OpenRouter `voice` | Request body field that carries the selected voice ID; a configured value overrides the default |
| `sampleRate` | 24000 | PCM sample rate used when wrapping raw `pcm` in a WAV header; the response content type rate (`rate`, `sample_rate`, `sample_rate_hz`, `rate_hz`) takes precedence, then `sampleRate`, then 24000 |
| `voices` | none | Catalog of voices; each has `name`, `id`, and optional `params` object merged into the request body (for provider-specific parameters) |

Voice resolution: if `speech.voices` is configured and the request names a voice matching an `id` or `name`, that voice is used; if the request omits `voice`, the first configured voice is used; if the catalog is empty, the requested string is sent as both name and id. Request body includes `model`, `input` (text), `response_format` when known, `[voiceParam]: voice.id`, and any voice `params` merged into the top level. The SDK mechanism (`openai`) calls `generateSpeech` with the text, voice id, output format, and the OpenAI-compatible base URL. Audio content types map to formats: `audio/mpeg`/`audio/mp3` → mp3, `audio/pcm`/`audio/l16` → pcm, `audio/wav`/`audio/wave`/`audio/x-wav` → wav, `audio/ogg` → opus, `audio/aac` → aac, `audio/flac` → flac. PCM audio is wrapped as WAV with the response content-type sample rate, else the configured `speech.sampleRate`, else 24000. Probe speech calls synthesis with no voice and reports mime type and size.

Driver mechanisms for speech: `openai` (SDK), `openai-compatible`, `openrouter`, `groq`, `zai`, `xiaomi` (OAI fetch), `mistral` (Mistral fetch). For transcription: `openai` (SDK), `openai-compatible`, `openrouter`, `groq`, `zai`, `xiaomi`, `mistral` (OAI fetch). Alibaba/Qwen have no speech or transcription mechanism. Transcription probe sends one second of silent WAV and reports how many characters were returned.

## Voices

`VoiceCatalogPort` (`SdkVoiceCatalogAdapter`) returns the voice list for a speech model, in this order:

1. If the model record has configured `speech.voices`, return those `{ id, name }` entries.
2. If the driver is `mistral`, call `GET {base}/audio/voices?type=preset&limit=100` with bearer auth and stored headers; map `slug` → id and `name` → name. Errors include status and a 300-character body excerpt.
3. If the driver is `openrouter`, call `GET {base}/models?output_modalities=speech`, find the model by id, canonical slug, or variant-stripped id, and return its `supported_voices` strings.
4. Otherwise use the static catalog for `openai` (alloy, ash, ballad, coral, echo, fable, onyx, nova, sage, shimmer, verse), `groq` (PlayAI voices such as Aaliyah-PlayAI … Thunder-PlayAI), or `zai` (`tongtong`, `chuichui`, `xiaochen`, `jam`, `kazi`, `douji`, `luodo`). Drivers without a catalog throw `VoiceCatalogUnsupportedException`.

The UI uses this list in two places: the speech model's **Speech → Voices** editor shows **Available from provider** chips (with **Add all**) and allows manual `name`/`id`/JSON params entries; and the chat **Audio** voice picker lists voices when discovery succeeds and falls back to a manual **Voice ID** input with "Manual entry · No voice discovery for this provider — enter the voice ID manually." when the catalog is unavailable. **Model default** sends no voice id. Voices do not affect transcription models; transcription has no voice catalog. See [Chat settings](/desk/settings/) and the [Models API](/api/rest/models/).
