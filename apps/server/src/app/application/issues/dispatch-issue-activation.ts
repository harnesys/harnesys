import type {
  DispatchIssueExecutionInput,
  DispatchIssueExecutionResult,
} from './dispatch-issue-execution.ts';

export async function activateFiredRun(
  input: DispatchIssueExecutionInput,
  reservedId: string,
  runId: string,
): Promise<DispatchIssueExecutionResult | null> {
  const activated = await input.executions.activate(
    input.orgId,
    reservedId,
    runId,
    new Date().toISOString(),
  );
  if (activated !== null) {
    return null;
  }
  await input.fire.cancelRun(input.orgId, runId, 'issue execution cancelled during dispatch');
  return { kind: 'dispatched', runId, outcome: 'cancelled' };
}
