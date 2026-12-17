import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import type {
  EvalBench,
  EvalBenchAggregate,
  EvalBenchStatus,
  EvalParticipant,
  EvalRun,
} from '../../domain/eval/eval-bench.ts';
import { deriveBenchStatus } from '../../domain/eval/eval-policy.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';
import type { OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  benchRowToRecord,
  participantRowToRecord,
  runRowToRecord,
} from './eval-bench.store.mapping.ts';

export interface EvalStoreDeps {
  readonly provider: PersistenceProvider;
  readonly transactions: OrgTransactionPort;
  readonly lockBench: (
    executor: OrgExecutor,
    session: OrgSession,
    orgId: string,
    benchId: string,
  ) => Promise<boolean>;
}

export interface InsertPendingEvalRunInput {
  id: string;
  orgId: string;
  benchId: string;
  participantId: string;
  attempt: number;
  prompt: string;
  createdAt: string;
  trialId?: string | null;
  caseId?: string | null;
  repeatIndex?: number;
  status?: 'pending' | 'queued';
}

export async function loadBenchRecord(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalBench> {
  const row = await executor
    .selectFrom('eval_benches')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', benchId)
    .executeTakeFirst();
  if (row === undefined) {
    throw new EvalBenchNotFound(benchId);
  }
  return benchRowToRecord(row);
}

export async function loadParticipants(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalParticipant[]> {
  const rows = await executor
    .selectFrom('eval_participants')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .orderBy('position', 'asc')
    .execute();
  return rows.map((row) => participantRowToRecord(row));
}

export async function loadRuns(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalRun[]> {
  const rows = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .orderBy('created_at', 'asc')
    .orderBy('attempt', 'asc')
    .orderBy('id', 'asc')
    .execute();
  return rows.map((row) => runRowToRecord(row));
}

export async function loadLatestRunForParticipant(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalRun | null> {
  const row = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('participant_id', '=', participantId)
    .orderBy('attempt', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row === undefined ? null : runRowToRecord(row);
}

export async function findActiveRunForParticipant(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<EvalRun | null> {
  const row = await executor
    .selectFrom('eval_runs')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('participant_id', '=', participantId)
    .where('status', 'in', ['pending', 'running'])
    .limit(1)
    .executeTakeFirst();
  return row === undefined ? null : runRowToRecord(row);
}

export async function countRunsForBench(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<number> {
  const row = await executor
    .selectFrom('eval_runs')
    .select((eb) => eb.fn.countAll<number | string>().as('count'))
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}

export async function countRunsForParticipant(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  participantId: string,
): Promise<number> {
  const row = await executor
    .selectFrom('eval_runs')
    .select((eb) => eb.fn.countAll<number | string>().as('count'))
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('participant_id', '=', participantId)
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}

export async function loadLastEventSeq(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<number> {
  const row = await executor
    .selectFrom('eval_events')
    .select((eb) => eb.fn.max<number | string>('seq').as('last_seq'))
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .executeTakeFirst();
  return Number(row?.last_seq ?? 0);
}

export async function loadBenchAggregate(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalBenchAggregate | null> {
  const benchRow = await executor
    .selectFrom('eval_benches')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('id', '=', benchId)
    .executeTakeFirst();
  if (benchRow === undefined) {
    return null;
  }
  const participants = await loadParticipants(executor, orgId, benchId);
  const runs = await loadRuns(executor, orgId, benchId);
  const lastEventSeq = await loadLastEventSeq(executor, orgId, benchId);
  const variantHashes = await loadVariantHashes(executor, orgId, participants);
  return {
    bench: benchRowToRecord(benchRow),
    participants,
    runs,
    lastEventSeq,
    variantHashes,
  };
}

async function loadVariantHashes(
  executor: OrgExecutor,
  orgId: string,
  participants: readonly EvalParticipant[],
): Promise<Record<string, string>> {
  const variantIds = participants.flatMap((participant) =>
    participant.target.kind === 'variant' ? [participant.target.variantId] : [],
  );
  if (variantIds.length === 0) {
    return {};
  }
  const rows = await executor
    .selectFrom('eval_variants')
    .select(['id', 'hash'])
    .where('org_id', '=', orgId)
    .where('id', 'in', variantIds)
    .execute();
  return Object.fromEntries(rows.map((row) => [row.id, row.hash] as const));
}

export async function loadRequiredBenchAggregate(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
): Promise<EvalBenchAggregate> {
  const aggregate = await loadBenchAggregate(executor, orgId, benchId);
  if (aggregate === null) {
    throw new EvalBenchNotFound(benchId);
  }
  return aggregate;
}

export async function recomputeBenchStatus(
  executor: OrgExecutor,
  orgId: string,
  bench: EvalBench,
  now: string,
): Promise<EvalBenchStatus> {
  const participants = await loadParticipants(executor, orgId, bench.id);
  const runs = await loadRuns(executor, orgId, bench.id);
  const status = deriveBenchStatus(participants, runs);
  const completedAt = status === 'completed' ? (bench.completedAt ?? now) : null;
  await executor
    .updateTable('eval_benches')
    .set({ status, completed_at: completedAt, updated_at: now })
    .where('org_id', '=', orgId)
    .where('id', '=', bench.id)
    .execute();
  return status;
}

export async function benchIdForRun(
  executor: OrgExecutor,
  orgId: string,
  runId: string,
): Promise<string | null> {
  const row = await executor
    .selectFrom('eval_runs')
    .select('bench_id')
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  return row?.bench_id ?? null;
}

export async function insertPendingEvalRun(
  executor: OrgExecutor,
  input: InsertPendingEvalRunInput,
): Promise<void> {
  await executor
    .insertInto('eval_runs')
    .values({
      org_id: input.orgId,
      id: input.id,
      bench_id: input.benchId,
      participant_id: input.participantId,
      attempt: input.attempt,
      status: input.status ?? 'pending',
      prompt: input.prompt,
      trial_id: input.trialId ?? null,
      case_id: input.caseId ?? null,
      repeat_index: input.repeatIndex ?? 1,
      started_at: null,
      ended_at: null,
      wall_time_ms: null,
      steps: 0,
      tool_calls: 0,
      tool_errors: 0,
      input_tokens: null,
      output_tokens: null,
      cache_read_tokens: null,
      cache_write_tokens: null,
      reasoning_tokens: null,
      cost_usd: null,
      cost_basis: 'unavailable',
      final_text: null,
      error_code: null,
      error_message: null,
      thread_id: null,
      thread_run_id: null,
      created_at: input.createdAt,
    })
    .execute();
}
