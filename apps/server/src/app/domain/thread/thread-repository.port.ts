import type { WorkspaceRef } from '@harnesys/contracts';
import type { ThreadActiveRun, ThreadInsert, ThreadPatch, ThreadRecord } from './thread.ts';

export abstract class ThreadRepositoryPort {
  abstract listByOrg(orgId: string): Promise<ThreadRecord[]>;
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
  abstract threadHasRuns(orgId: string, threadId: string): Promise<boolean>;
  abstract lockForDeletion(
    orgId: string,
    agentId: string,
    threadIds: readonly string[],
  ): Promise<void>;
}
