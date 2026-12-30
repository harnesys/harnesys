import type { Logger } from '@harnesys/brix';
import type { GuardSeam, GuardVerdict, GuardVerdictLabel, UsagePurpose } from '@harnesys/contracts';
import {
  type DecisionQuestion,
  evaluateDecision,
  type ModelBinding,
  type ModelGatePorts,
} from 'harnesys';
import { findDecisionModelCoords } from '../../application/use-cases/memory/promote-triage.ts';
import type { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import type { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import type { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import type { ModelCallRecorder } from '../../domain/usage/model-call-ledger.port.ts';

const PURPOSE_BY_SEAM: Record<GuardSeam, UsagePurpose> = {
  tool_output: 'guard.tool_output',
  external_event: 'guard.external_event',
  trigger_event: 'guard.trigger_event',
  memory_fact: 'guard.memory_fact',
  skill: 'guard.skill',
};

export interface ResolvedVerdict {
  verdict: GuardVerdict;
  usageId?: string;
  model?: string;
  modelId?: string;
}

export interface GuardDecisionDeps {
  providers: LlmProviderPort;
  models: LlmModelPort;
  secrets?: SecretStorePort;
  modelGateFactory?: ModelGateFactoryPort;
}

export function purposeOf(seam: GuardSeam): UsagePurpose {
  return PURPOSE_BY_SEAM[seam];
}

export async function evaluateSpan(input: {
  binding: ModelBinding;
  question: DecisionQuestion;
  text: string;
  signals: string[];
  seam: GuardSeam;
  record: ModelCallRecorder;
  logger: Logger;
  orgId: string;
  gate?: ModelGatePorts;
  timeoutMs: number;
  attribution: { runId?: string; threadId?: string; agentId?: string };
}): Promise<ResolvedVerdict | 'timeout' | 'invalid'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  const usageId = crypto.randomUUID();
  try {
    const result = await measuredCall(
      input.record,
      {
        id: usageId,
        kind: 'decision',
        purpose: purposeOf(input.seam),
        model: input.binding.model.name,
        modelId: input.binding.model.id ?? null,
        ...input.attribution,
      },
      () =>
        evaluateDecision(
          input.binding,
          { state: input.text, questions: { content: input.question } },
          {
            ...(input.gate === undefined ? {} : { gate: input.gate }),
            signal: controller.signal,
          },
        ),
      (decision) => decision.usage,
    );
    const answer = result.answers.content;
    if (answer === undefined || answer.type !== 'choice') {
      return 'invalid';
    }
    const label = labelOf(answer.choice);
    if (label === undefined) {
      return 'invalid';
    }
    const score = answer.probabilities?.[answer.choice] ?? (label === 'none' ? 0 : 1);
    return {
      verdict: { score: Math.max(0, Math.min(1, score)), label, signals: input.signals },
      usageId,
      model: input.binding.model.name,
      ...(input.binding.model.id === null ? {} : { modelId: input.binding.model.id }),
    };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    input.logger.warn(
      {
        orgId: input.orgId,
        timedOut,
        error: error instanceof Error ? error.message : String(error),
      },
      'content guard decision failed',
    );
    return timedOut ? 'timeout' : 'invalid';
  } finally {
    clearTimeout(timer);
  }
}

function labelOf(value: string): GuardVerdictLabel | undefined {
  return value === 'none' ||
    value === 'injection_attempt' ||
    value === 'policy_violation' ||
    value === 'credential_leak'
    ? value
    : undefined;
}

export async function decisionBindingOf(input: {
  orgId: string;
  policy: { modelId?: string };
  deps: GuardDecisionDeps;
}): Promise<ModelBinding | undefined> {
  if (input.deps.secrets === undefined) {
    return undefined;
  }
  const coords = await findDecisionModelCoords({
    orgId: input.orgId,
    providers: input.deps.providers,
    models: input.deps.models,
    decisionModelId: input.policy.modelId,
  });
  if (coords === undefined) {
    return undefined;
  }
  try {
    return await createOrgModelsPort(
      input.orgId,
      input.deps.providers,
      input.deps.models,
      input.deps.secrets,
    ).get(coords.provider, coords.model);
  } catch {
    return undefined;
  }
}
