import type { AgentLevel } from '@harnesys/contracts';
import type {
  EvalLabGetExperimentResult,
  EvalLabToolBenchStatus,
  EvalLabToolJsonValue,
  EvalLabToolParticipantSummary,
  EvalLabToolParticipantTarget,
  EvalLabToolPreset,
  EvalLabToolSourceKind,
  EvalLabToolVariantSource,
  EvalLabToolVerdictOutcome,
} from './eval-lab-tools.base.types.ts';

export interface EvalLabGetPresetInput {
  presetKey: string;
}

export interface EvalLabGetPresetResult extends EvalLabToolPreset {
  hash: string;
  definition: EvalLabToolJsonValue;
}

export interface EvalLabToolSuiteSummary {
  id: string;
  name: string;
  description: string;
  sourceKind: 'custom' | 'imported';
  latestVersion: number;
  caseCount: number;
  tags: string[];
  requiresCommands: boolean;
  requiresJudge: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EvalLabListSuitesResult {
  suites: EvalLabToolSuiteSummary[];
}

export interface EvalLabGetSuiteInput {
  suiteId: string;
  version?: number;
}

export interface EvalLabGetSuiteResult {
  suite: EvalLabToolSuiteSummary;
  version: number;
  hash: string;
  definition: EvalLabToolJsonValue;
  availableVersions: number[];
}

export interface EvalLabCreateSuiteInput {
  name: string;
  description?: string;
  definition: EvalLabToolJsonValue;
}

export interface EvalLabCreateSuiteResult {
  suiteId: string;
  name: string;
  latestVersion: number;
  caseCount: number;
}

export interface EvalLabForkPresetInput {
  presetKey: string;
  name: string;
}

export interface EvalLabCreateSuiteVersionInput {
  suiteId: string;
  baseVersion: number;
  definition: EvalLabToolJsonValue;
}

export interface EvalLabCreateSuiteVersionResult {
  suiteId: string;
  version: number;
  hash: string;
}

export interface EvalLabImportSuiteInput {
  artifact: EvalLabToolJsonValue;
}

export interface EvalLabExportSuiteInput {
  suiteId: string;
  version?: number;
}

export interface EvalLabExportSuiteResult {
  artifact: EvalLabToolJsonValue;
}

export interface EvalLabListRunnersResult {
  runners: {
    id: string;
    label: string;
    available: boolean;
    unavailableReason?: string;
    minimumVersion?: string;
    installedVersion?: string;
  }[];
}

export interface EvalLabListRunnerModelsInput {
  runnerId: string;
  query?: string;
  limit?: number;
}

export interface EvalLabToolRunnerModel {
  id: string;
  label: string;
  provider?: string;
  providerLabel?: string;
  model?: string;
  variants?: string[];
  efforts?: string[];
  default?: boolean;
}

export interface EvalLabListRunnerModelsResult {
  runnerId: string;
  supported: boolean;
  models: EvalLabToolRunnerModel[];
  total: number;
  truncated: boolean;
  reason?: string;
}

export interface EvalLabGetVariantInput {
  variantId: string;
}

export interface EvalLabGetVariantResult {
  variantId: string;
  name: string;
  hash: string;
  sourceKind: EvalLabToolSourceKind;
  sourceAgentId: string | null;
  baseVariantId: string | null;
  patch: EvalLabToolJsonValue | null;
  snapshot: EvalLabToolJsonValue;
  createdAt: string;
}

export interface EvalLabDiffVariantInput {
  variantId: string;
}

export interface EvalLabDiffVariantResult {
  variantId: string;
  base: EvalLabToolVariantSource;
  changes: {
    field: string;
    kind: 'added' | 'removed' | 'changed';
    before?: EvalLabToolJsonValue;
    after?: EvalLabToolJsonValue;
  }[];
}

export interface EvalLabAddParticipantInput {
  benchId: string;
  target: EvalLabToolParticipantTarget;
  label?: string;
}

export interface EvalLabUpdateParticipantInput {
  benchId: string;
  participantId: string;
  target: EvalLabToolParticipantTarget;
  label?: string;
}

export interface EvalLabRemoveParticipantInput {
  benchId: string;
  participantId: string;
}

export interface EvalLabParticipantMutationResult {
  benchId: string;
  status: EvalLabToolBenchStatus;
  participants: EvalLabToolParticipantSummary[];
}

export interface EvalLabRunParticipantInput {
  benchId: string;
  participantId: string;
}

export interface EvalLabRunParticipantResult {
  benchId: string;
  participantId: string;
  status: EvalLabToolBenchStatus;
  trialCount: number;
}

export interface EvalLabRetryTrialInput {
  benchId: string;
  trialId: string;
}

export interface EvalLabRetryTrialResult {
  benchId: string;
  trialId: string;
  status: EvalLabToolBenchStatus;
}

export interface EvalLabRerunExperimentInput {
  benchId: string;
}

export interface EvalLabSetVerdictInput {
  benchId: string;
  outcome: EvalLabToolVerdictOutcome;
  winnerParticipantId?: string | null;
  notes?: string;
}

export interface EvalLabSetVerdictResult {
  benchId: string;
  outcome: EvalLabToolVerdictOutcome;
  winnerParticipantId: string | null;
  notes: string;
}

export interface EvalLabWaitExperimentInput {
  benchId: string;
  timeoutMs?: number;
  includeTrials?: boolean;
}

export interface EvalLabWaitExperimentResult extends EvalLabGetExperimentResult {
  waitedMs: number;
  timedOut: boolean;
}

export type EvalLabPromoteVariantTarget =
  | { kind: 'existing'; agentId: string }
  | {
      kind: 'new';
      name: string;
      role?: string;
      level?: AgentLevel;
      departmentId?: string | null;
    };

export interface EvalLabPromoteVariantInput {
  variantId: string;
  target: EvalLabPromoteVariantTarget;
  confirm: boolean;
}

export interface EvalLabPromoteVariantResult {
  variantId: string;
  agentId: string;
  promotionId: string;
}

export interface EvalLabGradeTrialInput {
  benchId: string;
  trialId?: string;
}

export interface EvalLabGradeTrialResult {
  benchId: string;
  gradedCount: number;
  skippedCount: number;
  results: {
    trialId: string;
    graded: boolean;
    skippedReason: string | null;
    judgeUnavailable: boolean;
  }[];
}
