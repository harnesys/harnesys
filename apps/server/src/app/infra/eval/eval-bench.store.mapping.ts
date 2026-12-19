import {
  EVAL_DEFAULT_CASE_ID,
  EvalBenchStatusSchema,
  EvalCostBasisSchema,
  EvalExperimentBudgetSchema,
  EvalExperimentOptionsSchema,
  EvalExperimentOriginSchema,
  EvalParticipantTargetSchema,
  EvalPinnedSuiteSchema,
  EvalRepeatCountSchema,
  EvalRunStatsSchema,
  EvalRunStatusSchema,
  EvalStreamEventSchema,
  EvalVerdictOutcomeSchema,
} from '@harnesys/contracts';
import type { Selectable } from 'kysely';
import type {
  EvalBench,
  EvalBenchSummary,
  EvalExperimentBudget,
  EvalExperimentOptions,
  EvalExperimentOrigin,
  EvalParticipant,
  EvalPinnedSuite,
  EvalRun,
  EvalVerdict,
} from '../../domain/eval/eval-bench.ts';
import type {
  EvalEventFrame,
  EvalRunStats,
  EvalStreamEvent,
} from '../../domain/eval/eval-events.ts';
import { EvalLabValidation } from '../../domain/eval/eval-lab.error.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import type {
  EvalBenchesTable,
  EvalEventsTable,
  EvalParticipantsTable,
  EvalRunsTable,
} from '../persistence/schema/org-db.eval.ts';

export type EvalBenchRow = Selectable<EvalBenchesTable>;
export type EvalParticipantRow = Selectable<EvalParticipantsTable>;
export type EvalRunRow = Selectable<EvalRunsTable>;
export type EvalEventRow = Selectable<EvalEventsTable>;

interface BenchExperimentFields {
  repeatCount: number;
  suite: EvalPinnedSuite | null;
  options: EvalExperimentOptions;
  budget: EvalExperimentBudget;
  origin: EvalExperimentOrigin;
  iterationOfBenchId: string | null;
}

function verdictFromRow(row: EvalBenchRow): EvalVerdict {
  return {
    outcome: EvalVerdictOutcomeSchema.parse(row.verdict_outcome),
    winnerParticipantId: row.verdict_winner_participant_id,
    notes: row.verdict_notes,
    updatedAt: row.verdict_updated_at,
  };
}

function parseStoredJson(raw: string | null | undefined, reason: string): unknown {
  if (raw === null || raw === undefined || raw.length === 0) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new EvalLabValidation(reason);
  }
}

function parseSuite(raw: string | null | undefined): EvalPinnedSuite | null {
  const value = parseStoredJson(raw, 'bench_suite_invalid');
  if (value === null) {
    return null;
  }
  const parsed = EvalPinnedSuiteSchema.safeParse(value);
  if (!parsed.success) {
    throw new EvalLabValidation('bench_suite_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function parseOptions(raw: string | null | undefined): EvalExperimentOptions {
  const value = parseStoredJson(raw, 'bench_options_invalid');
  if (value === null) {
    return EvalExperimentOptionsSchema.parse({});
  }
  const parsed = EvalExperimentOptionsSchema.safeParse(value);
  if (!parsed.success) {
    throw new EvalLabValidation('bench_options_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function parseBudget(raw: string | null | undefined): EvalExperimentBudget {
  const value = parseStoredJson(raw, 'bench_budget_invalid');
  if (value === null) {
    return EvalExperimentBudgetSchema.parse({});
  }
  const parsed = EvalExperimentBudgetSchema.safeParse(value);
  if (!parsed.success) {
    throw new EvalLabValidation('bench_budget_invalid', { issues: parsed.error.issues });
  }
  return parsed.data;
}

function parseOrigin(row: EvalBenchRow): EvalExperimentOrigin {
  const parsed = EvalExperimentOriginSchema.safeParse({
    kind: row.origin_kind ?? 'user',
    agentId: row.origin_agent_id ?? null,
    threadId: row.origin_thread_id ?? null,
    runId: row.origin_run_id ?? null,
  });
  return parsed.success
    ? parsed.data
    : { kind: 'user', agentId: null, threadId: null, runId: null };
}

function parseRepeatCount(row: EvalBenchRow): number {
  const parsed = EvalRepeatCountSchema.safeParse(row.repeat_count ?? 1);
  return parsed.success ? parsed.data : 1;
}

function experimentFieldsOf(row: EvalBenchRow): BenchExperimentFields {
  return {
    repeatCount: parseRepeatCount(row),
    suite: parseSuite(row.suite_snapshot_json),
    options: parseOptions(row.options_json),
    budget: parseBudget(row.budget_json),
    origin: parseOrigin(row),
    iterationOfBenchId: row.iteration_of_bench_id ?? null,
  };
}

export function benchRowToRecord(row: EvalBenchRow): EvalBench {
  const experiment = experimentFieldsOf(row);
  return {
    id: row.id,
    orgId: row.org_id,
    title: row.title,
    prompt: row.prompt,
    status: EvalBenchStatusSchema.parse(row.status),
    nextEventSeq: row.next_event_seq,
    verdict: verdictFromRow(row),
    repeatCount: experiment.repeatCount,
    suite: experiment.suite,
    options: experiment.options,
    budget: experiment.budget,
    origin: experiment.origin,
    iterationOfBenchId: experiment.iterationOfBenchId,
    startedAt: row.started_at ?? null,
    deadlineAt: row.deadline_at ?? null,
    costCapUnverified: row.cost_cap_unverified === 1,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    archivedAt: row.archived_at ?? null,
  };
}

export function benchRowToSummary(row: EvalBenchRow, participantCount: number): EvalBenchSummary {
  const experiment = experimentFieldsOf(row);
  return {
    id: row.id,
    title: row.title,
    status: EvalBenchStatusSchema.parse(row.status),
    participantCount,
    repeatCount: experiment.repeatCount,
    caseCount: experiment.suite === null ? 1 : experiment.suite.definition.cases.length,
    origin: experiment.origin,
    startedAt: row.started_at ?? null,
    deadlineAt: row.deadline_at ?? null,
    costCapUnverified: row.cost_cap_unverified === 1,
    verdict: verdictFromRow(row),
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    archivedAt: row.archived_at ?? null,
  };
}

function participantTargetOf(row: EvalParticipantRow) {
  if (row.kind === 'agent') {
    return { kind: 'agent', agentId: row.agent_id ?? '' };
  }
  if (row.kind === 'variant') {
    return { kind: 'variant', variantId: row.variant_id ?? '' };
  }
  return {
    kind: 'external',
    runnerId: row.runner_id ?? '',
    ...(row.model === null || row.model === undefined ? {} : { model: row.model }),
    ...(row.effort === null || row.effort === undefined ? {} : { effort: row.effort }),
    ...(row.variant === null || row.variant === undefined ? {} : { variant: row.variant }),
  };
}

export function participantRowToRecord(row: EvalParticipantRow): EvalParticipant {
  return {
    id: row.id,
    orgId: row.org_id,
    benchId: row.bench_id,
    position: row.position,
    target: EvalParticipantTargetSchema.parse(participantTargetOf(row)),
    label: row.label,
    createdAt: row.created_at,
  };
}

export function runRowToRecord(row: EvalRunRow): EvalRun {
  return {
    id: row.id,
    orgId: row.org_id,
    benchId: row.bench_id,
    participantId: row.participant_id,
    attempt: row.attempt,
    status: EvalRunStatusSchema.parse(row.status),
    prompt: row.prompt,
    trialId: row.trial_id ?? null,
    caseId: row.case_id ?? EVAL_DEFAULT_CASE_ID,
    repeatIndex: row.repeat_index ?? 1,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    wallTimeMs: row.wall_time_ms,
    stats: {
      wallTimeMs: row.wall_time_ms,
      steps: row.steps,
      toolCalls: row.tool_calls,
      toolErrors: row.tool_errors,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      cacheReadTokens: row.cache_read_tokens,
      cacheWriteTokens: row.cache_write_tokens,
      reasoningTokens: row.reasoning_tokens,
      costUsd: row.cost_usd,
      costBasis: EvalCostBasisSchema.parse(row.cost_basis),
    },
    finalText: row.final_text,
    error:
      row.error_code === null ? null : { code: row.error_code, message: row.error_message ?? '' },
    threadId: row.thread_id,
    threadRunId: row.thread_run_id,
    createdAt: row.created_at,
  };
}

export function eventRowToFrame(row: EvalEventRow): EvalEventFrame {
  return {
    seq: row.seq,
    benchId: row.bench_id,
    participantId: row.participant_id,
    runId: row.run_id,
    ...(row.trial_id === null ? {} : { trialId: row.trial_id }),
    ...(row.case_id === null ? {} : { caseId: row.case_id }),
    ...(row.repeat_index === null ? {} : { repeatIndex: row.repeat_index }),
    at: row.at,
    event: parseEventPayload(row.payload_json),
    runStats: parseRunStats(row.stats_json),
  };
}

function parseEventPayload(json: string): EvalStreamEvent {
  const raw = parseJson(json);
  const parsed = EvalStreamEventSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  return {
    type: 'run.notice',
    code: 'invalid_event_payload',
    message: 'Stored event payload could not be parsed',
  };
}

function parseRunStats(json: string): EvalRunStats {
  const raw = parseJson(json);
  const parsed = EvalRunStatsSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyEvalRunStats();
}

function parseJson(json: string): unknown {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed;
  } catch {
    return null;
  }
}
