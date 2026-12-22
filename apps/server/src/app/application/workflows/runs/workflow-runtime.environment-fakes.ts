import type { RunEventStore, SessionEvent } from 'harnesys';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import type { ThreadPatch, ThreadRecord } from '../../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';

const NOT_SUPPORTED = 'not supported in runtime tests';

export class FakeThreadRepository extends ThreadRepositoryPort {
  constructor(private readonly records: Map<string, ThreadRecord>) {
    super();
  }

  override async listByOrg(orgId: string): Promise<ThreadRecord[]> {
    return [...this.records.values()]
      .filter((record) => record.orgId === orgId)
      .map((record) => structuredClone(record));
  }

  override async listActiveRuns(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async findActiveRun(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async findById(_orgId: string, id: string): Promise<ThreadRecord | undefined> {
    return this.records.get(id);
  }

  override async findByDmKey(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async findLatestChatWithAgent(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async insert(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord> {
    const existing = this.records.get(id);
    if (existing === undefined || existing.orgId !== orgId) {
      throw new Error(`thread not found: ${id}`);
    }
    const next = { ...existing, ...patch } as ThreadRecord;
    this.records.set(id, next);
    return structuredClone(next);
  }

  override async updateTitle(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async touch(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async delete(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async deleteByAgent(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async listByIssue(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async findByIssueAndAgent(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async threadIdsWithRuns(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async threadHasRuns(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async lockForDeletion(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }
}

class FakeRunEventStore implements RunEventStore {
  constructor(private readonly eventsByRun: Map<string, SessionEvent[]>) {}

  next(): number {
    throw new Error(NOT_SUPPORTED);
  }

  async append(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async tail(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async latestSeq(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async listByRun(runId: string): Promise<SessionEvent[]> {
    return this.eventsByRun.get(runId) ?? [];
  }

  async listByThread(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async eventAt(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async hasRun(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  appendForThread(): never {
    throw new Error(NOT_SUPPORTED);
  }

  async truncateThreadFrom(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async removeEvent(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  async removeEventRange(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }
}

export class FakeLocalExecutor extends LocalExecutorPort {
  constructor(private readonly eventsByRun: Map<string, SessionEvent[]>) {
    super();
  }

  override async lifecycle(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async events(): Promise<RunEventStore> {
    return new FakeRunEventStore(this.eventsByRun);
  }

  override async sessionFor(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async send(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async enqueueThreadMessage(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async compact(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async undoThreadCompact(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async drainMessageQueue(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async cancel(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async retry(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async truncateThreadFrom(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async removeThreadEvent(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async stream(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async tickWaitTimers(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async wakeRuns(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async countWaitingTimers(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async listMcpServers(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }

  override async invalidateRuntime(): Promise<never> {
    throw new Error(NOT_SUPPORTED);
  }
}
