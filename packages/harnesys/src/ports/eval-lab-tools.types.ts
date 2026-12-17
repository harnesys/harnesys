import type { AgentModelRef } from '@harnesys/contracts';

export type EvalLabToolSourceKind = 'agent' | 'base' | 'variant';
export type EvalLabToolBenchStatus = 'draft' | 'running' | 'completed';
export type EvalLabToolIsolation = 'ephemeral_variant' | 'shared_agent' | 'external_pane';
export type EvalLabToolOutcome = 'passed' | 'failed' | 'run_failed' | 'pending';
export type EvalLabToolCostBasis = 'actual' | 'notional' | 'unavailable';

export type EvalLabToolJsonValue =
  | null
  | boolean
  | number
  | string
  | EvalLabToolJsonValue[]
  | { [key: string]: EvalLabToolJsonValue };

export interface EvalLabToolVariantPatch {
  instructions?: string;
  role?: string;
  model?: AgentModelRef;
  skills?: string[];
  tools?: string[];
  packs?: { [key: string]: EvalLabToolJsonValue };
  defaultModeId?: string | null;
  budgetUsdDaily?: number | null;
  executionProfileId?: string | null;
  defaultWorkspaceRef?: { [key: string]: EvalLabToolJsonValue } | null;
  configPatch?: { [key: string]: EvalLabToolJsonValue };
}

export type EvalLabToolVariantSource =
  | { kind: 'agent'; agentId: string }
  | { kind: 'variant'; variantId: string }
  | { kind: 'base' };

export type EvalLabToolSuiteSource =
  | { presetKey: string; version?: number }
  | { suiteId: string; version?: number };

export type EvalLabToolExperimentVariantInput =
  | { label?: string; variantId: string }
  | { label?: string; sourceAgentId: string; patch?: EvalLabToolVariantPatch };

export interface EvalLabToolExperimentOptions {
  concurrency?: number;
  seed?: number;
  temperature?: number;
}

export interface EvalLabToolExperimentBudget {
  maxTrials?: number;
  maxDurationMs?: number;
  maxCostUsd?: number;
}

export interface EvalLabListPresetsInput {
  tag?: string;
}

export interface EvalLabToolPreset {
  key: string;
  name: string;
  version: number;
  description: string;
  caseCount: number;
  defaultRepeats: number;
  tags: string[];
  requiresJudge: boolean;
  requiresCommands: boolean;
}

export interface EvalLabListPresetsResult {
  presets: EvalLabToolPreset[];
}

export interface EvalLabListVariantsInput {
  agentId?: string;
}

export interface EvalLabToolVariantSummary {
  id: string;
  name: string;
  hash: string;
  sourceKind: EvalLabToolSourceKind;
  sourceAgentId: string | null;
  baseVariantId: string | null;
  createdAt: string;
}

export interface EvalLabListVariantsResult {
  variants: EvalLabToolVariantSummary[];
}

export interface EvalLabCreateVariantInput {
  name: string;
  source: EvalLabToolVariantSource;
  patch?: EvalLabToolVariantPatch;
}

export interface EvalLabCreateVariantResult {
  variantId: string;
  hash: string;
  name: string;
}

export interface EvalLabCreateExperimentInput {
  title: string;
  suite: EvalLabToolSuiteSource;
  variants: EvalLabToolExperimentVariantInput[];
  repeatCount?: number;
  options?: EvalLabToolExperimentOptions;
  budget?: EvalLabToolExperimentBudget;
  iterationOfBenchId?: string;
  start?: boolean;
}

export interface EvalLabCreateExperimentResult {
  benchId: string;
  deepLink: string;
  status: EvalLabToolBenchStatus;
  variantIds: string[];
  trialCount: number;
  warnings: string[];
}

export interface EvalLabStartExperimentInput {
  benchId: string;
}

export interface EvalLabStartExperimentResult {
  benchId: string;
  status: EvalLabToolBenchStatus;
  trialCount: number;
  warnings: string[];
}

export interface EvalLabOutcomeCounts {
  passed: number;
  failed: number;
  runFailed: number;
  pending: number;
}

export interface EvalLabToolMetric {
  mean: number | null;
  median: number | null;
  stddev: number | null;
  count: number;
}

export interface EvalLabToolCost {
  usd: number | null;
  coverage: number | null;
  basis: EvalLabToolCostBasis;
}

export interface EvalLabToolAggregate {
  successRate: number | null;
  score: { mean: number; median: number; stddev: number } | null;
  outcomes: EvalLabOutcomeCounts;
  stability: {
    consistentCases: number;
    casesWithRepeats: number;
    fraction: number | null;
  };
  steps: EvalLabToolMetric;
  wallTimeMs: EvalLabToolMetric;
  tokens: EvalLabToolMetric;
  cost: EvalLabToolCost;
  artifactStability: {
    manifestFraction: number | null;
    finalTextFraction: number | null;
  };
  flakyCaseCount: number;
}

export interface EvalLabToolVariantReport {
  participantId: string;
  variantId: string | null;
  label: string;
  isolation: EvalLabToolIsolation;
  aggregates: EvalLabToolAggregate;
}

export interface EvalLabToolTrialSummary {
  trialId: string;
  participantId: string;
  caseId: string;
  repeatIndex: number;
  variantId: string | null;
  status: string | null;
  outcome: EvalLabToolOutcome;
  passed: boolean | null;
  score: number | null;
}

export interface EvalLabGetExperimentInput {
  benchId: string;
  includeTrials?: boolean;
}

export interface EvalLabGetExperimentResult {
  benchId: string;
  title: string;
  status: EvalLabToolBenchStatus;
  progress: {
    trialsTotal: number;
    completed: number;
    failed: number;
    running: number;
    queued: number;
  };
  suite: { key: string; version: number; hash: string; name: string } | null;
  variants: EvalLabToolVariantReport[];
  topFailures: { taxonomy: string; count: number; exampleTrialId: string | null }[];
  flakyCaseCount: number;
  pendingGrades: number;
  recommendedVariantId?: string;
  promotionHint: string;
  trials?: EvalLabToolTrialSummary[];
}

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
}

export interface EvalLabCompareVariantsResult {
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
  text?: string;
  code?: string;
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
  };
  scores: EvalLabToolTraceScore[];
  diagnosis: {
    taxonomy: { code: string; evidence: string[] }[];
    hints: EvalLabToolTraceHint[];
  };
  events: EvalLabToolTraceEvent[];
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
