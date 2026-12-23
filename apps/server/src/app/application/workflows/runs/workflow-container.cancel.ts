import type { WorkflowRunCanceller } from '../control/workflow-run-canceller.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export async function cancelActiveUnderPrefix(input: {
  session: WorkflowExecutionSession;
  prefix: string;
  reason: string;
  canceller?: WorkflowRunCanceller;
}): Promise<void> {
  const { session, prefix, reason, canceller } = input;
  const steps = session.getStepsUnder(prefix);
  for (const step of steps) {
    if (
      step.status !== 'running' &&
      step.status !== 'waiting' &&
      step.status !== 'waiting_capacity' &&
      step.status !== 'queued'
    ) {
      continue;
    }
    if (canceller !== undefined) {
      await canceller.cancelStepAttempts(session.run, step, reason);
    }
    const updated = await session.updateStep(step.pathKey, {
      status: 'cancelled',
      settledAt: session.nowIso(),
      error: {
        code: 'cancelled',
        message: reason,
        pathKey: step.pathKey,
      },
    });
    await session.record('step.cancelled', {
      pathKey: step.pathKey,
      nodeId: step.nodeId,
      reason,
    });
    if (updated !== undefined) {
      session.emitRun('updated');
    }
  }
}
