import { codedRunError } from 'harnesys';
import type { OrgSession } from './persistence-provider.ts';

export type RunEventScheduling =
  | { readonly kind: 'immediate' }
  | { readonly kind: 'timer'; readonly delayMs: number };

export interface RunEventCommitPolicy {
  readonly scheduling: RunEventScheduling;
  readonly maxConcurrentFlushes: number;
  readonly batchWrites: boolean;
}

export interface RunEventStoreCapabilities {
  readonly commit: RunEventCommitPolicy;
  readonly lastSeq: (runId: string) => number;
}

const SQLITE_TIMER_DELAY_MS = 4;
const POSTGRES_MAX_CONCURRENT_FLUSHES = 6;

export function runEventStoreCapabilities(
  session: OrgSession,
  orgId: string,
): RunEventStoreCapabilities {
  const sqlite = session.sqlite;
  return {
    commit:
      session.dialect === 'postgres'
        ? {
            scheduling: { kind: 'immediate' },
            maxConcurrentFlushes: POSTGRES_MAX_CONCURRENT_FLUSHES,
            batchWrites: true,
          }
        : {
            scheduling: { kind: 'timer', delayMs: SQLITE_TIMER_DELAY_MS },
            maxConcurrentFlushes: 1,
            batchWrites: false,
          },
    lastSeq: (runId) => {
      if (sqlite === undefined) {
        throw codedRunError(
          'run_event_seq_unavailable',
          `run ${runId} seq is not loaded for a postgres session`,
        );
      }
      const row = sqlite
        .query('SELECT last_seq FROM runs WHERE org_id = ? AND run_id = ?')
        .get(orgId, runId) as { last_seq: number } | null;
      return row?.last_seq ?? 0;
    },
  };
}
