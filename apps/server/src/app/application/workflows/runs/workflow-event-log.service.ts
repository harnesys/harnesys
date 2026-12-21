import { Injectable } from '@harnesys/brix';
import type { WorkflowEventType } from '@harnesys/contracts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import { WorkflowEventRepositoryPort } from '../../../domain/workflow/run/workflow-event-repository.port.ts';
import type {
  WorkflowEventRecord,
  WorkflowHumanTaskRecord,
  WorkflowRunRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRuntimeEventsPort } from '../../../domain/workflow/run/workflow-runtime-events.port.ts';

@Injectable()
export class WorkflowEventLogService {
  private readonly runOrgIds = new Map<string, string>();

  constructor(
    private readonly events: WorkflowEventRepositoryPort,
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    private readonly clock: WorkflowClockPort,
  ) {}

  async record(
    runId: string,
    type: WorkflowEventType,
    payload: unknown,
    orgId?: string,
  ): Promise<WorkflowEventRecord> {
    const resolvedOrg = orgId ?? this.runOrgIds.get(runId);
    if (orgId !== undefined) {
      this.runOrgIds.set(runId, orgId);
    }
    return await this.events.append({
      runId,
      ...(resolvedOrg === undefined ? {} : { orgId: resolvedOrg }),
      type,
      payload,
      createdAt: new Date(this.clock.nowMs()).toISOString(),
    });
  }

  async recordAndEmitRun(
    run: WorkflowRunRecord,
    type: WorkflowEventType,
    payload: unknown,
    action: 'started' | 'updated' | 'settled',
  ): Promise<WorkflowEventRecord> {
    const event = await this.record(run.id, type, payload, run.orgId);
    this.emitRun(run, action);
    return event;
  }

  emitRun(
    run: WorkflowRunRecord,
    action: 'created' | 'started' | 'updated' | 'settled',
    humanTaskId?: string,
  ): void {
    this.runtimeEvents.emit({
      type: 'run',
      action,
      orgId: run.orgId,
      run,
      ...(humanTaskId === undefined ? {} : { humanTaskId }),
      at: new Date(this.clock.nowMs()).toISOString(),
    });
  }

  emitHuman(
    run: WorkflowRunRecord,
    task: WorkflowHumanTaskRecord,
    action: 'requested' | 'responded' | 'expired' | 'cancelled',
  ): void {
    this.runtimeEvents.emit({
      type: 'human',
      action,
      orgId: run.orgId,
      run,
      task,
      at: new Date(this.clock.nowMs()).toISOString(),
    });
  }
}
