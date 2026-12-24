import type { WorkflowRunRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { isTerminalRun } from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunRepositoryPort } from '../../../domain/workflow/run/workflow-run-repository.port.ts';

export class WorkflowLeaseLostError extends Error {
  constructor(runId: string) {
    super(`workflow run lease lost: ${runId}`);
    this.name = 'WorkflowLeaseLostError';
  }
}

export async function requireActiveLease(input: {
  runs: WorkflowRunRepositoryPort;
  run: WorkflowRunRecord;
  lease: { owner: string; epoch: number } | undefined;
}): Promise<WorkflowRunRecord> {
  if (input.lease === undefined) {
    return input.run;
  }
  const current = await input.runs.find(input.run.orgId, input.run.id);
  if (
    current === undefined ||
    isTerminalRun(current) ||
    current.leaseOwner !== input.lease.owner ||
    current.leaseEpoch !== input.lease.epoch
  ) {
    throw new WorkflowLeaseLostError(input.run.id);
  }
  return current;
}
