import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type { EventsWatchWorkflowRunsFrame } from '@harnesys/studio-shared';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import {
  type WorkflowRuntimeEvent,
  WorkflowRuntimeEventsPort,
} from '../../domain/workflow/run/workflow-runtime-events.port.ts';

export const WORKFLOW_RUNS_WATCH_TOPIC = 'workflow-runs';

/** Publishes workflow-runs watch frames through EventsWatchHub (reconnect is rebuilt from BFF state). */
@Injectable()
export class WorkflowWatchPublisher implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribe: (() => void) | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-watch');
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
      const frame = frameOf(event);
      this.hub.publish(event.orgId, WORKFLOW_RUNS_WATCH_TOPIC, frame);
    } catch (error) {
      this.logger.warn(
        { orgId: event.orgId, error: error instanceof Error ? error.message : String(error) },
        'workflow watch frame publish failed',
      );
    }
  }
}

function frameOf(event: WorkflowRuntimeEvent): EventsWatchWorkflowRunsFrame {
  if (event.type === 'human') {
    return {
      orgId: event.orgId,
      type: 'updated',
      runId: event.run.id,
      workflowId: event.run.definitionId,
      ...(event.run.definitionName === undefined ? {} : { workflowName: event.run.definitionName }),
      ...(event.run.versionNumber === undefined ? {} : { versionNumber: event.run.versionNumber }),
      status: event.run.status,
      outcome: event.run.outcome,
      humanTaskId: event.task.id,
      updatedAt: event.at,
    };
  }
  const type: EventsWatchWorkflowRunsFrame['type'] =
    event.action === 'created' ? 'created' : event.action === 'settled' ? 'settled' : 'updated';
  return {
    orgId: event.orgId,
    type,
    runId: event.run.id,
    workflowId: event.run.definitionId,
    ...(event.run.definitionName === undefined ? {} : { workflowName: event.run.definitionName }),
    ...(event.run.versionNumber === undefined ? {} : { versionNumber: event.run.versionNumber }),
    status: event.run.status,
    outcome: event.run.outcome,
    ...(event.humanTaskId === undefined ? {} : { humanTaskId: event.humanTaskId }),
    updatedAt: event.at,
  };
}
