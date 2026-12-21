import { Injectable } from '@harnesys/brix';
import { WorkflowRunCanceller } from '../../../application/workflows/control/workflow-run-canceller.ts';
import { WorkflowRunLauncher } from '../../../application/workflows/runs/workflow-run-launcher.ts';
import type {
  WorkflowBoardStartInput,
  WorkflowBoardStartResult,
} from '../../../domain/issue/workflow-board.port.ts';
import { WorkflowBoardStartPort } from '../../../domain/issue/workflow-board.port.ts';
import { toWorkflowRunPublic } from '../../../domain/workflow/run/workflow-run.ts';
import { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

/**
 * SR-RUN implementation of the IS board/card workflow start port. INT replaces
 * IssueInfraModule's UnconfiguredWorkflowBoardStartAdapter with this adapter.
 */
@Injectable()
export class WorkflowBoardStartAdapter extends WorkflowBoardStartPort {
  constructor(
    private readonly launcher: WorkflowRunLauncher,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly canceller: WorkflowRunCanceller,
  ) {
    super();
  }

  override async start(input: WorkflowBoardStartInput): Promise<WorkflowBoardStartResult> {
    const record = await this.launcher.launch({
      orgId: input.orgId,
      workflowId: input.workflowId,
      versionId: input.workflowVersionId,
      inputs: input.inputs,
      origin: input.origin,
      originRef: input.originRef,
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
      ...(input.budget === undefined ? {} : { budget: input.budget }),
      ...(input.confirm === undefined ? {} : { confirm: input.confirm }),
      initiator: input.initiator,
    });
    return { run: toWorkflowRunPublic(record) };
  }

  override async getRun(input: { orgId: string; runId: string }) {
    const record = await this.runs.find(input.orgId, input.runId);
    return record === undefined ? null : toWorkflowRunPublic(record);
  }

  override async findByIdempotencyKey(input: { orgId: string; idempotencyKey: string }) {
    const record = await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
    return record === undefined ? null : toWorkflowRunPublic(record);
  }

  override async cancel(input: { orgId: string; runId: string; reason: string }): Promise<void> {
    await this.canceller.cancelRun({
      orgId: input.orgId,
      runId: input.runId,
      stopReason: 'user-cancel',
      reason: input.reason,
    });
  }
}
