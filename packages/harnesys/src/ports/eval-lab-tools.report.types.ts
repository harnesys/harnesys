import type {
  EvalLabOutcomeCounts,
  EvalLabToolBenchStatus,
  EvalLabToolIsolation,
  EvalLabToolJsonValue,
} from './eval-lab-tools.base.types.ts';

export interface EvalLabCompareVariantsInput {
  benchId: string;
  participantIds?: string[];
}

export interface EvalLabCompareRow {
  caseId: string;
  outcomesByParticipant: Record<string, EvalLabOutcomeCounts>;
}

export interface EvalLabAggregateDelta {
  participantId: string;
  vsParticipantId: string;
  successRateDelta: number | null;
  scoreMeanDelta: number | null;
  costDelta: number | null;
  stepsDelta: number | null;
  wallTimeMsDelta: number | null;
  toolErrorsDelta: number | null;
  artifactStabilityDelta: number | null;
}

export interface EvalLabCompareParticipantSummary {
  participantId: string;
  label: string;
  variantId: string | null;
  isolation: EvalLabToolIsolation;
}

export interface EvalLabCompareVariantsResult {
  baselineParticipantId: string | null;
  participants: EvalLabCompareParticipantSummary[];
  rows: EvalLabCompareRow[];
  aggregateDeltas: EvalLabAggregateDelta[];
  notes: string[];
}

export interface EvalLabGetTrialTraceInput {
  benchId: string;
  trialId: string;
  maxEvents?: number;
}

export interface EvalLabToolTraceEffectiveScore {
  graderKind: string;
  graderId: string;
  graderVersion: string;
  passed: boolean | null;
  score: number | null;
  confidence: number | null;
}

export interface EvalLabToolTraceScore {
  criterionKey: string;
  effective: EvalLabToolTraceEffectiveScore | null;
  passed: boolean | null;
  score: number | null;
  rationale: string;
  evidence: string | null;
}

export interface EvalLabToolTraceEvent {
  seq: number;
  type: string;
  at: string;
  caseId?: string;
  repeatIndex?: number;
  toolName?: string;
  ok?: boolean;
  args?: EvalLabToolJsonValue | null;
  result?: EvalLabToolJsonValue | null;
  error?: string;
  text?: string;
  code?: string;
}

export interface EvalLabToolTraceToolCall {
  toolCallId: string;
  name: string;
  startedSeq: number;
  completedSeq: number | null;
  at: string;
  args: EvalLabToolJsonValue | null;
  ok: boolean | null;
  result: EvalLabToolJsonValue | null;
  error: string | null;
  caseId?: string;
  repeatIndex?: number;
}

export interface EvalLabToolTraceMemoryNote {
  seq: number;
  at: string;
  kind: string;
  tag: string | null;
  facts: string[];
  text: string;
  hash: string;
  supersedes: boolean;
  caseId?: string;
  repeatIndex?: number;
}

export interface EvalLabToolTraceHint {
  kind: string;
  message: string;
  count: number;
  trialIds: string[];
}

export interface EvalLabGetTrialTraceResult {
  trial: {
    id: string;
    caseId: string;
    repeatIndex: number;
    participantId: string;
    variantId: string | null;
    runId: string | null;
    status: string | null;
    error: { code: string; message: string } | null;
    finalText: string | null;
  };
  scores: EvalLabToolTraceScore[];
  diagnosis: {
    taxonomy: { code: string; evidence: string[] }[];
    hints: EvalLabToolTraceHint[];
  };
  events: EvalLabToolTraceEvent[];
  toolCalls: EvalLabToolTraceToolCall[];
  memoryNotes: EvalLabToolTraceMemoryNote[];
}

export interface EvalLabCancelExperimentInput {
  benchId: string;
}

export interface EvalLabCancelExperimentResult {
  benchId: string;
  status: EvalLabToolBenchStatus;
}

export interface EvalLabListExperimentsInput {
  limit?: number;
  includeArchived?: boolean;
}

export interface EvalLabToolExperimentSummary {
  benchId: string;
  title: string;
  status: EvalLabToolBenchStatus;
  createdAt: string;
  origin: {
    kind: 'user' | 'agent';
    agentId: string | null;
    threadId: string | null;
    runId: string | null;
  };
  deepLink: string;
}

export interface EvalLabListExperimentsResult {
  items: EvalLabToolExperimentSummary[];
}
