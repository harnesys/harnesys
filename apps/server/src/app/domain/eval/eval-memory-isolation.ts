import type { EvalMemoryIsolation } from '@harnesys/contracts';

export interface EvalMemoryPolicySource {
  definition: { memory?: EvalMemoryIsolation };
}

export interface EvalMemoryPolicyCase {
  memory?: EvalMemoryIsolation;
}

/**
 * Effective memory isolation for an eval case: the pinned case overrides the
 * pinned suite, and both default to shared living-agent memory.
 */
export function resolveEffectiveEvalMemoryPolicy(
  suite: EvalMemoryPolicySource | null | undefined,
  caseDefinition: EvalMemoryPolicyCase | null | undefined,
): EvalMemoryIsolation {
  return caseDefinition?.memory ?? suite?.definition.memory ?? 'shared';
}
