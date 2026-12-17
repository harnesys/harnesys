import { sql } from 'kysely';
import type {
  EvalEventFrame,
  EvalRunStats,
  EvalStreamEvent,
} from '../../domain/eval/eval-events.ts';
import { emptyEvalRunStats } from '../../domain/eval/eval-stats.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';

export interface SyntheticEventRun {
  id: string;
  participantId: string;
  trialId: string | null;
  caseId: string | null;
  repeatIndex: number | null;
  stats: EvalRunStats;
}

export interface SyntheticEventInput {
  run: SyntheticEventRun;
  event: EvalStreamEvent;
  at: string;
  stats?: EvalRunStats;
}

export async function appendEventWithinTx(
  executor: OrgExecutor,
  orgId: string,
  benchId: string,
  input: SyntheticEventInput,
): Promise<EvalEventFrame> {
  const updated = await executor
    .updateTable('eval_benches')
    .set({ next_event_seq: sql<number>`next_event_seq + 1` })
    .where('org_id', '=', orgId)
    .where('id', '=', benchId)
    .returning('next_event_seq')
    .executeTakeFirst();
  if (updated === undefined) {
    throw new Error(`eval bench ${benchId} missing while appending event`);
  }
  const seq = updated.next_event_seq;
  const trialId = input.run.trialId ?? null;
  const caseId = input.run.caseId ?? null;
  const repeatIndex = input.run.repeatIndex ?? null;
  const runStats = input.stats ?? input.run.stats ?? emptyEvalRunStats();
  await executor
    .insertInto('eval_events')
    .values({
      org_id: orgId,
      bench_id: benchId,
      seq,
      run_id: input.run.id,
      participant_id: input.run.participantId,
      type: input.event.type,
      at: input.at,
      trial_id: trialId,
      case_id: caseId,
      repeat_index: repeatIndex,
      payload_json: JSON.stringify(input.event),
      stats_json: JSON.stringify(runStats),
    })
    .execute();
  return {
    seq,
    benchId,
    participantId: input.run.participantId,
    runId: input.run.id,
    ...(trialId === null ? {} : { trialId }),
    ...(caseId === null ? {} : { caseId }),
    ...(repeatIndex === null ? {} : { repeatIndex }),
    at: input.at,
    event: input.event,
    runStats,
  };
}
