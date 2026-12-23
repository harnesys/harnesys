import type {
  WorkflowHttpRequestInput,
  WorkflowHttpRunOutcome,
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../../../domain/workflow/run/workflow-integration.port.ts';
import {
  WorkflowHttpExecutorPort,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';

export class FakeHttpExecutor extends WorkflowHttpExecutorPort {
  requests: WorkflowHttpRequestInput[] = [];
  onExecute:
    | ((
        input: WorkflowHttpRequestInput,
      ) => WorkflowHttpRunOutcome | Promise<WorkflowHttpRunOutcome>)
    | null = null;

  override async execute(input: WorkflowHttpRequestInput): Promise<WorkflowHttpRunOutcome> {
    this.requests.push(input);
    if (this.onExecute !== null) {
      return await this.onExecute(input);
    }
    return {
      status: 'ok',
      statusCode: 200,
      ok: true,
      headers: { 'content-type': 'application/json' },
      body: { ok: true },
      durationMs: 1,
    };
  }
}

export class FakeToolExecutor extends WorkflowToolExecutorPort {
  requests: WorkflowToolCallRequest[] = [];
  onExecute:
    | ((
        input: WorkflowToolCallRequest,
      ) => WorkflowToolCallOutcome | Promise<WorkflowToolCallOutcome>)
    | null = null;

  override async execute(input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome> {
    this.requests.push(input);
    if (this.onExecute !== null) {
      return await this.onExecute(input);
    }
    return { status: 'ok', output: { ok: true } };
  }
}
