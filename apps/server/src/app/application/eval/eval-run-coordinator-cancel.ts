import type { Logger } from '@harnesys/brix';
import type { EvalRun } from '../../domain/eval/eval-bench.ts';
import type { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { EvalCancelReason } from '../../domain/eval/eval-runner.port.ts';
import { buildRunIntentSettlement, intentPlan } from './eval-run-coordinator.helpers.ts';

export interface CancelStaleEvalRunInput {
  repository: EvalRepositoryPort;
  hub: EvalEventHubPort;
  log: Logger;
  orgId: string;
  run: EvalRun;
  reason: EvalCancelReason;
}

export async function cancelStaleEvalRun(input: CancelStaleEvalRunInput): Promise<void> {
  const { repository, hub, log, orgId, run, reason } = input;
  const endedAt = new Date().toISOString();
  const settlement = buildRunIntentSettlement(run, reason, endedAt);
  const settled = await repository.settleRun(orgId, run.id, settlement);
  if (settled === null) {
    return;
  }
  const plan = intentPlan(reason);
  const frame = await repository.appendEvent(orgId, run.benchId, {
    runId: run.id,
    participantId: run.participantId,
    at: endedAt,
    event: plan.event,
    runStats: settlement.stats,
    ...(run.trialId === null ? {} : { trialId: run.trialId }),
    ...(run.caseId === null ? {} : { caseId: run.caseId }),
    repeatIndex: run.repeatIndex,
  });
  try {
    hub.publish(orgId, run.benchId, frame);
  } catch (error) {
    log.warn(
      {
        orgId,
        benchId: run.benchId,
        runId: run.id,
        error: error instanceof Error ? error.message : String(error),
      },
      'eval synthetic cancel event publish failed',
    );
  }
}
