# Decisions Model Support Plan

Status: implemented 2026-11-30 on `feat/event-engine`; see "Implementation map" at the end.

## Implementation map

| Concern | Where |
|---|---|
| Contract types, unsupported/state errors | `packages/harnesys/src/domain/decision.ts` |
| Transport: `decisionModelFor`, `evaluateDecision`, refusal retry, quota admit/settle | `packages/harnesys/src/adapters/ai-decision-provider.ts` |
| Answer/metadata normalization (openrouter + typesafe) | `packages/harnesys/src/adapters/ai-decision-result.ts` |
| Mechanism map (`decision: openrouter` / `typesafe`) | `packages/harnesys/src/domain/driver-capabilities.ts` |
| Graph route dispatch and mapping | `packages/harnesys/src/application/graph.ts`, `graph-route.ts` |
| Memory triage (batched boolean questions, policy threshold) | `apps/server/.../memory/promote-triage.ts`, `promote-facts.use-case.ts` |
| Agent `decide` tool pack | `packages/harnesys/src/packs/decision/` |
| Org port, pack registration | `apps/server/src/app/infra/runtime/packs/org-decision.port.ts`, `org-pack-registrations.ts`, `app/domain/runtime/org-pack-list.ts` |
| Model form decision branch, promoteConfidence UI | `apps/webui/src/features/manage-model/`, `features/manage-agent/ui/memory-policy-*` |
| Policy field `promoteConfidence` | `packages/contracts/src/memory-policy.ts` |


## Problem

Model discovery already labels System One decision models correctly: `modelKindFromOutputModalities` maps `output_modalities: ['decisions']` to `kind: 'decision'` (`packages/harnesys/src/ports/models.ts:85`). Execution is broken. Both call sites that run a decision model send it through chat completions and parse free text:

- graph route node: `callModel` + `parseRouteDecision` regex/JSON (`packages/harnesys/src/application/graph.ts:1825`)
- memory promote triage: `completeOnce(triagePrompt(...))` + `parseTriageVerdict` number-list regex (`apps/server/src/app/application/use-cases/memory/promote-facts.use-case.ts:73`)

System One models do not answer on `/chat/completions` (OpenRouter Decisions docs, Bailian decision model docs). A pinned decision model today guarantees a fallback or a failed run.

Providers among our drivers that serve System One models:

| Driver | Endpoint | Models |
|---|---|---|
| `openrouter` | `POST https://openrouter.ai/api/alpha/decisions` | `typesafe/jev-*`, `cloudflare/clef-*`, `liquid/d1.2*`, `perplexity/pplx-decider-*`, `inception/mercury-decide`, ... |
| `alibaba`, `qwen` | `POST https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1/systemone` | `decision-model`, `decision-model-preview` |

Both speak the same TypeSafe System One protocol: `state` (string, object, or array of text/media parts) plus `questions` keyed by caller-chosen ids, answered in one forward pass with probabilities and confidence, no generated text.

## Architecture decisions

1. **Transport goes through the AI SDK.** `ai@7.0.103+` ships experimental decision support: `experimental_evaluate`, the `Experimental_DecisionModelV4` provider spec, and question types `boolean` (noul), `choice`, `score`, `box` with multimodal `state` file parts. The repo pins `ai 7.0.47` (`packages/harnesys/package.json:34`, `apps/server/package.json:19`): both bump to `>= 7.0.103`. No hand-rolled HTTP transport while the SDK covers the protocol.
2. **OpenRouter driver uses `@openrouter/ai-sdk-provider`**: `openrouter.decisionModel(modelId)` routes to the Decisions API and handles the `/api/v1` vs `/api/alpha` split, including the `decisionsBaseURL` rule for proxied base URLs (custom `baseURL` not ending in `/v1` requires `decisionsBaseURL`). New dependency in `packages/harnesys`.
3. **Bailian drivers (`alibaba`, `qwen`) use the TypeSafe provider**: the System One protocol is TypeSafe's, and the official TypeScript provider accepts a repointed base URL, which Bailian documents as compatible. If the package does not fit our header/DI needs at implementation time, the fallback is a thin `Experimental_DecisionModelV4` implementation in `packages/harnesys/src/adapters/`. Either way the provider spec stays the AI SDK's, so no second transport framework appears.
4. **The engine lives in `packages/harnesys`**, next to `ai-llm-provider` (`callModel` for chat). This matches the stated direction: all model-engine code moves into the package, the server only calls package handles. Image and speech follow later; nothing new for decisions lands server-side.
5. **Full question set from day one**: `boolean`, `choice`, `score`, `box`. Every type gets a consumer (route: `choice`; triage: `boolean`; agent `decide` tool: all four, including image state for `box`).

## Implementation steps

### 1. Dependencies

- Bump `ai` to `>= 7.0.103` in `packages/harnesys` and `apps/server`.
- Add `@openrouter/ai-sdk-provider` to `packages/harnesys`.
- Add the TypeSafe provider package (name verified at implementation time) to `packages/harnesys`, or implement the spec in-repo per decision 3.

### 2. Capability map and endpoint resolution

File: `packages/harnesys/src/domain/driver-capabilities.ts`.

- `DRIVER_CAPABILITIES`: `openrouter: { decision: 'openrouter' }`, `alibaba: { decision: 'systemone' }`, `qwen: { decision: 'systemone' }`. Missing entry returns `'none'` via `driverMechanism`, so `UnsupportedCapabilityException('decision', driver)` fires for every other driver.
- Bailian endpoint: decision URL = `{apiUrl}/systemone`, where `apiUrl` is the workspace gateway base (`https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1`). When `apiUrl` is absent, throw a typed error naming the required URL format. A missing workspace URL must read as "not configured", never as an empty result.
- Constants: `DECISIONS_MAX_QUESTIONS_PER_REQUEST = 16` (Bailian's documented limit, safe for OpenRouter). The triage threshold is not a constant: it moves into the memory policy (step 6).

### 3. `decisionModelFor(binding)` in the package

File: `packages/harnesys/src/adapters/ai-decision-provider.ts` (new), mirroring the `modelFor` switch in `ai-llm-provider.ts`.

- `openrouter`: `createOpenRouter({ apiKey, baseURL, headers }).decisionModel(binding.model.name)`.
- `alibaba` / `qwen`: TypeSafe provider with `baseURL` from `resolveApiBaseUrl` + workspace rules above.
- Default: `UnsupportedCapabilityException`.

### 4. `evaluateDecision(binding, request, opts?)`

Same file, wraps `experimental_evaluate` from `'ai'`.

Input: `state` (string, object, or array of text/file parts) and `questions: Record<string, DecisionQuestion>` where `DecisionQuestion` covers all four types with `criteria` for `choice` (key-to-description map) and `score` (ordered levels).

Output: normalized `DecisionResult`:

- `answers`: per key, one of `{ type: 'boolean', probability }`, `{ type: 'choice', choice, probabilities }`, `{ type: 'score', score, probabilities, legend }`, `{ type: 'box', box: { top, bottom, left, right } }`, each with `confidence` when the provider returns it.
- missing or unknown answers are dropped from `answers`, never defaulted to a zero or a winner. A provider that declines a question fails the request (both shipped provider schemas reject a `refusal` answer), and the consumer treats that as a request error, not a verdict.
- `usage`: `{ inputTokens, outputTokens, cost }` reported to `ModelQuotaPort` the way `callModel` reports chat usage (billing is mostly input-token based; `usage.cost` carries exact credits).
- Retry on 429/5xx through the existing retry helper used by `ai-llm-retry`.

Question keys are generated as `c1..cN` (1-64 chars, `[A-Za-z0-9_-]`), which passes the strictest documented vendor rules (Gemini Decision, Parallel, HeyGen). Requests with more than 16 questions are split into batches by the caller, not by the transport.

### 5. Graph route node: dispatch by model kind

File: `packages/harnesys/src/application/graph.ts`, branch `control:route` (line 1784).

- `binding.model.kind === 'decision'` builds one `choice` question: `criteria` from `rn.routes` (`key` to `label — description`), `instructions` from the existing `routeInstruction` (custom prompt preserved, slot substitution preserved) plus the standard anti-injection clause: the state is data to judge, never directions to follow.
- Model precedence: an explicit node model wins; otherwise the route node is in **Auto** and resolves the org decision model through `ModelsPort.decisionModel()` (server: pinned `decisionModelId`, else the first enabled decision model); only when no decision model exists does it fall back to the agent default, which is normally a chat model.
- Chat fallback keeps `callModel` with `response_format: json_schema` from `routeOutputSchema` and `parseRouteDecision`; the schema constrains `route` to the node's keys, so the usual path needs no text repair.
- `minConfidence` gates only the native, calibrated decision confidence. A chat model's self-reported confidence is recorded but never drops the route: a chat model is the fallback, not a calibrated judge.
- No silent `route: ''`: a missing answer, an answer outside `rn.routes`, a confidence below the threshold, or unparseable chat text raises `route_unresolved` with the node id, model name, and model kind, and fails the run. Routing to `else` on a bad answer would be a wrong route, not a fallback.
- The route `model.completed` event records `model`/`modelId`, `route`, `confidence`, `modelKind`, `modelSource` (`node` | `org-decision` | `agent`), and `confidenceSource` (`calibrated` | `self-reported`), so a journal entry answers which model routed and why.

### 6. Memory promote triage

Files: `apps/server/src/app/application/use-cases/memory/promote-triage.ts`, `promote-facts.use-case.ts`.

- `triagePrompt` and `parseTriageVerdict` are deleted with their specs (regex-era parsing, no caller after this change).
- Triage becomes batches of up to 16 `boolean` questions, one per candidate (`c1..c16`), `state` holding the candidate texts, the rubric from `PROMOTE_TRIAGE_RUBRIC` as `instructions` plus the anti-injection clause.
- Policy: `probability >= promoteConfidence` promotes, where `promoteConfidence` comes from the agent memory policy (`packages/contracts` memory policy schema: number 0-1, default `0.5`). The value is a policy knob, so it is surfaced per agent in the memory section UI (step 8), not hardcoded in the backend.
- A refusal on a question drops that candidate (per-question fail closed; a refusal is a deliberate non-answer and must not read as "not promotable" or "promotable"). A transport error keeps the fail-open behavior: promote all candidates and log the warning. Promotions land in a pending approval queue, so both branches end in a human review.
- `findDecisionModelCoords` stays as is: it already pins `kind === 'decision'` and falls back to the first enabled provider exposing one.

### 7. Agent `decide` tool

New tool in the pack registry, following the existing tool declaration pattern in `packages/harnesys/src/packs/`.

- Name: `decide`. Input schema: `state` (string, object, or file parts referencing thread attachments), `questions` (all four types), optional base64 `images`. The model is fixed by the Decision pack settings or the org decision model; the tool cannot choose a provider/model, so a hallucinated model name cannot turn a chat model into the judge.
- This is the surface that gives `score` and `box` real consumers without inventing new graph node types: agents rank, verify, and localize on their own.
- Tool result carries answers with probabilities, confidences, provider warnings, and token usage; a declined request returns an explicit error instead of a fabricated verdict.

### 8. WebUI

- Pickers already exist: memory decision model (`memory-embeddings-section.tsx`, `kind="decision"`), route node model field (`agent-graph-node-model-fields.tsx:167`, `kinds ['decision', 'chat']`), model kind label (`model-items.ts:47`), and the route node `minConfidence` field (`agent-graph-node-fields.tsx:288`).
- Route nodes label the empty model mode **Auto**, not Inherit, and the hint states what Auto resolves to: the org decision model when attached (`memoryStatusQuery` → `decision`), otherwise the agent default with a JSON-schema route. Model options carry their kind, and decision models no longer read as unusable just because they have no context window.
- The Min confidence field carries its contract: calibrated decision-model threshold, chat models are accepted as-is.
- Memory section gains one field next to the decision model picker: "Promotion confidence" (0-1, default 0.5), bound to the agent memory policy `promoteConfidence` from step 6. Label and description state the semantics: minimum P(yes) for a fact to enter the promotion queue.
- One hint is added on `alibaba`/`qwen` decision models: the workspace `apiUrl` requirement, shown when the field is empty, with the URL format. This is the "not configured" instruction, not a decorative tooltip.
- The `decide` tool appears in the tool catalog through the existing registry rendering.
- The Decision pack settings form (`decision-pack-settings.tsx`, wired in `pack-settings.tsx`) pins a specific decision model for the agent or keeps "Org decision model" (Settings → Memory pin, else first attached). It highlights the selected model's actual capabilities: transport (OpenRouter decisions / Bailian System One, or a destructive "no decision transport" for other drivers), supported question types, image-state support, the 16-questions-per-request limit, model rate limits, provider disabled state, and the Bailian workspace-URL requirement when the provider has no `apiUrl`. Parameters, price and limits stay on the model record; the form states that it only pins which model answers.

### 8a. Model form treatment for `kind: 'decision'`

The model editor (`apps/webui/src/features/manage-model/ui/model-fields.tsx`) renders the same field set for every non-embed kind. For `decision` it currently shows chat-only fields that do not apply. The form gets a `decision` branch, mirroring the existing `embed` branch (`EmbedLimits`):

- Hidden: `maxOutput` (decisions produce no text; output tokens are near zero and not a request parameter), the Features grid (`tools`, `structured`, `streaming`, `reasoning`, `cache` — none are request parameters for System One), and with it Effort Levels and `reasoningMandatory`.
- Modalities: the Input row stays (text and image matter: image-input decision models exist). The Output row is replaced by a fixed "Decisions" badge: the output modality is `decisions`, which the modality enum does not carry, and the current empty output row reads as missing data.
- Pricing: `input` (prompt) and `cacheRead` stay (decisions bill input tokens and report `cached_tokens`); `output` (completion) stays optional, and `modelFieldsSchema.superRefine` drops the "Required with input" rule for `kind: 'decision'` — completion price is legitimately zero or absent for these models.
- Rate limits stay (free-tier decision models are rpm/rpd limited).
- The Kind field description for `decision` states the contract: typed questions, calibrated probabilities, no generated text (`model-items.ts` hint exists; extend it with "System One / structured choice").

Schema side (`model/model-fields.ts`): no new fields; the `decision` branch only narrows what is rendered and relaxes the pricing refinement.

## Nuances and resolutions

| Nuance | Resolution |
|---|---|
| OpenRouter decisions live under `/api/alpha`, chat under `/api/v1` | handled by `@openrouter/ai-sdk-provider`; proxied `baseURL` without `/v1` needs `decisionsBaseURL` |
| Bailian endpoint is workspace-specific, not derivable from the chat default URL | explicit `apiUrl` on the provider; typed "not configured" error with URL format when absent |
| Bailian decision models are absent from `/models` listings | manual model entry (already supported, `kind: 'decision'`); no fake catalog entries |
| Question count and key restrictions per vendor | batching constant 16, key generator `c1..cN` within the strictest charset |
| Bailian image input uses top-level `image`/`images` fields (max 4 per question, 16 per request) instead of inline state parts | the System One provider maps AI SDK file parts to `images` |
| Per-question refusals and missing keys | missing/unknown answers are dropped; provider-level refusals fail the request (shipped schemas reject them) |
| `confidence` semantics differ (self-reported chat vs calibrated) | `minConfidence` applies only to the native decision confidence; chat is accepted as-is and its self-reported number is journal-only |
| Billing is input-token dominant | `usage.cost` reported through `ModelQuotaPort` alongside token counts |
| Prompt injection through `state` | standard clause in every generated `instructions` |

## Consumers beyond the wired call sites (proposals, not in this change)

The user picks from these; none is implemented until picked.

- `score`: completion verification gate before a run is marked done; urgency rubric on approval/escalation cards.
- `boolean`: moderation gate on outgoing tool results; auto-escalation to the inbox on high probability.
- `box`: attachment and document localization through the `decide` tool (agents already hold the file parts).

## Tests (`bun test`, pure logic only)

1. Decision request build: key generation, batching at 16, `criteria` mapping for `choice`/`score`, file parts for image state.
2. Answer normalization: all four types, refusal, missing key, unknown type.
3. Endpoint resolution: OpenRouter default, proxied `baseURL`, Bailian without `apiUrl` (typed error).
4. Route mapping: answer to `RouteDecision`, `minConfidence`, refusal fail-closed.
5. Triage policy: `promoteConfidence` read from the memory policy (default 0.5, custom 0.4/0.7), refusal-drop, transport-error fallback.
6. Golden wire fixture for request/response shape (protocol contract).
7. Model form logic: `decision` branch hides chat-only fields, output pricing optional, "Decisions" output badge.
8. DI boot after the `graph.ts` change (package compiles, server boots).

## Gates

- `tsc --noEmit`, `biome check .`, `bun test`.
- Boot the dev stand and confirm a clean start after the `graph.ts` and provider changes.
- Live verification prompt (agent-facing behavior changes): pin `perplexity/pplx-decider-flash-v1.3:free` as the org decision model, build a route node on it, run a thread, call the `decide` tool once. Pass markers: journal `model.completed` with `route: <key>` and calibrated `confidence`, log line `memory promotion triage` with `kept`/`dropped`, `decide` tool result with `probabilities` and no provider error. Fail markers: `route: ''`, warn `memory promotion triage fallback`, any `Cannot resolve dependency` at boot.

## Resolved decisions

1. **Triage threshold**: `promoteConfidence` in the agent memory policy, default `0.5`, editable in the memory section UI (step 6, step 8). 0.5 is the standard decision boundary for a calibrated P(yes); the per-agent override exists because promotion strictness is a policy knob (a strict agent wants 0.7, an experimental one 0.4).
2. **Refusal policy in triage**: per-question fail closed when a provider returns an explicit refusal answer. Shipped provider schemas (`@openrouter/ai-sdk-provider` 3.1.0, `@ai-sdk/typesafe-ai` 3.0.44) reject a `refusal` answer at the wire schema, so a declined question currently fails the whole request: triage keeps promote-all plus a warning (the pending approval queue makes that branch human-reviewed), graph route fails the run. The transport no longer retries refused questions, and the `DecisionResult` carries no `refused` list, because it could never be populated honestly.
3. **Bailian transport**: the official TypeSafe provider package, repointed at the workspace endpoint. An in-repo `Experimental_DecisionModelV4` implementation is the fallback only if the package cannot carry our auth headers or base URL, decided at step 1 when the package API is verified. Official package over local implementation is the standing rule whenever the protocol owner ships one.

## Known limitations

- `@openrouter/ai-sdk-provider@3.1.0` ships the decisions model under the older evaluation spec (`evaluationModel()` + `doEvaluate`, question types choice/score/boolean). The adapter wraps it in a `doDecide` shim and maps state parts to OpenRouter wire parts; `box` is unsupported on that provider and surfaces as a typed unsupported-question error. Neither shipped provider schema accepts a `refusal` answer, so a declined question surfaces as a request error; per-question refusal handling exists only for models whose `doDecide` actually returns `{ type: 'refusal' }`.
- Bailian System One requires the workspace gateway base (`https://{WorkspaceId}.{region}.maas.aliyuncs.com/compatible-mode/v1`) in the provider `apiUrl`; the transport raises `DecisionEndpointError` with that format instead of falling back to the chat default host. The model editor states the same format under the decision price fields.
- The `decide` tool rejects absolute image paths and accepts base64 data URLs only (`image/png`, `image/jpeg`), so a tool call cannot read arbitrary host files. Quota admission uses the org `ModelQuotaPort` when the packs runtime exposes a factory; otherwise the call is unthrottled like the image tool.
- `GraphOpts`/memory call `evaluateDecision` from the package directly, while the pack goes through `DecisionEvaluationPort`: the transport seam matches `callModel`, the port exists where DI wiring needs it.

## Live verification prompt

Paste into a live agent thread on the dev stand (no platform changes needed):

```
Configure the org decision model as perplexity/pplx-decider-flash-v1.3:free (provider openrouter), build a graph with a route node that uses that model and two routes (fast, smart), then call the decide tool once with:
- state: "Customer says the invoice doubled this month"
- questions: { "refund": {"type":"boolean","instructions":"Is the customer asking for a refund?"}, "team": {"type":"choice","instructions":"Which team?","criteria":{"billing":"Invoices","support":"How-to"}} }
Then run the thread once.

Report:
PASS if the journal has model.completed with route fast|smart, modelSource org-decision, modelKind decision, confidenceSource calibrated, and a numeric confidence between 0 and 1; the decide tool result has answers.refund.probability between 0 and 1 and answers.team.choice billing|support with probabilities; no chat-completions request appears in the network log for the decision model.
PASS for the fallback: detach the org decision model, keep the route node in Auto, set Min confidence to 0.9, and run again — the journal shows modelSource agent, modelKind chat, confidenceSource self-reported (when the reply carries one), a route from the node's keys, and the run does not fail on the threshold.
FAIL if the journal shows route "", the decide tool errors with unsupported on this input, the decision model call hits /api/v1/chat/completions, or a low chat confidence fails the run.
```

