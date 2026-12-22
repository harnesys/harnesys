/**
 * In-flight background reports (subagent settle reports and terminal/shell exit
 * reports). A report is tracked from the moment the child/job settles until its
 * message is queued and the queue drain has run, so callers that wait for a
 * thread to go quiet cannot observe the gap between background work ending and
 * the wake-up run starting.
 */
export interface PendingThreadReports {
  track(threadId: string, report: Promise<unknown>): void;
  count(threadId: string): number;
}

export function pendingThreadReportsOf(deps: {
  pendingThreadReports?: PendingThreadReports;
}): PendingThreadReports {
  return deps.pendingThreadReports ?? createPendingThreadReports();
}

export function createPendingThreadReports(): PendingThreadReports {
  const byThread = new Map<string, Set<Promise<void>>>();
  return {
    track(threadId, report) {
      let set = byThread.get(threadId);
      if (set === undefined) {
        set = new Set();
        byThread.set(threadId, set);
      }
      const owner = set;
      let entry: Promise<void>;
      entry = Promise.resolve(report)
        .then(
          () => undefined,
          () => undefined,
        )
        .finally(() => {
          owner.delete(entry);
          if (owner.size === 0) {
            byThread.delete(threadId);
          }
        });
      owner.add(entry);
    },
    count(threadId) {
      return byThread.get(threadId)?.size ?? 0;
    },
  };
}
