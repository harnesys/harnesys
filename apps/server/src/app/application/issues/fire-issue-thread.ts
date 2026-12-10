import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { insertAgentThread } from '../threads/thread.helpers.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';

export interface IssueThreadDeps {
  threads: ThreadRepositoryPort;
  members: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  transactions: OrgTransactionPort;
  notifier: ThreadBroadcastNotifier;
}

export interface IssueThreadRequest {
  orgId: string;
  issueId: string;
  agentId: string;
  title: string;
}

export async function ensureIssueThread(
  deps: IssueThreadDeps,
  request: IssueThreadRequest,
): Promise<ThreadRecord> {
  const result = await deps.transactions.runInTransaction(request.orgId, async () => {
    const existing = await deps.threads.findByIssueAndAgent(
      request.orgId,
      request.issueId,
      request.agentId,
    );
    if (existing) {
      return { thread: existing, created: false };
    }
    const now = new Date().toISOString();
    const thread = await insertAgentThread(
      { threads: deps.threads, members: deps.members, actors: deps.actors },
      {
        id: crypto.randomUUID(),
        orgId: request.orgId,
        title: request.title.slice(0, 80),
        kind: 'issue',
        parentThreadId: null,
        forkAt: null,
        inheritedEventCount: 0,
        metadata: {},
        issueId: request.issueId,
        runProfileId: null,
        runDirectory: null,
        workspaceRef: null,
        createdAt: now,
        updatedAt: now,
      },
      request.agentId,
    );
    return { thread, created: true };
  });
  if (result.created) {
    await deps.notifier.publishThread(request.orgId, result.thread);
  }
  return result.thread;
}
