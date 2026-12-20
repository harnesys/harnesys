import type { WorkflowEvent, WorkflowStep } from '@harnesys/contracts';
import { asRecord } from './run-sse-types';

export function recentStepEvents(
  events: readonly WorkflowEvent[],
  step: WorkflowStep | null,
  nodeId?: string,
  limit = 20,
): WorkflowEvent[] {
  const matched = events.filter((event) => {
    const payload = asRecord(event.payload);
    if (payload === null) {
      return false;
    }
    if (step !== null && eventMatchesPath(payload, step.pathKey)) {
      return true;
    }
    if (nodeId !== undefined && eventMatchesNode(payload, nodeId)) {
      return true;
    }
    return false;
  });
  return matched.slice(-limit);
}

function eventMatchesPath(payload: Record<string, unknown>, pathKey: string): boolean {
  const direct = payload.pathKey ?? payload.stepPathKey;
  if (direct === pathKey) {
    return true;
  }
  const nested = asRecord(payload.step);
  return nested !== null && nested.pathKey === pathKey;
}

function eventMatchesNode(payload: Record<string, unknown>, nodeId: string): boolean {
  if (payload.nodeId === nodeId) {
    return true;
  }
  const nested = asRecord(payload.step);
  if (nested !== null && nested.nodeId === nodeId) {
    return true;
  }
  const pathKey = payload.pathKey ?? payload.stepPathKey ?? nested?.pathKey;
  if (typeof pathKey === 'string') {
    const segment = pathKey.split('/').pop() ?? '';
    const withoutIndex = segment.split('[')[0] ?? '';
    return withoutIndex.endsWith(`:${nodeId}`) || withoutIndex === nodeId;
  }
  return false;
}
