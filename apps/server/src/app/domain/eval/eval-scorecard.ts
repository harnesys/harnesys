import {
  EVAL_MAX_CASES_PER_SUITE,
  type EvalAggregateView,
  type EvalExperimentReport,
  type EvalFailureTaxonomy,
  type EvalJsonValue,
  type EvalScorecard,
  type EvalScorecardPayload,
  EvalScorecardPayloadSchema,
  EvalScorecardSchema,
  type EvalVariantView,
} from '@harnesys/contracts';
import { evalTrialOutcome } from './eval-aggregate-math.ts';
import { evalContentHash } from './eval-hash.ts';
import { EvalScorecardConflict, EvalScorecardValidation } from './eval-lab.error.ts';
import { assertPinnedSuiteValid, evalSuiteHash } from './eval-suite.ts';
import { evalVariantHash } from './eval-variant.ts';

export const EVAL_MAX_SCORECARD_PAYLOAD_BYTES = 64 * 1024;
export const EVAL_MAX_SCORECARD_FAILURE_REASONS = 12;

export interface BuildEvalScorecardPayloadInput {
  orgId: string;
  report: EvalExperimentReport;
  aggregate: EvalAggregateView;
  variant: EvalVariantView;
  label: string;
}

type EvalScorecardPayloadBody = Omit<EvalScorecardPayload, 'contentHash'>;

interface EvalScorecardFailureReasonCount {
  code: EvalFailureTaxonomy;
  count: number;
}

function failureReasonsOf(
  report: EvalExperimentReport,
  participantId: string,
): EvalScorecardFailureReasonCount[] {
  const counts = new Map<EvalFailureTaxonomy, number>();
  for (const trial of report.trials) {
    if (trial.trial.participantId !== participantId) {
      continue;
    }
    const outcome = evalTrialOutcome(trial.trial.latestRun, trial.scores);
    if (outcome === 'passed' || outcome === 'pending') {
      continue;
    }
    for (const entry of trial.diagnosis?.taxonomy ?? []) {
      counts.set(entry.code, (counts.get(entry.code) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
    .slice(0, EVAL_MAX_SCORECARD_FAILURE_REASONS);
}

export function assertEvalScorecardPublishable(
  report: EvalExperimentReport,
  aggregate: EvalAggregateView,
  variant: EvalVariantView,
): void {
  if (report.bench.status !== 'completed') {
    throw new EvalScorecardConflict('bench_not_completed', {
      benchId: report.bench.id,
      status: report.bench.status,
    });
  }
  if (report.suite === null) {
    throw new EvalScorecardConflict('not_lab_experiment', { benchId: report.bench.id });
  }
  const expectedSuiteHash = evalSuiteHash(report.suite.definition);
  if (expectedSuiteHash !== report.suite.hash) {
    throw new EvalScorecardConflict('suite_hash_mismatch', {
      expected: report.suite.hash,
      actual: expectedSuiteHash,
    });
  }
  assertPinnedSuiteValid(report.suite);
  if (aggregate.variantId === null || aggregate.variantId !== variant.id) {
    throw new EvalScorecardConflict('variant_not_in_experiment', {
      participantId: aggregate.participantId,
      variantId: aggregate.variantId,
    });
  }
  const expectedVariantHash = evalVariantHash(variant.snapshot);
  if (expectedVariantHash !== variant.hash) {
    throw new EvalScorecardConflict('variant_hash_mismatch', {
      expected: variant.hash,
      actual: expectedVariantHash,
    });
  }
  const graded = report.trials.some(
    (trial) =>
      trial.trial.participantId === aggregate.participantId &&
      (trial.scores.passed !== null ||
        trial.scores.score !== null ||
        trial.scores.criteria.some((criterion) => criterion.effective !== null)),
  );
  if (!graded) {
    throw new EvalScorecardConflict('no_graded_trials', {
      participantId: aggregate.participantId,
      benchId: report.bench.id,
    });
  }
}

function buildPayloadBody(input: BuildEvalScorecardPayloadInput): EvalScorecardPayloadBody {
  const { report, aggregate, variant, label } = input;
  const suite = report.suite;
  if (suite === null) {
    throw new EvalScorecardConflict('not_lab_experiment', { benchId: report.bench.id });
  }
  const cost = aggregate.metrics.cost;
  return {
    schemaVersion: 1,
    label: label.trim(),
    benchId: report.bench.id,
    title: report.bench.title,
    suite: {
      key: suite.suiteKey,
      version: suite.version,
      hash: suite.hash,
      name: suite.definition.name,
    },
    variant: {
      id: variant.id,
      hash: variant.hash,
      agentId: variant.sourceAgentId,
      participantId: aggregate.participantId,
    },
    summary: {
      trialCount: aggregate.trialCount,
      outcomes: {
        passed: aggregate.outcomes.passed,
        failed: aggregate.outcomes.failed,
        runFailed: aggregate.outcomes.runFailed,
        pending: aggregate.outcomes.pending,
      },
      successRate: aggregate.successRate,
      score:
        aggregate.score === null
          ? null
          : {
              mean: aggregate.score.mean,
              median: aggregate.score.median,
              stddev: aggregate.score.stddev,
            },
      stability: {
        consistentCases: aggregate.stability.consistentCases,
        casesWithRepeats: aggregate.stability.casesWithRepeats,
        fraction: aggregate.stability.fraction,
      },
      flakyCaseCount: aggregate.flakyCases.length,
      metrics: {
        steps: aggregate.metrics.steps,
        wallTimeMs: aggregate.metrics.wallTimeMs,
        toolCalls: aggregate.metrics.toolCalls,
        toolErrors: aggregate.metrics.toolErrors,
        totalTokens: aggregate.metrics.totalTokens,
        cost: {
          usd: cost.usd,
          known: cost.known,
          total: cost.total,
          basis: cost.basis,
        },
      },
      artifactStability: {
        manifestFraction: aggregate.artifactStability.manifestFraction,
        finalTextFraction: aggregate.artifactStability.finalTextFraction,
      },
    },
    cases: aggregate.stability.cases.slice(0, EVAL_MAX_CASES_PER_SUITE).map((item) => ({
      caseId: item.caseId,
      outcomes: {
        passed: item.outcomes.passed,
        failed: item.outcomes.failed,
        runFailed: item.outcomes.runFailed,
        pending: item.outcomes.pending,
      },
      passRate: item.passRate,
      stable: item.stable,
    })),
    failureReasons: failureReasonsOf(report, aggregate.participantId),
    sourceReport: {
      schemaVersion: 2,
      exportedAt: report.exportedAt,
      deepLink: `/o/${input.orgId}/evals/${report.bench.id}`,
    },
  };
}

function assertPayloadSize(payload: EvalScorecardPayload): void {
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (bytes > EVAL_MAX_SCORECARD_PAYLOAD_BYTES) {
    throw new EvalScorecardValidation('payload_too_large', {
      limit: EVAL_MAX_SCORECARD_PAYLOAD_BYTES,
      bytes,
    });
  }
}

export function buildEvalScorecardPayload(
  input: BuildEvalScorecardPayloadInput,
): EvalScorecardPayload {
  assertEvalScorecardPublishable(input.report, input.aggregate, input.variant);
  const body = EvalScorecardPayloadSchema.omit({ contentHash: true }).parse(
    buildPayloadBody(input),
  );
  const contentHash = evalContentHash(body as EvalJsonValue);
  const parsed = EvalScorecardPayloadSchema.safeParse({ ...body, contentHash });
  if (!parsed.success) {
    throw new EvalScorecardValidation('payload_invalid', { issues: parsed.error.issues });
  }
  assertPayloadSize(parsed.data);
  return parsed.data;
}

export function assertEvalScorecardPayloadValid(payload: unknown): EvalScorecardPayload {
  const parsed = EvalScorecardPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new EvalScorecardValidation('payload_invalid', { issues: parsed.error.issues });
  }
  const { contentHash, ...body } = parsed.data;
  const expected = evalContentHash(body as EvalJsonValue);
  if (expected !== contentHash) {
    throw new EvalScorecardValidation('payload_hash_mismatch', {
      expected: contentHash,
      actual: expected,
    });
  }
  assertPayloadSize(parsed.data);
  return parsed.data;
}

export interface EvalScorecardRecordMeta {
  orgId: string;
  id: string;
  benchId: string;
  suiteKey: string;
  suiteVersion: number;
  suiteHash: string;
  variantId: string;
  variantHash: string;
  agentId: string | null;
  createdByUserId: string;
  createdAt: string;
  payload: unknown;
}

export function assertEvalScorecardRecordValid(meta: EvalScorecardRecordMeta): EvalScorecard {
  const payload = assertEvalScorecardPayloadValid(meta.payload);
  if (
    payload.benchId !== meta.benchId ||
    payload.suite.key !== meta.suiteKey ||
    payload.suite.version !== meta.suiteVersion ||
    payload.suite.hash !== meta.suiteHash ||
    payload.variant.id !== meta.variantId ||
    payload.variant.hash !== meta.variantHash ||
    payload.variant.agentId !== meta.agentId
  ) {
    throw new EvalScorecardValidation('scorecard_row_mismatch', {
      scorecardId: meta.id,
      benchId: meta.benchId,
    });
  }
  const parsed = EvalScorecardSchema.safeParse({
    orgId: meta.orgId,
    id: meta.id,
    benchId: meta.benchId,
    suiteKey: meta.suiteKey,
    suiteVersion: meta.suiteVersion,
    suiteHash: meta.suiteHash,
    variantId: meta.variantId,
    variantHash: meta.variantHash,
    agentId: meta.agentId,
    label: payload.label,
    scorecard: payload,
    publishedByUserId: meta.createdByUserId,
    publishedAt: meta.createdAt,
  });
  if (!parsed.success) {
    throw new EvalScorecardValidation('scorecard_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}
