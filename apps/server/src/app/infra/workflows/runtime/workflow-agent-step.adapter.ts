import { Injectable } from '@harnesys/brix';
import type { WorkflowJsonSchema } from '@harnesys/contracts';
import {
  type WorkflowAgentStepCancelInput,
  type WorkflowAgentStepInspectInput,
  WorkflowAgentStepPort,
  type WorkflowAgentStepStartOutcome,
  type WorkflowAgentStepStartRequest,
  type WorkflowAgentStepState,
} from '../../../domain/workflow/run/workflow-agent-step.port.ts';
import {
  type WorkflowAgentStepStartRequest as RtStartRequest,
  WorkflowAgentStepRunner,
} from '../agent-step-runner.ts';

function outputSchemaRecord(
  schema: WorkflowJsonSchema | undefined,
): Record<string, unknown> | undefined {
  if (schema === undefined || typeof schema === 'boolean') {
    return undefined;
  }
  return schema;
}

function rtRequest(request: WorkflowAgentStepStartRequest): RtStartRequest {
  const outputSchema = outputSchemaRecord(request.outputSchema);
  return {
    orgId: request.orgId,
    workflowRunId: request.workflowRunId,
    stepPathKey: request.stepPathKey,
    attempt: request.attempt,
    agentId: request.agentId,
    prompt: request.prompt,
    ...(outputSchema === undefined ? {} : { outputSchema }),
    ...(request.modeId === undefined ? {} : { modeId: request.modeId }),
    ...(request.skills === undefined ? {} : { skills: request.skills }),
    ...(request.workspaceRef === undefined ? {} : { workspaceRef: request.workspaceRef }),
    ...(request.capabilities === undefined ? {} : { capabilities: request.capabilities }),
    ...(request.permissions === undefined ? {} : { permissions: request.permissions }),
    ...(request.startedByUserId === undefined ? {} : { startedByUserId: request.startedByUserId }),
    ...(request.clientEventId === undefined ? {} : { clientEventId: request.clientEventId }),
  };
}

/** Adapts RT's WorkflowAgentStepRunner (root-run in hidden workflow thread) to the runtime port. */
@Injectable()
export class WorkflowAgentStepAdapter extends WorkflowAgentStepPort {
  constructor(private readonly runner: WorkflowAgentStepRunner) {
    super();
  }

  override async start(
    request: WorkflowAgentStepStartRequest,
  ): Promise<WorkflowAgentStepStartOutcome> {
    return await this.runner.start(rtRequest(request));
  }

  override async inspect(input: WorkflowAgentStepInspectInput): Promise<WorkflowAgentStepState> {
    const schema = outputSchemaRecord(input.outputSchema);
    const state = await this.runner.inspect({
      orgId: input.orgId,
      runId: input.runId,
      ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
      ...(schema === undefined ? {} : { outputSchema: schema }),
    });
    return state as WorkflowAgentStepState;
  }

  override async cancel(input: WorkflowAgentStepCancelInput): Promise<boolean> {
    return await this.runner.cancel({
      orgId: input.orgId,
      threadId: input.threadId,
      runId: input.runId,
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    });
  }
}
