import {
  type WorkflowDecisionAnswer,
  type WorkflowDecisionOutput,
  WorkflowDecisionOutputSchema,
  type WorkflowDecisionUsage,
} from '@harnesys/contracts';
import type { DecisionAnswer, DecisionResult, DecisionUsage, ModelBinding } from 'harnesys';
import {
  WorkflowDecisionStepError,
  type WorkflowDecisionStepRequest,
} from '../../../../domain/workflow/run/workflow-decision.port.ts';

function normalizeTokenValue(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  return Math.max(0, Math.round(value));
}

export function hasReportedCost(usage: DecisionUsage): boolean {
  return typeof usage.cost === 'number' && Number.isFinite(usage.cost) && usage.cost >= 0;
}

function normalizeUsage(usage: DecisionUsage): WorkflowDecisionUsage {
  const normalized: WorkflowDecisionUsage = {};
  const inputTokens = normalizeTokenValue(usage.inputTokens);
  const outputTokens = normalizeTokenValue(usage.outputTokens);
  const reportedTotal = normalizeTokenValue(usage.totalTokens);
  if (inputTokens !== undefined) {
    normalized.inputTokens = inputTokens;
  }
  if (outputTokens !== undefined) {
    normalized.outputTokens = outputTokens;
  }
  if (reportedTotal !== undefined) {
    normalized.totalTokens = reportedTotal;
  } else if (inputTokens !== undefined || outputTokens !== undefined) {
    normalized.totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0);
  }
  if (hasReportedCost(usage)) {
    normalized.cost = usage.cost;
  }
  return normalized;
}

function normalizeAnswer(answer: DecisionAnswer): WorkflowDecisionAnswer {
  switch (answer.type) {
    case 'boolean':
      return { type: 'boolean', probability: answer.probability };
    case 'choice':
      return {
        type: 'choice',
        choice: answer.choice,
        ...(answer.probabilities === undefined ? {} : { probabilities: answer.probabilities }),
      };
    case 'score':
      return {
        type: 'score',
        score: answer.score,
        ...(answer.probabilities === undefined ? {} : { probabilities: answer.probabilities }),
      };
    case 'box':
      return {
        type: 'box',
        box: {
          top: answer.box.top,
          bottom: answer.box.bottom,
          left: answer.box.left,
          right: answer.box.right,
        },
      };
  }
}

function normalizeAnswers(
  answers: Record<string, DecisionAnswer>,
): Record<string, WorkflowDecisionAnswer> {
  const out: Record<string, WorkflowDecisionAnswer> = {};
  for (const [id, answer] of Object.entries(answers)) {
    out[id] = normalizeAnswer(answer);
  }
  return out;
}

export function normalizeOutput(
  request: WorkflowDecisionStepRequest,
  binding: ModelBinding,
  result: DecisionResult,
): WorkflowDecisionOutput {
  const candidate = {
    answers: normalizeAnswers(result.answers),
    confidence: result.confidence ?? {},
    legend: result.legend ?? {},
    usage: normalizeUsage(result.usage),
    warnings: result.warnings ?? [],
    ...(result.modelId !== undefined && result.modelId.length > 0
      ? { modelId: result.modelId }
      : {}),
    model: {
      provider: binding.name,
      model: binding.model.name,
    },
  };
  const parsed = WorkflowDecisionOutputSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new WorkflowDecisionStepError(
      'decision_failed',
      `decision "${request.nodeId}" returned an invalid decision output: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '$'}: ${issue.message}`)
        .join('; ')}`,
      { nodeId: request.nodeId, issues: parsed.error.issues },
    );
  }
  return parsed.data;
}
