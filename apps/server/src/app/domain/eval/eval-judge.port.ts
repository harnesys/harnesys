import type { EvalCriterion, EvalScoringConfig } from '@harnesys/contracts';
import type { EvalGraderResult, EvalToolTimelineEntry } from './eval-grader.port.ts';

export interface EvalJudgeInput {
  orgId: string;
  benchId: string;
  trialId: string;
  runId: string;
  caseId: string;
  prompt: string;
  criteria: readonly EvalCriterion[];
  scoring: EvalScoringConfig;
  finalText: string | null;
  artifactPatch: string | null;
  timeline: readonly EvalToolTimelineEntry[];
  /**
   * Sanitized, non-secret blocks of agent-visible context that the tested agent saw
   * during the run (for example team/profile/system context). Must exclude memory facts.
   * Judge references them as context:1, context:2, ...
   */
  agentContext?: readonly string[];
}

export abstract class EvalJudgePort {
  abstract judge(input: EvalJudgeInput): Promise<EvalGraderResult[]>;
}
