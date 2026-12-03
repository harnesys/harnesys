import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';

export { MemoryActorStore };

import type {
  ThreadMemberInsert,
  ThreadMemberRecord,
  ThreadMemberRole,
} from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';

export class MemoryThreadMembers extends ThreadMemberRepositoryPort {
  readonly rows: ThreadMemberRecord[] = [];

  async listByThread(_orgId: string, threadId: string): Promise<ThreadMemberRecord[]> {
    return this.rows.filter((record) => record.threadId === threadId);
  }

  async listByThreads(_orgId: string, threadIds: string[]): Promise<ThreadMemberRecord[]> {
    return this.rows.filter((record) => threadIds.includes(record.threadId));
  }

  async listThreadIdsByActor(_orgId: string, actorId: string): Promise<string[]> {
    return this.rows
      .filter((record) => record.actorId === actorId)
      .map((record) => record.threadId);
  }

  async find(
    _orgId: string,
    threadId: string,
    actorId: string,
  ): Promise<ThreadMemberRecord | undefined> {
    return this.rows.find((record) => record.threadId === threadId && record.actorId === actorId);
  }

  async ensure(rec: ThreadMemberInsert): Promise<ThreadMemberRecord> {
    const found = this.rows.find(
      (record) => record.threadId === rec.threadId && record.actorId === rec.actorId,
    );
    if (found) {
      return found;
    }
    this.rows.push(rec);
    return rec;
  }

  async setRole(
    _orgId: string,
    threadId: string,
    actorId: string,
    role: ThreadMemberRole,
  ): Promise<ThreadMemberRecord> {
    const found = this.rows.find(
      (record) => record.threadId === threadId && record.actorId === actorId,
    );
    if (!found) {
      throw new Error(`thread member not found: ${threadId}:${actorId}`);
    }
    found.role = role;
    return found;
  }

  async remove(_orgId: string, threadId: string, actorId: string): Promise<void> {
    const index = this.rows.findIndex(
      (record) => record.threadId === threadId && record.actorId === actorId,
    );
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }
}

export function addAgentMember(
  members: MemoryThreadMembers,
  actors: MemoryActorStore,
  orgId: string,
  threadId: string,
  agentId: string,
): void {
  const now = new Date().toISOString();
  const actor = {
    id: `actor-${agentId}`,
    orgId,
    kind: 'agent' as const,
    refId: agentId,
    displayName: agentId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active' as const,
    listed: true,
    createdAt: now,
    updatedAt: now,
  };
  actors.rows.set(`${orgId}:agent:${agentId}`, actor);
  members.rows.push({
    orgId,
    threadId,
    actorId: actor.id,
    role: 'member',
    joinedAt: now,
  });
}

export function threadRosterFor(
  orgId: string,
  threadId: string,
  agentIds: readonly string[],
): { members: MemoryThreadMembers; actors: MemoryActorStore } {
  const members = new MemoryThreadMembers();
  const actors = new MemoryActorStore();
  for (const agentId of agentIds) {
    addAgentMember(members, actors, orgId, threadId, agentId);
  }
  return { members, actors };
}
