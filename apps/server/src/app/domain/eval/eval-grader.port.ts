import type {
  EvalCriterion,
  EvalRunError,
  EvalRunStats,
  EvalRunStatus,
  EvalScoreDraft,
  EvalScoringConfig,
} from '@harnesys/contracts';
import type { EvalArtifactSummary } from './eval-artifact.port.ts';

export type EvalGraderResult = EvalScoreDraft;
export type EvalGradeResult = EvalGraderResult;

export interface EvalGradeRunState {
  status: EvalRunStatus;
  finalText: string | null;
  stats: EvalRunStats;
  error: EvalRunError | null;
}

export interface EvalToolTimelineEntry {
  name: string;
  ok: boolean | null;
  error: string | null;
}

export interface EvalGradeContext {
  orgId: string;
  benchId: string;
  trialId: string;
  runId: string;
  caseId: string;
  prompt: string;
  criteria: readonly EvalCriterion[];
  run: EvalGradeRunState;
  artifacts: EvalArtifactSummary;
  workspaceDir: string | null;
}

export interface EvalGradeRequest extends EvalGradeContext {
  scoring: EvalScoringConfig;
  timeline: readonly EvalToolTimelineEntry[];
}

export abstract class EvalGraderPort {
  abstract grade(request: EvalGradeRequest): Promise<EvalGraderResult[]>;
}
