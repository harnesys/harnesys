import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  WorkflowOutcome,
  WorkflowRunError,
  WorkflowStopReason,
  WorkflowTerminalRunStatus,
} from '@harnesys/contracts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowRunSettlementHookPort } from '../../../domain/workflow/run/workflow-run-settlement-hook.port.ts';
import { WorkflowEventLogService } from './workflow-event-log.service.ts';

export interface SettleWorkflowRunInput {
  orgId: string;
  runId: string;
  status: WorkflowTerminalRunStatus;
  outcome: WorkflowOutcome;
  stopReason?: WorkflowStopReason | null;
  error?: WorkflowRunError | null;
  outputs?: unknown;
  verdict?: string | null;
  lease?: { owner: string; epoch: number };
}

@Injectable()
export class WorkflowRunSettlementService {
  private readonly logger: Logger;

  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly events: WorkflowEventLogService,
    private readonly hook: WorkflowRunSettlementHookPort,
    private readonly kicker: WorkflowRunKickPort,
    private readonly clock: WorkflowClockPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-settlement');
  }

  async settle(input: SettleWorkflowRunInput): Promise<WorkflowRunRecord> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    if (
      run.status === 'completed' ||
      run.status === 'failed' ||
      run.status === 'cancelled' ||
      run.status === 'timeout'
    ) {
      return run;
    }
    const now = new Date(this.clock.nowMs()).toISOString();
    const error = input.error ?? null;
    const patch = {
      status: input.status,
      outcome: input.outcome,
      stopReason: input.stopReason ?? null,
      errorCode: error?.code ?? null,
      error,
      waitingReason: null,
      ...(input.outputs === undefined ? {} : { outputs: input.outputs }),
      ...(input.verdict === undefined ? {} : { verdict: input.verdict }),
      settledAt: now,
    };
    const updated =
      input.lease === undefined
        ? await this.runs.update(input.orgId, run.id, patch)
        : await this.runs.updateLeased({
            orgId: input.orgId,
            runId: run.id,
            owner: input.lease.owner,
            epoch: input.lease.epoch,
            patch,
            now,
          });
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(run.id);
    }
    await this.events.record(
      updated.id,
      'run.settled',
      {
        status: input.status,
        outcome: input.outcome,
        stopReason: input.stopReason ?? null,
        errorCode: error?.code ?? null,
      },
      input.orgId,
    );
    if (error !== null) {
      await this.events.record(updated.id, 'run.error', { error }, input.orgId);
    }
    this.events.emitRun(updated, 'settled');
    try {
      await this.hook.onRunSettled({
        orgId: updated.orgId,
        runId: updated.id,
        workflowId: updated.definitionId,
        versionId: updated.versionId,
        status: input.status,
        outcome: input.outcome,
        verdict: updated.verdict,
        stopReason: updated.stopReason,
        errorCode: updated.errorCode,
        origin: updated.origin,
        ...(updated.originRef === undefined ? {} : { originRef: updated.originRef }),
        parentRunId: updated.parentRunId,
        parentStepPath: updated.parentStepPath,
        settledAt: now,
      });
    } catch (errorValue) {
      this.logger.warn(
        { runId: updated.id, error: errorValue instanceof Error ? errorValue.message : String(errorValue) },
        'workflow settlement hook failed',
      );
    }
    if (updated.parentRunId !== null) {
      this.kicker.kick(updated.orgId, updated.parentRunId);
    }
    return updated;
  }
}
