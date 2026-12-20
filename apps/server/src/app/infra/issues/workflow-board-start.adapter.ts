import { Injectable } from '@harnesys/brix';
import type { WorkflowRun } from '@harnesys/contracts';
import { ControlWorkflowRunUseCase } from '../../application/workflows/control/control-workflow-run.use-case.ts';
import { WorkflowRunLauncher } from '../../application/workflows/runs/workflow-run-launcher.ts';
import { WorkflowRunRepositoryPort } from '../../domain/workflow/run/workflow-run-repository.port.ts';
import { toWorkflowRunPublic } from '../../domain/workflow/run/workflow-run.ts';
import {
  type WorkflowBoardStartInput,
  type WorkflowBoardStartResult,
  WorkflowBoardStartPort,
} from '../../domain/issue/workflow-board.port.ts';

@Injectable()
export class WorkflowBoardStartAdapter extends WorkflowBoardStartPort {
  constructor(
    private readonly launcher: WorkflowRunLauncher,
    private readonly runs: WorkflowRunRepositoryPort,
    private readonly control: ControlWorkflowRunUseCase,
  ) {
    super();
  }

  async start(input: WorkflowBoardStartInput): Promise<WorkflowBoardStartResult> {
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

  async getRun(input: { orgId: string; runId: string }): Promise<WorkflowRun | null> {
    const record = await this.runs.find(input.orgId, input.runId);
    return record === undefined ? null : toWorkflowRunPublic(record);
  }

  override async findByIdempotencyKey(input: {
    orgId: string;
    idempotencyKey: string;
  }): Promise<WorkflowRun | null> {
    const record = await this.runs.findByIdempotencyKey(input.orgId, input.idempotencyKey);
    return record === undefined ? null : toWorkflowRunPublic(record);
  }

  override async cancel(input: {
    orgId: string;
    runId: string;
    reason: string;
  }): Promise<void> {
    await this.control.execute({
      orgId: input.orgId,
      runId: input.runId,
      body: {
        action: 'cancel',
        reason: input.reason.trim().slice(0, 500) || 'cancelled',
      },
    });
  }
}
