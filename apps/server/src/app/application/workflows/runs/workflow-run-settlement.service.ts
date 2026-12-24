import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  isTerminalWorkflowRunStatus,
  type WorkflowOutcome,
  type WorkflowRunError,
  type WorkflowStopReason,
  type WorkflowTerminalRunStatus,
} from '@harnesys/contracts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowRunNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type {
  WorkflowRunPatch,
  WorkflowRunRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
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
    if (isTerminalWorkflowRunStatus(run.status)) {
      return run;
    }
    if (input.lease !== undefined && run.status === 'paused') {
      return run;
    }
    const now = new Date(this.clock.nowMs()).toISOString();
    const error = input.error ?? null;
    const patch: WorkflowRunPatch = {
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
    const updated = await this.applySettlement(input, run, patch, now);
    if (updated === undefined) {
      const current = await this.runs.find(input.orgId, input.runId);
      if (current === undefined) {
        throw new WorkflowRunNotFoundException(input.runId);
      }
      return current;
    }
    await this.recordSettledEvents(input, updated, error);
    this.events.emitRun(updated, 'settled');
    await this.notifySettledHook(input, updated, now);
    if (updated.parentRunId !== null) {
      this.kicker.kick(updated.orgId, updated.parentRunId);
    }
    return updated;
  }

  private async applySettlement(
    input: SettleWorkflowRunInput,
    run: WorkflowRunRecord,
    patch: WorkflowRunPatch,
    now: string,
  ): Promise<WorkflowRunRecord | undefined> {
    const updated = await this.updateRun(input, run, patch, now);
    if (updated !== undefined) {
      return updated;
    }
    if (input.lease !== undefined) {
      const current = await this.runs.find(input.orgId, input.runId);
      if (
        current !== undefined &&
        (current.status === 'paused' || isTerminalWorkflowRunStatus(current.status))
      ) {
        return undefined;
      }
    }
    throw new WorkflowRunNotFoundException(run.id);
  }

  private async updateRun(
    input: SettleWorkflowRunInput,
    run: WorkflowRunRecord,
    patch: WorkflowRunPatch,
    now: string,
  ): Promise<WorkflowRunRecord | undefined> {
    if (input.lease === undefined) {
      return await this.runs.update(input.orgId, run.id, patch);
    }
    return await this.runs.updateLeased({
      orgId: input.orgId,
      runId: run.id,
      owner: input.lease.owner,
      epoch: input.lease.epoch,
      patch,
      now,
    });
  }

  private async recordSettledEvents(
    input: SettleWorkflowRunInput,
    updated: WorkflowRunRecord,
    error: WorkflowRunError | null,
  ): Promise<void> {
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
  }

  private async notifySettledHook(
    input: SettleWorkflowRunInput,
    updated: WorkflowRunRecord,
    now: string,
  ): Promise<void> {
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
        {
          runId: updated.id,
          error: errorValue instanceof Error ? errorValue.message : String(errorValue),
        },
        'workflow settlement hook failed',
      );
    }
  }
}
