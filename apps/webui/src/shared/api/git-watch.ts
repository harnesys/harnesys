import type {
  EventsWatchGitFileStatusFrame,
  EventsWatchGitSummaryFrame,
  GitSourceSummary,
} from '@harnesys/studio-shared';
import { eventsWatchUrl, watchEventSource } from './events';

export function watchGitSummary(
  onData: (summary: GitSourceSummary) => void,
  orgId?: string,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    'git-summary',
    (data) => {
      try {
        const frame = JSON.parse(data) as EventsWatchGitSummaryFrame;
        onData(frame.summary);
      } catch {
        // ignore malformed frames
      }
    },
    orgId === undefined ? undefined : { orgId },
  );
}

export function watchGitFileStatus(
  onData: (frame: EventsWatchGitFileStatusFrame) => void,
  orgId?: string,
): () => void {
  return watchEventSource(
    eventsWatchUrl,
    'git-file-status',
    (data) => {
      try {
        onData(JSON.parse(data) as EventsWatchGitFileStatusFrame);
      } catch {
        // ignore malformed frames
      }
    },
    orgId === undefined ? undefined : { orgId },
  );
}
