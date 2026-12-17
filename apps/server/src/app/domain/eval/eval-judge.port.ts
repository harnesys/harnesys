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
}

export abstract class EvalJudgePort {
  abstract judge(input: EvalJudgeInput): Promise<EvalGraderResult[]>;
}
