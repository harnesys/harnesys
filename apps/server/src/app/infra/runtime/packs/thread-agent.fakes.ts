import type { ThreadAgentRecord } from '../../../domain/thread/thread.ts';
import { ThreadAgentRepositoryPort } from '../../../domain/thread/thread-agent-repository.port.ts';

export class MemoryThreadAgents implements ThreadAgentRepositoryPort {
  rows: ThreadAgentRecord[] = [];

  async listByThread(_orgId: string, threadId: string): Promise<ThreadAgentRecord[]> {
    return this.rows.filter((row) => row.threadId === threadId);
  }

  async listByThreads(_orgId: string, threadIds: string[]): Promise<ThreadAgentRecord[]> {
    return this.rows.filter((row) => threadIds.includes(row.threadId));
  }

  async ensure(_orgId: string, threadId: string, agentId: string): Promise<ThreadAgentRecord> {
    const found = this.rows.find((row) => row.threadId === threadId && row.agentId === agentId);
    if (found) {
      return found;
    }
    const row = { threadId, agentId, createdAt: new Date().toISOString() };
    this.rows.push(row);
    return row;
  }

  async remove(_orgId: string, threadId: string, agentId: string): Promise<void> {
    this.rows = this.rows.filter((row) => !(row.threadId === threadId && row.agentId === agentId));
  }

  async listThreadIdsByAgent(_orgId: string, agentId: string): Promise<string[]> {
    return this.rows.filter((row) => row.agentId === agentId).map((row) => row.threadId);
  }
}
