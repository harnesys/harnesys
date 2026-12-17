import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { RunRuntime } from './eval-run-coordinator.helpers.ts';

export async function appendEvalRunEvent(
  repository: EvalRepositoryPort,
  hub: EvalEventHubPort,
  runtime: RunRuntime,
  event: EvalStreamEvent,
  warn: (runtime: RunRuntime, error: unknown, message: string) => void,
): Promise<void> {
  const accumulator = runtime.accumulator;
  if (accumulator === null) {
    return;
  }
  const request = runtime.request;
  const frame = await repository.appendEvent(request.orgId, request.benchId, {
    runId: request.runId,
    participantId: request.participantId,
    at: new Date().toISOString(),
    event,
    runStats: accumulator.apply(event, Date.now()),
    ...(request.trialId === undefined ? {} : { trialId: request.trialId }),
    ...(request.caseId === undefined ? {} : { caseId: request.caseId }),
    ...(request.repeatIndex === undefined ? {} : { repeatIndex: request.repeatIndex }),
  });
  try {
    hub.publish(request.orgId, request.benchId, frame);
  } catch (error) {
    warn(runtime, error, 'eval event publish failed');
  }
}
