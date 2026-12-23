import { Injectable } from '@harnesys/brix';
import type { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import {
  type WorkflowToolCallOutcome,
  type WorkflowToolCallRequest,
  WorkflowToolExecutorPort,
} from '../../../domain/workflow/run/workflow-integration.port.ts';

@Injectable()
export class LocalWorkflowToolExecutor extends WorkflowToolExecutorPort {
  constructor(private readonly executor: LocalExecutorPort) {
    super();
  }

  override async execute(input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome> {
    return await this.executor.invokeTool(input);
  }
}
