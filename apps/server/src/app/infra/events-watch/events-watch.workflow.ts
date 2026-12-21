import {
  Inject,
  Injectable,
  Logger,
  type ModuleDestroyHook,
  type ModuleInitHook,
} from '@harnesys/brix';
import type {
  EventsWatchWorkflowRunsFrame,
  EventsWatchWorkflowsFrame,
} from '@harnesys/studio-shared';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';
import type { WorkflowDefinitionEvent } from '../../domain/workflow/definition/workflow-definition-events.port.ts';
import { WorkflowDefinitionEventsPort } from '../../domain/workflow/definition/workflow-definition-events.port.ts';
import { toWorkflowRunPublic } from '../../domain/workflow/run/workflow-run.ts';
import {
  type WorkflowRuntimeEvent,
  WorkflowRuntimeEventsPort,
} from '../../domain/workflow/run/workflow-runtime-events.port.ts';

export const WORKFLOW_RUNS_WATCH_TOPIC = 'workflow-runs';
export const WORKFLOWS_WATCH_TOPIC = 'workflows';

type WorkflowRunsFrameType = EventsWatchWorkflowRunsFrame extends { type: infer Type }
  ? Type
  : never;

/** Publishes workflow-runs and workflow definition watch frames through EventsWatchHub. */
@Injectable()
export class WorkflowWatchPublisher implements ModuleInitHook, ModuleDestroyHook {
  private unsubscribeRuntime: (() => void) | null = null;
  private unsubscribeDefinitions: (() => void) | null = null;
  private readonly logger: Logger;

  constructor(
    private readonly hub: EventsWatchHubPort,
    private readonly runtimeEvents: WorkflowRuntimeEventsPort,
    private readonly definitionEvents: WorkflowDefinitionEventsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('workflow-watch');
  }

  onModuleInit(): void {
    this.unsubscribeRuntime = this.runtimeEvents.subscribe((event) => this.publish(event));
    this.unsubscribeDefinitions = this.definitionEvents.subscribe((event) =>
      this.publishDefinition(event),
    );
  }

  onModuleDestroy(): void {
    this.unsubscribeRuntime?.();
    this.unsubscribeRuntime = null;
    this.unsubscribeDefinitions?.();
    this.unsubscribeDefinitions = null;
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

  publishDefinition(event: WorkflowDefinitionEvent): void {
    try {
      const frame = definitionFrameOf(event);
      this.hub.publish(event.orgId, WORKFLOWS_WATCH_TOPIC, frame);
    } catch (error) {
      this.logger.warn(
        { orgId: event.orgId, error: error instanceof Error ? error.message : String(error) },
        'workflow definition watch frame publish failed',
      );
    }
  }
}

function definitionFrameOf(event: WorkflowDefinitionEvent): EventsWatchWorkflowsFrame {
  if (event.type === 'template') {
    return {
      orgId: event.orgId,
      kind: 'template',
      action: event.action,
      templateId: event.templateId,
      ...(event.template === undefined ? {} : { template: event.template }),
      updatedAt: event.at,
    };
  }
  return {
    orgId: event.orgId,
    kind: 'definition',
    action: event.action,
    workflowId: event.workflowId,
    ...(event.definition === undefined ? {} : { definition: event.definition }),
    ...(event.version === undefined ? {} : { version: event.version }),
    ...(event.versions === undefined ? {} : { versions: event.versions }),
    ...(event.versionId === undefined ? {} : { versionId: event.versionId }),
    updatedAt: event.at,
  };
}

function frameOf(event: WorkflowRuntimeEvent): EventsWatchWorkflowRunsFrame {
  const run = toWorkflowRunPublic(event.run);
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
      run,
      humanTask: event.task,
      humanAction: event.action,
      updatedAt: event.at,
    };
  }
  return {
    orgId: event.orgId,
    type: runFrameTypeOf(event.action),
    runId: event.run.id,
    workflowId: event.run.definitionId,
    ...(event.run.definitionName === undefined ? {} : { workflowName: event.run.definitionName }),
    ...(event.run.versionNumber === undefined ? {} : { versionNumber: event.run.versionNumber }),
    status: event.run.status,
    outcome: event.run.outcome,
    ...(event.humanTaskId === undefined ? {} : { humanTaskId: event.humanTaskId }),
    run,
    updatedAt: event.at,
  };
}

function runFrameTypeOf(
  action: 'created' | 'started' | 'updated' | 'settled',
): WorkflowRunsFrameType {
  if (action === 'created') {
    return 'created';
  }
  if (action === 'settled') {
    return 'settled';
  }
  return 'updated';
}
