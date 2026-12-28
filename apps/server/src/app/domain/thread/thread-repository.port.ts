import type { WorkspaceRef } from '@harnesys/contracts';
import type {
  ThreadActiveRun,
  ThreadInsert,
  ThreadKind,
  ThreadPatch,
  ThreadRecord,
} from './thread.ts';

export interface ThreadListFilter {
  includeArchived?: boolean;
  kinds?: readonly ThreadKind[];
  excludeKinds?: readonly ThreadKind[];
  issueId?: string;
  issueBoardId?: string;
  limit?: number;
  offset?: number;
}

export abstract class ThreadRepositoryPort {
  abstract listByOrg(orgId: string): Promise<ThreadRecord[]>;
  async listFiltered(orgId: string, filter: ThreadListFilter): Promise<ThreadRecord[]> {
    let rows = await this.listByOrg(orgId);
    if (filter.includeArchived !== true) {
      rows = rows.filter((thread) => (thread.archivedAt ?? null) === null);
    }
    if (filter.kinds !== undefined) {
      const allowed = new Set<string>(filter.kinds);
      rows = rows.filter((thread) => allowed.has(thread.kind));
    }
    if (filter.excludeKinds !== undefined && filter.excludeKinds.length > 0) {
      const excluded = new Set<string>(filter.excludeKinds);
      rows = rows.filter((thread) => !excluded.has(thread.kind));
    }
    if (filter.issueId !== undefined) {
      rows = rows.filter((thread) => thread.issueId === filter.issueId);
    }
    if (filter.offset !== undefined && filter.offset > 0) {
      rows = rows.slice(filter.offset);
    }
    if (filter.limit !== undefined) {
      rows = rows.slice(0, filter.limit);
    }
    return rows;
  }
  abstract listActiveRuns(orgId: string): Promise<ThreadActiveRun[]>;
  async hasNonTerminalRuns(orgId: string): Promise<boolean> {
    return (await this.listActiveRuns(orgId)).length > 0;
  }
  abstract findActiveRun(orgId: string, threadId: string): Promise<ThreadActiveRun | undefined>;
  abstract findById(orgId: string, id: string): Promise<ThreadRecord | undefined>;
  abstract findByDmKey(orgId: string, dmKey: string): Promise<ThreadRecord | undefined>;
  abstract findLatestChatWithAgent(
    orgId: string,
    userActorId: string,
    agentId: string,
  ): Promise<ThreadRecord | undefined>;
  abstract insert(rec: ThreadInsert): Promise<ThreadRecord>;
  abstract patch(orgId: string, id: string, patch: ThreadPatch): Promise<ThreadRecord>;
  async setWorkspaceRef(
    orgId: string,
    id: string,
    workspaceRef: WorkspaceRef | null,
  ): Promise<ThreadRecord> {
    return this.patch(orgId, id, { workspaceRef });
  }
  abstract updateTitle(orgId: string, id: string, title: string): Promise<ThreadRecord>;
  abstract touch(orgId: string, id: string): Promise<void>;
  abstract delete(orgId: string, id: string): Promise<void>;
  async deleteMany(orgId: string, ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.delete(orgId, id);
    }
  }
  abstract deleteByAgent(orgId: string, agentId: string): Promise<void>;
  abstract listByIssue(orgId: string, issueId: string): Promise<ThreadRecord[]>;
  abstract findByIssueAndAgent(
    orgId: string,
    issueId: string,
    agentId: string,
  ): Promise<ThreadRecord | undefined>;
  abstract threadIdsWithRuns(orgId: string): Promise<Set<string>>;
  async threadIdsWithRunsForThreads(
    orgId: string,
    threadIds: readonly string[],
  ): Promise<Set<string>> {
    if (threadIds.length === 0) {
      return new Set();
    }
    const all = await this.threadIdsWithRuns(orgId);
    const matched = new Set<string>();
    for (const id of threadIds) {
      if (all.has(id)) {
        matched.add(id);
      }
    }
    return matched;
  }
  abstract threadHasRuns(orgId: string, threadId: string): Promise<boolean>;
  abstract lockForDeletion(
    orgId: string,
    agentId: string,
    threadIds: readonly string[],
  ): Promise<void>;
}
