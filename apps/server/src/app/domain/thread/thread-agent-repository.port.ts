import type { ThreadAgentRecord } from './thread.ts';

export abstract class ThreadAgentRepositoryPort {
  abstract listByThread(orgId: string, threadId: string): Promise<ThreadAgentRecord[]>;
  abstract listByThreads(orgId: string, threadIds: string[]): Promise<ThreadAgentRecord[]>;
  abstract ensure(orgId: string, threadId: string, agentId: string): Promise<ThreadAgentRecord>;
  abstract remove(orgId: string, threadId: string, agentId: string): Promise<void>;
  abstract listThreadIdsByAgent(orgId: string, agentId: string): Promise<string[]>;
}
