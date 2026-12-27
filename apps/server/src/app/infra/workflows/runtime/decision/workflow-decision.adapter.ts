import {
  type DecisionModelRef,
  type UsagePurpose,
  type WorkflowDecisionOutput,
} from '@harnesys/contracts';
import {
  type DecisionQuestion,
  type DecisionResult,
  type DecisionUsage,
  evaluateDecision,
  type ModelBinding,
} from 'harnesys';
import { findDecisionModelCoords } from '../../../../application/use-cases/memory/promote-triage.ts';
import type { ModelGateFactoryPort } from '../../../../domain/model-quota/model-gate.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../../../domain/usage/measured-call.ts';
import type {
  ModelCallEntry,
  ModelCallRecorder,
} from '../../../../domain/usage/model-call-ledger.port.ts';
import {
  WorkflowDecisionStepError,
  WorkflowDecisionStepPort,
  type WorkflowDecisionStepRequest,
} from '../../../../domain/workflow/run/workflow-decision.port.ts';
import { hasReportedCost, normalizeOutput } from './workflow-decision-output.ts';
import { buildWorkflowDecisionState } from './workflow-decision-state.ts';

const WORKFLOW_DECISION_PURPOSE: UsagePurpose = 'workflow.decision';

export interface WorkflowDecisionStepAdapterDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets: SecretStorePort;
  record: (orgId: string, entry: ModelCallEntry) => Promise<void>;
  resolveCost?: (
    orgId: string,
    input: { model: string; modelId: string | null; usage: unknown },
  ) => Promise<{ costUsd: number }>;
  decisionModelId?: (orgId: string) => Promise<string | undefined>;
  gateFactory?: ModelGateFactoryPort;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class WorkflowDecisionStepAdapter extends WorkflowDecisionStepPort {
  constructor(private readonly deps: WorkflowDecisionStepAdapterDeps) {
    super();
  }

  override async evaluate(request: WorkflowDecisionStepRequest): Promise<WorkflowDecisionOutput> {
    const binding = await this.bindingOf(request);
    const state = buildWorkflowDecisionState(request.state, request.images);
    const gate = this.deps.gateFactory?.forOrg(request.orgId);
    const timeoutMs = request.timeoutMs;
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }
    const signal = combineSignals(
      request.signal,
      timeoutMs === undefined ? undefined : controller.signal,
    );
    const record: ModelCallRecorder = (entry) => this.deps.record(request.orgId, entry);
    try {
      return await measuredCall(
        record,
        {
          kind: 'decision',
          purpose: WORKFLOW_DECISION_PURPOSE,
          model: binding.model.name,
          modelId: binding.model.id ?? null,
          agentId: null,
          threadId: null,
          runId: request.workflowRunId ?? request.runId ?? null,
        },
        async () => {
          let result: DecisionResult;
          try {
            result = await evaluateDecision(
              binding,
              {
                state,
                questions: request.questions as Record<string, DecisionQuestion>,
              },
              {
                ...(gate === undefined ? {} : { gate }),
                ...(signal === undefined ? {} : { signal }),
              },
            );
          } catch (error) {
            if (timedOut) {
              throw new WorkflowDecisionStepError(
                'decision_timeout',
                `decision "${request.nodeId}" timed out after ${timeoutMs}ms`,
                { nodeId: request.nodeId, timeoutMs, reason: errorMessage(error) },
              );
            }
            if (request.signal?.aborted === true) {
              throw new WorkflowDecisionStepError(
                'decision_failed',
                `decision "${request.nodeId}" was aborted: ${errorMessage(error)}`,
                { nodeId: request.nodeId, reason: errorMessage(error) },
              );
            }
            throw new WorkflowDecisionStepError(
              'decision_failed',
              `decision "${request.nodeId}" failed: ${errorMessage(error)}`,
              { nodeId: request.nodeId, reason: errorMessage(error) },
            );
          }
          const priced = await this.withResolvedCost(request, binding, result);
          return normalizeOutput(request, binding, priced);
        },
        (output) => output.usage,
      );
    } catch (error) {
      if (error instanceof WorkflowDecisionStepError) {
        throw error;
      }
      if (timedOut) {
        throw new WorkflowDecisionStepError(
          'decision_timeout',
          `decision "${request.nodeId}" timed out after ${timeoutMs}ms`,
          { nodeId: request.nodeId, timeoutMs, reason: errorMessage(error) },
        );
      }
      throw new WorkflowDecisionStepError(
        'decision_failed',
        `decision "${request.nodeId}" failed: ${errorMessage(error)}`,
        { nodeId: request.nodeId, reason: errorMessage(error) },
      );
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private async withResolvedCost(
    request: WorkflowDecisionStepRequest,
    binding: ModelBinding,
    result: DecisionResult,
  ): Promise<DecisionResult> {
    if (hasReportedCost(result.usage) || this.deps.resolveCost === undefined) {
      return result;
    }
    const pricingUsage: DecisionUsage = { ...result.usage };
    delete pricingUsage.cost;
    try {
      const resolved = await this.deps.resolveCost(request.orgId, {
        model: binding.model.name,
        modelId: binding.model.id ?? null,
        usage: pricingUsage,
      });
      if (
        typeof resolved.costUsd === 'number' &&
        Number.isFinite(resolved.costUsd) &&
        resolved.costUsd > 0
      ) {
        return { ...result, usage: { ...result.usage, cost: resolved.costUsd } };
      }
    } catch {
      // Pricing lookup is best-effort; never fail a decision because cost could not be resolved.
    }
    return result;
  }

  private async bindingOf(request: WorkflowDecisionStepRequest): Promise<ModelBinding> {
    const coords =
      request.model === undefined
        ? await this.defaultCoordsOf(request.orgId)
        : explicitCoordsOf(request.model);
    const modelsPort = createOrgModelsPort(
      request.orgId,
      this.deps.providers,
      this.deps.models,
      this.deps.secrets,
    );
    let binding: ModelBinding;
    try {
      binding = await modelsPort.get(coords.provider, coords.model);
    } catch (error) {
      throw new WorkflowDecisionStepError(
        'decision_failed',
        `decision model ${coords.provider}/${coords.model} is unavailable: ${errorMessage(error)}`,
        { provider: coords.provider, model: coords.model },
      );
    }
    if (binding.model.kind !== 'decision') {
      const kind = binding.model.kind ?? 'chat';
      throw new WorkflowDecisionStepError(
        'decision_failed',
        `model ${binding.name}/${binding.model.name} is kind ${kind}, not decision: set Kind to Decision on the model editor or pin a decision model in the Decision pack settings`,
        { provider: binding.name, model: binding.model.name, kind },
      );
    }
    return binding;
  }

  private async defaultCoordsOf(orgId: string): Promise<DecisionModelRef> {
    let coords: Awaited<ReturnType<typeof findDecisionModelCoords>>;
    try {
      coords = await findDecisionModelCoords({
        orgId,
        providers: this.deps.providers,
        models: this.deps.models,
        decisionModelId: await this.deps.decisionModelId?.(orgId),
      });
    } catch (error) {
      throw new WorkflowDecisionStepError(
        'decision_failed',
        `failed to resolve the decision model for org ${orgId}: ${errorMessage(error)}`,
        { orgId, reason: errorMessage(error) },
      );
    }
    if (coords === undefined) {
      throw new WorkflowDecisionStepError(
        'decision_failed',
        `org ${orgId} has no decision model configured: attach a provider model of kind Decision in Settings → Integrations → Providers, then retry`,
        { orgId },
      );
    }
    return { provider: coords.provider, model: coords.model };
  }
}

function explicitCoordsOf(model: DecisionModelRef): DecisionModelRef {
  return { provider: model.provider, model: model.model };
}

function combineSignals(...signals: Array<AbortSignal | undefined>): AbortSignal | undefined {
  const active = signals.filter((entry): entry is AbortSignal => entry !== undefined);
  if (active.length === 0) {
    return undefined;
  }
  if (active.length === 1) {
    return active[0];
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any(active);
  }
  const controller = new AbortController();
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}
