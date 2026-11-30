# Model probe: check a model from its config modal

Goal: a "Test model" button in the model editor sends one minimal real request of the model's own kind and reports a pass/fail line with latency, so a broken provider, key, URL, or model id is found before the model is saved or used by an agent.

## Contract

`packages/studio-shared/src/provider.ts`:

- `ProviderModelProbeInput`: `{ name, kind, metadata? }` — the draft model exactly as the dialog would save it.
- `ProviderModelProbeResult`: `{ ok, kind, durationMs, summary, detail? }`. A failed probe is a result (`ok: false`), not an HTTP error: only validation, unknown provider, and unsupported kind are 4xx.

Endpoint: `POST /orgs/:orgId/providers/:id/models/probe` with `createProviderModelBody`. It works for a model that is not saved yet, because the draft record is passed in the body instead of being read from storage.

## Per-kind probe

| Kind | Call | Pass signal |
| --- | --- | --- |
| `chat` | `TextGenerationPort.generate`, prompt `Reply with the single word OK.`, 64 output tokens | request completes; reply text is shown |
| `embed` | `embedMany` over `buildEmbeddingModel`, one value | vector count and dimensions |
| `decision` | `evaluateDecision`, one `boolean` question over a fixed state | `P(true)` is present |
| `image` | `ImagePort.generate`, one dot on white | media type and size |
| `speech` | `SpeechPort.synthesize`, one short phrase | media type and size |
| `transcription` | `TranscriptionPort.transcribe`, 1 s of generated silent WAV | request completes, returned text length |

`audio`, `video`, `rerank` are not probed: the endpoint rejects them with the same "not supported yet" validation the model form uses.

## Decisions

- One owner per capability: the probe adapter calls the existing `TextGenerationPort`, `ImagePort`, `SpeechPort`, `TranscriptionPort` and the package `evaluateDecision`; no second SDK wiring.
- Engine seam: `ModelProbePort` lives in `apps/server/src/app/domain/model-execution/`, the SDK adapter in `infra/model-execution/` — the same shape as the other model-execution ports. Moving the probe itself into `packages/harnesys` is a follow-up once image/speech/transcription SDK code moves there.
- The probe is not quota-admitted: it is an explicit user click, carries no `orgId` into text generation, and costs one minimal request. The result line is the cost disclosure.
- The dialog sends the current, unsaved form values, so a wrong model id or a missing voice is caught before saving; the Add dialog therefore needs `orgId`/provider id, which its caller already has.

## Files

- `packages/studio-shared/src/provider.ts`, `types.ts` — contract.
- `apps/server/src/app/domain/model-execution/model-probe.port.ts` — port.
- `apps/server/src/app/infra/model-execution/sdk-model-probe.adapter.ts`, `probe.module.ts` — adapter and module.
- `apps/server/src/app/application/providers/probe-provider-model.use-case.ts` — resolve provider, key, draft binding (`toBinding`), timing, error mapping.
- `apps/server/src/app/api/rest/providers.controller.ts`, `provider.use-case.module.ts`, `apps/server/src/app/api/api.module.ts` — route and wiring.
- `apps/webui/src/shared/api/providers.ts` — client call.
- `apps/webui/src/features/manage-model/ui/model-probe.tsx` — button, spinner, result line.
- `apps/webui/src/features/manage-model/ui/model-dialogs.tsx`, `model/model-dialogs.ts`, `apps/webui/src/features/manage-project-settings/ui/provider-models-section.tsx` — placement and draft plumbing.

## Verification

Typecheck the touched packages, then in the model editor press "Test model":

- PASS: a saved chat model returns `Chat replied: ...` with latency; switching Kind to Decision returns `Decision OK: P(true) = ...` before saving; an embed model returns `Embeddings OK: 1 vector x N dims`.
- PASS: a wrong model id or wrong API URL returns a red line with the provider message, and the dialog stays open.
- FAIL: any probe path reaches a chat-completions endpoint for a decision model, the button is enabled for `audio`/`video`/`rerank`, or the probe fires on dialog open instead of on click.
