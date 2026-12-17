import {
  EVAL_DEFAULT_SCORE_PRECEDENCE,
  type EvalScoringConfig,
  type EvalSuiteDefinition,
} from '@harnesys/contracts';

export interface EvalBuiltinPresetDefinition {
  key: string;
  definition: EvalSuiteDefinition;
}

export function deterministicPresetScoring(): EvalScoringConfig {
  return { passRule: 'all_required', precedence: [...EVAL_DEFAULT_SCORE_PRECEDENCE] };
}
