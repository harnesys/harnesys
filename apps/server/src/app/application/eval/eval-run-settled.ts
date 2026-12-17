import type { EvalTerminalRunStatus } from '../../domain/eval/eval-events.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import type { RunRuntime } from './eval-run-coordinator.helpers.ts';

export interface EvalRunSettledEvent {
  orgId: string;
  benchId: string;
  runId: string;
  participantId: string;
  status: EvalTerminalRunStatus;
  principal: UserPrincipal;
}

export function notifyEvalRunSettled(
  listener: ((event: EvalRunSettledEvent) => void) | null,
  runtime: RunRuntime,
  status: EvalTerminalRunStatus,
  warn: (runtime: RunRuntime, error: unknown, message: string) => void,
): void {
  if (listener === null) {
    return;
  }
  try {
    listener({
      orgId: runtime.request.orgId,
      benchId: runtime.request.benchId,
      runId: runtime.request.runId,
      participantId: runtime.request.participantId,
      status,
      principal: runtime.request.principal,
    });
  } catch (error) {
    warn(runtime, error, 'eval settle listener failed');
  }
}
