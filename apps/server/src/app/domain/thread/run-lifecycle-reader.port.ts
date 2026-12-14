export interface RunSummaryRecord {
  runId: string;
  status: string;
  createdAt: string;
  startedAt: string | null;
  agentId: string | null;
  stopReason: string | null;
}

export interface RunAttributionRecord {
  runId: string;
  agentId: string | null;
  startedByUserId: string | null;
}

export interface RunListFilter {
  status?: string;
}

export abstract class RunLifecycleReaderPort {
  abstract listByThread(
    orgId: string,
    threadId: string,
    filter?: RunListFilter,
  ): Promise<RunSummaryRecord[]>;
  abstract listActiveByThreads(
    orgId: string,
    threadIds: readonly string[],
  ): Promise<RunSummaryRecord[]>;
  abstract findAttribution(orgId: string, runId: string): Promise<RunAttributionRecord | null>;
}
