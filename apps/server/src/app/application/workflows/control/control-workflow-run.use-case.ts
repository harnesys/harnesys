import { Injectable } from '@harnesys/brix';
import type { ControlWorkflowRunBody, WorkflowRun } from '@harnesys/contracts';
import type { Principal } from '../../../domain/identity/principal.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import {
  WorkflowRunIllegalStateException,
  WorkflowRunNotFoundException,
} from '../../../domain/workflow/run/workflow-run.errors.ts';
import {
  isTerminalRun,
  toWorkflowRunPublic,
  type WorkflowRunRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunKickPort } from '../../../domain/workflow/run/workflow-run-kick.port.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';
import { WorkflowActorResolver } from '../runs/workflow-actor.resolver.ts';
import { WorkflowAuditService } from '../runs/workflow-audit.service.ts';
import { WorkflowEventLogService } from '../runs/workflow-event-log.service.ts';
import { WorkflowRunCanceller } from './workflow-run-canceller.ts';

@Injectable()
export class ControlWorkflowRunUseCase {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly canceller: WorkflowRunCanceller,
    private readonly events: WorkflowEventLogService,
    private readonly kicker: WorkflowRunKickPort,
    private readonly actors: WorkflowActorResolver,
    private readonly audit: WorkflowAuditService,
    clock: WorkflowClockPort,
  ) {
    void clock;
  }

  async execute(input: {
    orgId: string;
    runId: string;
    body: ControlWorkflowRunBody;
    principal?: Principal;
  }): Promise<{ run: WorkflowRun }> {
    const run = await this.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      throw new WorkflowRunNotFoundException(input.runId);
    }
    const actor =
      input.principal?.kind === 'user'
        ? await this.actors.refOfUser(input.orgId, input.principal.userId)
        : null;
    let result = run;
    switch (input.body.action) {
      case 'pause':
        result = await this.pause(run, input.body.reason);
        break;
      case 'resume':
        result = await this.resume(run, input.body.reason);
        break;
      case 'stop':
        this.assertNotTerminal(run, 'stop');
        result = await this.canceller.cancelRun({
          orgId: input.orgId,
          runId: run.id,
          stopReason: 'user-stop',
          ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
        });
        break;
      case 'cancel':
        this.assertNotTerminal(run, 'cancel');
        result = await this.canceller.cancelRun({
          orgId: input.orgId,
          runId: run.id,
          stopReason: 'user-cancel',
          ...(input.body.reason === undefined ? {} : { reason: input.body.reason }),
        });
        break;
      case 'soft-stop':
        result = await this.softStop(run, input.body.reason);
        break;
    }
    await this.audit.record({
      orgId: input.orgId,
      actor,
      action: `workflow.run.${input.body.action}`,
      resource: `workflow_run:${run.id}`,
      result: 'ok',
    });
    return { run: toWorkflowRunPublic(result) };
  }

  private assertNotTerminal(run: WorkflowRunRecord, action: string): void {
    if (isTerminalRun(run)) {
      throw new WorkflowRunIllegalStateException(
        `cannot ${action} workflow run in terminal status ${run.status}`,
        { runId: run.id, status: run.status },
      );
    }
  }

  private async pause(run: WorkflowRunRecord, reason?: string) {
    if (isTerminalRun(run)) {
      throw new WorkflowRunIllegalStateException(
        `cannot pause workflow run in terminal status ${run.status}`,
        { runId: run.id, status: run.status },
      );
    }
    if (run.status === 'paused') {
      return run;
    }
    const updated = await this.runs.update(run.orgId, run.id, {
      status: 'paused',
      // Preserve waitingReason: a paused waiting run still shows why it was waiting.
    });
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(run.id);
    }
    await this.events.record(run.id, 'run.paused', {
      ...(reason === undefined ? {} : { reason }),
    });
    this.events.emitRun(updated, 'updated');
    return updated;
  }

  private async resume(run: WorkflowRunRecord, reason?: string) {
    if (run.status !== 'paused') {
      if (isTerminalRun(run)) {
        throw new WorkflowRunIllegalStateException(
          `cannot resume workflow run in terminal status ${run.status}`,
          { runId: run.id, status: run.status },
        );
      }
      return run;
    }
    const updated = await this.runs.update(run.orgId, run.id, {
      status: 'queued',
      // Preserve waitingReason so a resumed waiting run keeps its reason and
      // the first post-resume tick restores/continues the same wait.
    });
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(run.id);
    }
    await this.events.record(run.id, 'run.resumed', {
      ...(reason === undefined ? {} : { reason }),
    });
    this.events.emitRun(updated, 'updated');
    this.kicker.kick(updated.orgId, updated.id);
    return updated;
  }

  private async softStop(run: WorkflowRunRecord, reason?: string) {
    if (isTerminalRun(run)) {
      throw new WorkflowRunIllegalStateException(
        `cannot soft-stop workflow run in terminal status ${run.status}`,
        { runId: run.id, status: run.status },
      );
    }
    if (run.status !== 'running') {
      return await this.canceller.cancelRun({
        orgId: run.orgId,
        runId: run.id,
        stopReason: 'user-stop',
        reason: reason ?? 'workflow run soft-stopped',
      });
    }
    if (run.stopReason === 'user-stop') {
      return run;
    }
    const updated = await this.runs.update(run.orgId, run.id, {
      stopReason: 'user-stop',
      waitingReason: 'soft-stop',
    });
    if (updated === undefined) {
      throw new WorkflowRunNotFoundException(run.id);
    }
    await this.events.record(run.id, 'run.status', {
      softStop: true,
      ...(reason === undefined ? {} : { reason }),
    });
    this.events.emitRun(updated, 'updated');
    this.kicker.kick(updated.orgId, updated.id);
    return updated;
  }
}
