import type { RunRecord } from 'harnesys';

export function record(patch: Partial<RunRecord> & { runId: string; threadId: string }): RunRecord {
  const now = new Date().toISOString();
  return {
    status: 'running',
    attempt: 1,
    leaseEpoch: 1,
    lastSeq: 0,
    createdAt: now,
    updatedAt: now,
    agentId: 'agent-1',
    ...patch,
  };
}

export interface SnapshotRow {
  runId: string;
  sessionId: string;
  snapshot: string;
  status: string;
  runtimeVersion: string;
  updatedAt: number;
}

export function snapshotRow(runId: string): SnapshotRow {
  return {
    runId,
    sessionId: 'session-1',
    snapshot: '{}',
    status: 'running',
    runtimeVersion: '0.3.0',
    updatedAt: Date.now(),
  };
}
