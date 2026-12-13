import type { DecisionQuestion, DecisionResult, DecisionState } from '../domain/decision.ts';
import type { CapabilityScope } from '../domain/pack.ts';

export interface DecisionEvaluationRequest {
  state: DecisionState;
  questions: Record<string, DecisionQuestion>;
  provider?: string;
  model?: string;
  signal?: AbortSignal;
  runId?: string;
}

export abstract class DecisionEvaluationPort {
  abstract evaluate(
    scope: CapabilityScope,
    request: DecisionEvaluationRequest,
  ): Promise<DecisionResult>;
}
