import { Injectable } from '@harnesys/brix';
import { BoardWorkflowRunSettlementHandler } from '../../application/issues/board-workflow-run-settlement-handler.ts';
import { toWorkflowRunPublic } from '../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../domain/workflow/run/workflow-run-repository.port.ts';
import {
  type WorkflowRunSettledEvent,
  WorkflowRunSettlementHookPort,
} from '../../domain/workflow/run/workflow-run-settlement-hook.port.ts';

@Injectable()
export class WorkflowRunSettlementHookAdapter extends WorkflowRunSettlementHookPort {
  constructor(
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly workflowRuns: BoardWorkflowRunSettlementHandler,
  ) {
    super();
  }

  override async onRunSettled(event: WorkflowRunSettledEvent): Promise<void> {
    const record = await this.runs.find(event.orgId, event.runId);
    if (record === undefined) {
      return;
    }
    await this.workflowRuns.handleRunSettled({
      orgId: event.orgId,
      runId: event.runId,
      run: toWorkflowRunPublic(record),
    });
  }
}
