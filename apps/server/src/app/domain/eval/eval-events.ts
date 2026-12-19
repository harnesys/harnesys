import type {
  EvalRunError,
  EvalRunStats,
  EvalStreamEvent,
  EvalTerminalRunStatus,
} from '@harnesys/contracts';

export type {
  EvalBenchChange,
  EvalBenchChangeKind,
  EvalCostBasis,
  EvalEventFrame,
  EvalRunError,
  EvalRunStats,
  EvalStreamEvent,
  EvalTerminalRunStatus,
} from '@harnesys/contracts';

export interface AppendEvalEventInput {
  runId: string;
  participantId: string;
  at: string;
  event: EvalStreamEvent;
  runStats: EvalRunStats;
  trialId?: string;
  caseId?: string;
  repeatIndex?: number;
}

export interface EvalRunSettlement {
  status: EvalTerminalRunStatus;
  endedAt: string;
  wallTimeMs: number;
  stats: EvalRunStats;
  finalText: string | null;
  error: EvalRunError | null;
  threadId: string | null;
  threadRunId: string | null;
}
