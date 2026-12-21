import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type {
  WorkflowHumanRequestedPayload,
  WorkflowHumanRespondedPayload,
  WorkflowRunErrorCode,
  WorkflowRunSettledPayload,
  WorkflowRunStartedPayload,
  WorkflowTerminalRunStatus,
} from '@harnesys/contracts';
import {
  WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED,
  WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED,
  WORKFLOW_PLATFORM_EVENT_RUN_SETTLED,
  WORKFLOW_PLATFORM_EVENT_RUN_STARTED,
  workflowOutcomeOfRunStatus,
} from '@harnesys/contracts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import {
  type WorkflowRuntimeEvent,
  WorkflowRuntimeEventsPort,
} from '../../domain/workflow/run/workflow-runtime-events.port.ts';

/** Publishes platform:workflows:* events on the host EventBus. */
@Injectable()
export class WorkflowEventsBridge implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribe: (() => void) | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    private readonly bus: EventBusPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-events-bridge');
  }

  onModuleInit(): void {
    this.unsubscribe = this.runtimeEvents.subscribe((event) => this.publish(event));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  publish(event: WorkflowRuntimeEvent): void {
    try {
      this.publishInner(event);
    } catch (error) {
      this.logger.warn(
        { orgId: event.orgId, error: error instanceof Error ? error.message : String(error) },
        'workflow event bridge failed',
      );
    }
  }

  private publishInner(event: WorkflowRuntimeEvent): void {
    if (event.type === 'run') {
      this.publishRunEvent(event);
      return;
    }
    this.publishHumanEvent(event);
  }

  private publishRunEvent(event: Extract<WorkflowRuntimeEvent, { type: 'run' }>): void {
    if (event.action === 'started') {
      this.publishRunStarted(event);
    }
    if (event.action === 'settled') {
      this.publishRunSettled(event);
    }
  }

  private publishRunStarted(event: Extract<WorkflowRuntimeEvent, { type: 'run' }>): void {
    const payload: WorkflowRunStartedPayload & { orgId: string } = {
      orgId: event.orgId,
      runId: event.run.id,
      workflowId: event.run.definitionId,
      versionId: event.run.versionId,
      ...(event.run.definitionName === undefined ? {} : { workflowName: event.run.definitionName }),
      origin: event.run.origin,
      startedAt: event.run.startedAt ?? event.at,
    };
    this.bus.publish(event.orgId, WORKFLOW_PLATFORM_EVENT_RUN_STARTED, payload);
  }

  private publishRunSettled(event: Extract<WorkflowRuntimeEvent, { type: 'run' }>): void {
    const status = terminalStatusOf(event.run.status);
    const outcome = event.run.outcome ?? workflowOutcomeOfRunStatus(status) ?? 'failed';
    const payload: WorkflowRunSettledPayload & { orgId: string } = {
      orgId: event.orgId,
      runId: event.run.id,
      workflowId: event.run.definitionId,
      versionId: event.run.versionId,
      status,
      outcome,
      verdict: event.run.verdict,
      stopReason: event.run.stopReason,
      errorCode: event.run.errorCode as WorkflowRunErrorCode | null,
      parentRunId: event.run.parentRunId,
      parentStepPath: event.run.parentStepPath,
      settledAt: event.run.settledAt ?? event.at,
    };
    this.bus.publish(event.orgId, WORKFLOW_PLATFORM_EVENT_RUN_SETTLED, payload);
  }

  private publishHumanEvent(event: Extract<WorkflowRuntimeEvent, { type: 'human' }>): void {
    if (event.action === 'requested') {
      const payload: WorkflowHumanRequestedPayload & { orgId: string } = {
        orgId: event.orgId,
        runId: event.run.id,
        workflowId: event.run.definitionId,
        taskId: event.task.id,
        stepId: event.task.stepId,
        ...(typeof event.task.pathKey === 'string' ? { pathKey: event.task.pathKey } : {}),
        kind: event.task.kind,
        deadlineAt: event.task.deadlineAt ?? null,
        createdAt: event.task.createdAt,
      };
      this.bus.publish(event.orgId, WORKFLOW_PLATFORM_EVENT_HUMAN_REQUESTED, payload);
      return;
    }
    if (event.action === 'responded') {
      const payload: WorkflowHumanRespondedPayload & { orgId: string } = {
        orgId: event.orgId,
        runId: event.run.id,
        workflowId: event.run.definitionId,
        taskId: event.task.id,
        kind: event.task.kind,
        actorId: event.task.respondedBy?.id ?? null,
        answeredAt: event.task.answeredAt ?? event.at,
      };
      this.bus.publish(event.orgId, WORKFLOW_PLATFORM_EVENT_HUMAN_RESPONDED, payload);
    }
  }
}

function terminalStatusOf(status: string): WorkflowTerminalRunStatus {
  if (
    status === 'completed' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'timeout'
  ) {
    return status;
  }
  return 'failed';
}
