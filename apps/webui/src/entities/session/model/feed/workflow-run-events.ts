import type { SessionEvent } from '@harnesys/studio-shared';

const STARTED_PREFIX = 'workflow-run-started:';
const SETTLED_PREFIX = 'workflow-run-settled:';

/**
 * A workflow run from chat writes two thread events: `started` and `settled`.
 * Both render the same live workflow run card, so once the settled event is in
 * the thread the started event is hidden to avoid showing two identical cards.
 */
export function hiddenWorkflowStartedEventIds(events: readonly SessionEvent[]): Set<string> {
  const settledRunIds = new Set<string>();
  for (const event of events) {
    if (event.type !== 'user') {
      continue;
    }
    const clientEventId = event.clientEventId;
    if (typeof clientEventId !== 'string' || !clientEventId.startsWith(SETTLED_PREFIX)) {
      continue;
    }
    settledRunIds.add(clientEventId.slice(SETTLED_PREFIX.length));
  }
  const hidden = new Set<string>();
  if (settledRunIds.size === 0) {
    return hidden;
  }
  for (const event of events) {
    if (event.type !== 'user') {
      continue;
    }
    const clientEventId = event.clientEventId;
    if (typeof clientEventId !== 'string' || !clientEventId.startsWith(STARTED_PREFIX)) {
      continue;
    }
    if (settledRunIds.has(clientEventId.slice(STARTED_PREFIX.length))) {
      hidden.add(clientEventId);
    }
  }
  return hidden;
}
