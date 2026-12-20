import type { FeedRun } from '@/entities/session';
import { isWakeSegment } from './turn-spacing';

export interface RunContinuityState {
  continuesFromPrevious: boolean;
  showMessageActions: boolean;
}

function hasHumanMessage(run: FeedRun): boolean {
  return run.segments.some((segment) => segment.kind === 'user' && !isWakeSegment(segment));
}

function runAgentKey(run: FeedRun): string | undefined {
  for (const event of run.events) {
    if (event.agentId) {
      return `id:${event.agentId}`;
    }
  }
  for (const event of run.events) {
    if (event.agentName) {
      return `name:${event.agentName}`;
    }
  }
  return undefined;
}

export function runContinuityStates(runs: readonly FeedRun[]): RunContinuityState[] {
  const continuesFromPrevious = runs.map((run, index) => {
    const previous = runs[index - 1];
    if (!previous || hasHumanMessage(run)) {
      return false;
    }
    const agent = runAgentKey(run);
    return agent !== undefined && agent === runAgentKey(previous);
  });
  return runs.map((_, index) => ({
    continuesFromPrevious: continuesFromPrevious[index] ?? false,
    showMessageActions: !continuesFromPrevious[index + 1],
  }));
}
