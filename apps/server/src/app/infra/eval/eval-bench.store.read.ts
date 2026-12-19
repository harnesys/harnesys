import { EvalStreamEventSchema } from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import type { EvalBenchAggregate, EvalBenchSummaryRecord } from '../../domain/eval/eval-bench.ts';
import type { AppendEvalEventInput, EvalEventFrame } from '../../domain/eval/eval-events.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { appendEventWithinTx } from './eval-bench.store.events.ts';
import { benchRowToSummary, eventRowToFrame } from './eval-bench.store.mapping.ts';
import { type EvalStoreDeps, loadBenchAggregate } from './eval-bench.store.queries.ts';

export async function listEvalBenches(
  deps: EvalStoreDeps,
  orgId: string,
  options?: { includeArchived?: boolean },
): Promise<EvalBenchSummaryRecord[]> {
  const session = await deps.provider.openOrg(orgId);
  const executor = readExecutorFor(orgId, session);
  let query = executor.selectFrom('eval_benches').selectAll().where('org_id', '=', orgId);
  if (options?.includeArchived !== true) {
    query = query.where('archived_at', 'is', null);
  }
  const benchRows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
  if (benchRows.length === 0) {
    return [];
  }
  const counts = await executor
    .selectFrom('eval_participants')
    .select('bench_id')
    .select((eb) => eb.fn.countAll<number | string>().as('count'))
    .where('org_id', '=', orgId)
    .groupBy('bench_id')
    .execute();
  const countByBench = new Map(counts.map((row) => [row.bench_id, Number(row.count)] as const));
  return benchRows.map((row) => benchRowToSummary(row, countByBench.get(row.id) ?? 0));
}

export async function getEvalBenchAggregate(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
): Promise<EvalBenchAggregate | null> {
  const session = await deps.provider.openOrg(orgId);
  return await loadBenchAggregate(readExecutorFor(orgId, session), orgId, benchId);
}

export async function appendEvalEvent(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  input: AppendEvalEventInput,
): Promise<EvalEventFrame> {
  const parsed = EvalStreamEventSchema.safeParse(input.event);
  if (!parsed.success) {
    throw new EvalValidation('invalid_event_payload', { issues: parsed.error.issues });
  }
  const event = parsed.data;
  return await deps.transactions.runInTransaction(
    orgId,
    async () => {
      await deps.provider.openOrg(orgId);
      const executor = writeExecutorFor(orgId);
      const runRow =
        input.trialId === undefined || input.caseId === undefined || input.repeatIndex === undefined
          ? await executor
              .selectFrom('eval_runs')
              .select(['trial_id', 'case_id', 'repeat_index'])
              .where('org_id', '=', orgId)
              .where('id', '=', input.runId)
              .executeTakeFirst()
          : undefined;
      return await appendEventWithinTx(executor, orgId, benchId, {
        run: {
          id: input.runId,
          participantId: input.participantId,
          trialId: input.trialId ?? runRow?.trial_id ?? null,
          caseId: input.caseId ?? runRow?.case_id ?? null,
          repeatIndex: input.repeatIndex ?? runRow?.repeat_index ?? null,
          stats: input.runStats,
        },
        event,
        at: input.at,
        stats: input.runStats,
      });
    },
    'eval append event',
  );
}

export async function listEvalEventsAfter(
  deps: EvalStoreDeps,
  orgId: string,
  benchId: string,
  afterSeq: number,
  limit: number,
): Promise<EvalEventFrame[]> {
  if (!Number.isFinite(limit) || limit <= 0) {
    return [];
  }
  const session = await deps.provider.openOrg(orgId);
  const executor = readExecutorFor(orgId, session);
  const rows = await executor
    .selectFrom('eval_events')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('bench_id', '=', benchId)
    .where('seq', '>', afterSeq)
    .orderBy('seq', 'asc')
    .limit(Math.floor(limit))
    .execute();
  return rows.map((row) => eventRowToFrame(row));
}
