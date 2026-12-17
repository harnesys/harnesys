import {
  EVAL_LAB_MAX_CONCURRENCY,
  EVAL_MAX_ARTIFACT_TEXT_BYTES,
  EVAL_MAX_ARTIFACT_TOTAL_BYTES,
  EVAL_MAX_CASES_PER_SUITE,
  EVAL_MAX_REPEATS,
  EVAL_MAX_TRIALS_PER_EXPERIMENT,
  EVAL_MAX_VARIANT_NAME_CHARS,
  type EvalExperimentBudget,
  EvalExperimentBudgetSchema,
  type EvalExperimentOptions,
  type EvalVariantPatch,
  EvalVariantPatchSchema,
  type EvalVariantSnapshot,
  EvalVariantSnapshotSchema,
  type PromoteEvalVariantBody,
  PromoteEvalVariantBodySchema,
} from '@harnesys/contracts';
import { EvalLabLimit, EvalLabValidation, EvalVariantInUse } from './eval-lab.error.ts';
import { assertVariantSnapshotRunnable } from './eval-variant.ts';

export {
  EVAL_BUNDLED_PRESET_VERSION,
  EVAL_DEFAULT_CASE_ID,
  EVAL_LAB_MAX_CONCURRENCY,
  EVAL_MAX_ARTIFACT_TEXT_BYTES,
  EVAL_MAX_ARTIFACT_TOTAL_BYTES,
  EVAL_MAX_CASES_PER_SUITE,
  EVAL_MAX_COMMAND_ARGS,
  EVAL_MAX_COMMAND_TIMEOUT_MS,
  EVAL_MAX_CRITERIA_PER_CASE,
  EVAL_MAX_FIXTURE_BYTES,
  EVAL_MAX_FIXTURE_FILES,
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  EVAL_MAX_PATCH_JSON_CHARS,
  EVAL_MAX_REPEATS,
  EVAL_MAX_SUITE_ARTIFACT_BYTES,
  EVAL_MAX_TRIALS_PER_EXPERIMENT,
  EVAL_MAX_VARIANT_INSTRUCTIONS_CHARS,
  EVAL_MAX_VARIANT_NAME_CHARS,
} from '@harnesys/contracts';
export {
  assertPinnedSuiteValid as assertEvalPinnedSuiteValid,
  assertSuiteArtifactSize,
} from './eval-suite.ts';

export const EVAL_MAX_WORKSPACE_COPY_BYTES = 20 * 1024 * 1024;
export const EVAL_MAX_WORKSPACE_FILES = 1_000;
export const EVAL_MAX_JUDGE_FINAL_TEXT_CHARS = 12_000;
export const EVAL_MAX_JUDGE_TIMELINE_ENTRIES = 50;
export const EVAL_MAX_JUDGE_PATCH_CHARS = 16_000;
export const EVAL_MAX_CHECKER_OUTPUT_CHARS = 4_000;

export function assertWorkspaceCopyCaps(totalBytes: number, fileCount: number): void {
  if (totalBytes > EVAL_MAX_WORKSPACE_COPY_BYTES) {
    throw new EvalLabLimit('workspace_copy_too_large', {
      limit: EVAL_MAX_WORKSPACE_COPY_BYTES,
      totalBytes,
    });
  }
  if (fileCount > EVAL_MAX_WORKSPACE_FILES) {
    throw new EvalLabLimit('workspace_file_limit', {
      limit: EVAL_MAX_WORKSPACE_FILES,
      fileCount,
    });
  }
}

export function assertArtifactTextBytes(bytes: number): void {
  if (bytes > EVAL_MAX_ARTIFACT_TEXT_BYTES) {
    throw new EvalLabLimit('artifact_text_too_large', {
      limit: EVAL_MAX_ARTIFACT_TEXT_BYTES,
      bytes,
    });
  }
}

export function assertArtifactTotalTextBytes(bytes: number): void {
  if (bytes > EVAL_MAX_ARTIFACT_TOTAL_BYTES) {
    throw new EvalLabLimit('artifact_total_too_large', {
      limit: EVAL_MAX_ARTIFACT_TOTAL_BYTES,
      bytes,
    });
  }
}

export interface EvalRetryBudgetInput {
  nextRunCount: number;
  budget: EvalExperimentBudget;
  deadlineAt: string | null;
  now: string;
  knownCostUsd?: number;
}

export interface ExperimentPlanCapsInput {
  caseCount: number;
  repeatCount: number;
  participantCount: number;
  options?: EvalExperimentOptions;
  budget?: EvalExperimentBudget;
}

export function assertEvalVariantNameValid(name: string): void {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new EvalLabValidation('variant_name_required');
  }
  if (trimmed.length > EVAL_MAX_VARIANT_NAME_CHARS) {
    throw new EvalLabValidation('variant_name_too_long', { limit: EVAL_MAX_VARIANT_NAME_CHARS });
  }
}

export function assertEvalVariantPatchValid(patch: EvalVariantPatch): void {
  const parsed = EvalVariantPatchSchema.safeParse(patch);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_patch_invalid', { issues: parsed.error.issues });
  }
}

export function assertCanCreateVariant(input: {
  name: string;
  patch?: EvalVariantPatch | null;
}): void {
  assertEvalVariantNameValid(input.name);
  if (input.patch !== undefined && input.patch !== null) {
    assertEvalVariantPatchValid(input.patch);
  }
}

export function assertEvalVariantSnapshotValid(snapshot: EvalVariantSnapshot): void {
  const parsed = EvalVariantSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new EvalLabValidation('variant_snapshot_invalid', { issues: parsed.error.issues });
  }
  assertVariantSnapshotRunnable(parsed.data);
}

export function assertCanDeleteVariant(variantId: string, referenceCount: number): void {
  if (referenceCount > 0) {
    throw new EvalVariantInUse(variantId, referenceCount);
  }
}

export function assertCanPromoteVariant(
  body: PromoteEvalVariantBody,
  snapshot: EvalVariantSnapshot,
): void {
  const parsed = PromoteEvalVariantBodySchema.safeParse(body);
  if (!parsed.success) {
    throw new EvalLabValidation('promotion_invalid', { issues: parsed.error.issues });
  }
  assertEvalVariantSnapshotValid(snapshot);
}

function assertPlanCounts(input: ExperimentPlanCapsInput): number {
  if (input.caseCount < 1 || input.caseCount > EVAL_MAX_CASES_PER_SUITE) {
    throw new EvalLabValidation('case_count_out_of_range', {
      limit: EVAL_MAX_CASES_PER_SUITE,
      caseCount: input.caseCount,
    });
  }
  if (input.repeatCount < 1 || input.repeatCount > EVAL_MAX_REPEATS) {
    throw new EvalLabValidation('repeat_count_out_of_range', {
      limit: EVAL_MAX_REPEATS,
      repeatCount: input.repeatCount,
    });
  }
  if (input.participantCount < 1) {
    throw new EvalLabValidation('participant_count_out_of_range', {
      participantCount: input.participantCount,
    });
  }
  const plannedTrials = input.caseCount * input.repeatCount * input.participantCount;
  if (plannedTrials > EVAL_MAX_TRIALS_PER_EXPERIMENT) {
    throw new EvalLabLimit('trial_limit', {
      limit: EVAL_MAX_TRIALS_PER_EXPERIMENT,
      plannedTrials,
      participantCount: input.participantCount,
      caseCount: input.caseCount,
      repeatCount: input.repeatCount,
    });
  }
  return plannedTrials;
}

function assertPlanOptionsConcurrency(input: ExperimentPlanCapsInput): void {
  const concurrency = input.options?.concurrency;
  if (
    concurrency !== undefined &&
    (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > EVAL_LAB_MAX_CONCURRENCY)
  ) {
    throw new EvalLabValidation('concurrency_out_of_range', { limit: EVAL_LAB_MAX_CONCURRENCY });
  }
}

function assertPlanBudget(input: ExperimentPlanCapsInput, plannedTrials: number): void {
  if (input.budget === undefined) {
    return;
  }
  const parsed = EvalExperimentBudgetSchema.safeParse(input.budget);
  if (!parsed.success) {
    throw new EvalLabValidation('budget_invalid', { issues: parsed.error.issues });
  }
  const budget = parsed.data;
  if (budget.maxTrials !== undefined) {
    if (budget.maxTrials < plannedTrials) {
      throw new EvalLabLimit('budget_too_small', { plannedTrials, maxTrials: budget.maxTrials });
    }
    if (budget.maxTrials > EVAL_MAX_TRIALS_PER_EXPERIMENT) {
      throw new EvalLabLimit('budget_too_large', { limit: EVAL_MAX_TRIALS_PER_EXPERIMENT });
    }
  }
  if (budget.maxDurationMs !== undefined && budget.maxDurationMs <= 0) {
    throw new EvalLabValidation('budget_invalid');
  }
  if (budget.maxCostUsd !== undefined && budget.maxCostUsd < 0) {
    throw new EvalLabValidation('budget_invalid');
  }
}

export function assertExperimentPlanCaps(input: ExperimentPlanCapsInput): number {
  const plannedTrials = assertPlanCounts(input);
  assertPlanOptionsConcurrency(input);
  assertPlanBudget(input, plannedTrials);
  return plannedTrials;
}

export function assertEvalRetryBudget(input: EvalRetryBudgetInput): void {
  if (input.nextRunCount > EVAL_MAX_TRIALS_PER_EXPERIMENT) {
    throw new EvalLabLimit('trial_limit', {
      limit: EVAL_MAX_TRIALS_PER_EXPERIMENT,
      plannedTrials: input.nextRunCount,
    });
  }
  const parsed = EvalExperimentBudgetSchema.safeParse(input.budget);
  if (!parsed.success) {
    throw new EvalLabValidation('budget_invalid', { issues: parsed.error.issues });
  }
  const budget = parsed.data;
  if (budget.maxTrials !== undefined && input.nextRunCount > budget.maxTrials) {
    throw new EvalLabLimit('budget_exceeded', {
      reason: 'max_trials',
      maxTrials: budget.maxTrials,
      runCount: input.nextRunCount,
    });
  }
  if (budget.maxDurationMs !== undefined) {
    if (input.deadlineAt !== null && Date.parse(input.now) >= Date.parse(input.deadlineAt)) {
      throw new EvalLabLimit('budget_exceeded', {
        reason: 'deadline_exceeded',
        deadlineAt: input.deadlineAt,
      });
    }
  }
  if (
    budget.maxCostUsd !== undefined &&
    input.knownCostUsd !== undefined &&
    input.knownCostUsd >= budget.maxCostUsd
  ) {
    throw new EvalLabLimit('budget_exceeded', {
      reason: 'max_cost_usd',
      maxCostUsd: budget.maxCostUsd,
      knownCostUsd: input.knownCostUsd,
    });
  }
}
