import type {
  EvalCriterion,
  EvalRunError,
  EvalRunStats,
  EvalRunStatus,
  EvalScoreDraft,
  EvalScoringConfig,
  SemanticScope,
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

export interface EvalMemoryFact {
  key?: string;
  text: string;
  scope: SemanticScope;
}

export interface EvalMemoryTurnSnapshot {
  afterTurn: number;
  facts: readonly EvalMemoryFact[];
}

export interface EvalMemorySnapshot {
  capturedAt: string;
  facts: readonly EvalMemoryFact[];
  turnSnapshots?: readonly EvalMemoryTurnSnapshot[];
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
  memorySnapshot?: EvalMemorySnapshot | null;
}

export interface EvalGradeRequest extends EvalGradeContext {
  scoring: EvalScoringConfig;
  timeline: readonly EvalToolTimelineEntry[];
  /** Sanitized non-memory agent-visible context blocks for judge grounding. */
  agentContext?: readonly string[];
}

export abstract class EvalGraderPort {
  abstract grade(request: EvalGradeRequest): Promise<EvalGraderResult[]>;
}
