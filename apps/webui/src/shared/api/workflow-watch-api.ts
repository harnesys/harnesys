import type {
  EventsWatchWorkflowRunsFrame,
  EventsWatchWorkflowsFrame,
} from '@harnesys/studio-shared';
import { eventsWatchUrl, watchEventSource } from './events';

export const WORKFLOW_RUNS_WATCH_TOPIC = 'workflow-runs';
export const WORKFLOWS_WATCH_TOPIC = 'workflows';

export function watchWorkflowRuns(
  orgId: string,
  onFrame: (frame: EventsWatchWorkflowRunsFrame) => void,
  options?: { onOpen?: () => void; onError?: () => void },
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    WORKFLOW_RUNS_WATCH_TOPIC,
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchWorkflowRunsFrame;
        if (frame.orgId === orgId) {
          onFrame(frame);
        }
      } catch {
        // malformed frames are ignored
      }
    },
    { orgId, ...options },
  );
}

export function watchWorkflowsChanged(
  orgId: string,
  onFrame: (frame: EventsWatchWorkflowsFrame) => void,
  options?: { onOpen?: () => void; onError?: () => void },
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    WORKFLOWS_WATCH_TOPIC,
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchWorkflowsFrame;
        if (frame.orgId === orgId) {
          onFrame(frame);
        }
      } catch {
        // malformed frames are ignored
      }
    },
    { orgId, ...options },
  );
}
