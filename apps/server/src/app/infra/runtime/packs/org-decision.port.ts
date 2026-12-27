import type { Experimental_DecisionStatePart } from 'ai';
import {
  type CapabilityScope,
  DECISION_IMAGE_MEDIA_TYPES,
  DecisionEvaluationPort,
  type DecisionEvaluationRequest,
  type DecisionResult,
  type DecisionState,
  evaluateDecision,
  type ModelBinding,
  type ModelGatePorts,
} from 'harnesys';
import { findDecisionModelCoords } from '../../../application/use-cases/memory/promote-triage.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../../domain/usage/measured-call.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';

interface OrgDecisionPortDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets: SecretStorePort;
  record: ModelCallRecorder;
  gate?: ModelGatePorts;
  decisionModelId?: () => string | undefined | Promise<string | undefined>;
}

function assertImageMediaType(mediaType: string): void {
  if (!(DECISION_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType.toLowerCase())) {
    throw new Error(
      `unsupported image type ${mediaType}: decide accepts ${DECISION_IMAGE_MEDIA_TYPES.join(' or ')}`,
    );
  }
}

function decodeDataUrl(entry: string): { mediaType: string; bytes: Uint8Array } {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(entry);
  const mediaType = match?.[1];
  const payload = match?.[2];
  if (mediaType === undefined || payload === undefined) {
    throw new Error(
      'image data URL must be base64 encoded: data:image/png;base64,<payload> or data:image/jpeg;base64,<payload>',
    );
  }
  assertImageMediaType(mediaType);
  return { mediaType, bytes: new Uint8Array(Buffer.from(payload, 'base64')) };
}

function resolvePart(part: Experimental_DecisionStatePart): Experimental_DecisionStatePart {
  if (part.type !== 'file') {
    return part;
  }
  if (typeof part.data !== 'string') {
    return part;
  }
  const decoded = decodeDataUrl(part.data);
  return { type: 'file', mediaType: decoded.mediaType, data: decoded.bytes };
}

async function resolveState(state: DecisionState): Promise<DecisionState> {
  if (typeof state === 'string' || !Array.isArray(state)) {
    return state;
  }
  return state.map((part) => resolvePart(part));
}

export class OrgDecisionPort extends DecisionEvaluationPort {
  constructor(private readonly deps: OrgDecisionPortDeps) {
    super();
  }

  async evaluate(
    scope: CapabilityScope,
    request: DecisionEvaluationRequest,
  ): Promise<DecisionResult> {
    const binding = await this.bindingOf(scope, request);
    return await measuredCall(
      this.deps.record,
      {
        kind: 'decision',
        purpose: 'tool.decide',
        model: binding.name,
        modelId: binding.model.id ?? null,
        agentId: scope.agentId ?? null,
        threadId: scope.threadId ?? null,
        runId: request.runId ?? null,
      },
      async () => {
        const state = await resolveState(request.state);
        return await evaluateDecision(
          binding,
          { state, questions: request.questions },
          {
            ...(this.deps.gate === undefined ? {} : { gate: this.deps.gate }),
            ...(request.signal === undefined ? {} : { signal: request.signal }),
          },
        );
      },
      (result) => result.usage,
    );
  }

  private async bindingOf(
    scope: CapabilityScope,
    request: DecisionEvaluationRequest,
  ): Promise<ModelBinding> {
    const { provider, model } = request;
    if ((provider === undefined) !== (model === undefined)) {
      throw new Error('provider and model must be provided together');
    }
    const coords =
      provider !== undefined && model !== undefined
        ? { provider, model }
        : await this.decisionCoordsOf(scope.orgId);
    const modelsPort = createOrgModelsPort(
      scope.orgId,
      this.deps.providers,
      this.deps.models,
      this.deps.secrets,
    );
    const binding = await modelsPort.get(coords.provider, coords.model);
    if (binding.model.kind !== 'decision') {
      const kind = binding.model.kind ?? 'chat';
      throw new Error(
        `model ${binding.name}/${binding.model.name} is kind ${kind}, not decision: set Kind to Decision on the model editor or pin a decision model in the Decision pack settings`,
      );
    }
    return binding;
  }

  private async decisionCoordsOf(orgId: string): Promise<{ provider: string; model: string }> {
    const coords = await findDecisionModelCoords({
      orgId,
      providers: this.deps.providers,
      models: this.deps.models,
      decisionModelId: await this.deps.decisionModelId?.(),
    });
    if (coords === undefined) {
      throw new Error(
        `org ${orgId} has no decision model configured: attach a provider model of kind Decision in Settings → Integrations → Providers, then retry`,
      );
    }
    return { provider: coords.provider, model: coords.model };
  }
}
