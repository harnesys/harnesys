import { Logger } from '@harnesys/brix';
import type { ActorKind } from '@harnesys/contracts';
import type {
  ActorListQuery,
  ActorPatch,
  ActorRecord,
  ActorSyncInput,
  ActorUnitMembershipRecord,
  AgentOwnerLink,
} from '../../domain/actor/actor.ts';
import { actorKey } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { MembershipRecord } from '../../domain/identity/membership-repository.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import type {
  UpsertMembershipInput,
  UserRecord,
} from '../../domain/identity/user-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { ActorDirectory } from './actor-directory.ts';

export class NullActorLogger extends Logger {
  child(): Logger {
    return this;
  }

  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

export class MemoryActorStore extends ActorDirectoryPort {
  readonly rows = new Map<string, ActorRecord>();
  readonly unitMemberships: ActorUnitMembershipRecord[] = [];
  readonly agentOwners = new Map<string, ActorRecord>();

  async findById(orgId: string, actorId: string): Promise<ActorRecord | null> {
    for (const actor of this.rows.values()) {
      if (actor.orgId === orgId && actor.id === actorId) {
        return actor;
      }
    }
    return null;
  }

  async findByRef(orgId: string, kind: ActorKind, refId: string): Promise<ActorRecord | null> {
    return this.rows.get(storageKey(orgId, kind, refId)) ?? null;
  }

  async list(orgId: string, query: ActorListQuery): Promise<ActorRecord[]> {
    return (await this.listAll(orgId)).slice(0, query.limit);
  }

  async listAll(orgId: string): Promise<ActorRecord[]> {
    return [...this.rows.values()].filter((actor) => actor.orgId === orgId);
  }

  async listUnitsByActorIds(
    _orgId: string,
    actorIds: readonly string[],
  ): Promise<ActorUnitMembershipRecord[]> {
    const ids = new Set(actorIds);
    return this.unitMemberships.filter((unit) => ids.has(unit.actorId));
  }

  async listAgentOwners(orgId: string, agentIds: readonly string[]): Promise<AgentOwnerLink[]> {
    return agentIds.map((agentId) => {
      const owner = this.agentOwners.get(agentId) ?? null;
      return {
        agentId,
        ownerActorId: owner?.id ?? null,
        owner: owner?.orgId === orgId ? owner : null,
      };
    });
  }

  async create(input: ActorSyncInput): Promise<ActorRecord> {
    const key = storageKey(input.orgId, input.kind, input.refId);
    const existing = this.rows.get(key);
    if (existing !== undefined) {
      return existing;
    }
    const now = new Date().toISOString();
    const actor: ActorRecord = {
      id: crypto.randomUUID(),
      orgId: input.orgId,
      kind: input.kind,
      refId: input.refId,
      displayName: input.displayName,
      handle: input.handle,
      avatar: input.avatar,
      color: input.color,
      status: input.status,
      listed: input.listed,
      lastSeenAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(key, actor);
    return actor;
  }

  async update(orgId: string, actorId: string, patch: ActorPatch): Promise<ActorRecord | null> {
    for (const [key, actor] of this.rows) {
      if (actor.orgId === orgId && actor.id === actorId) {
        const updated = { ...actor, ...patch, updatedAt: new Date().toISOString() };
        this.rows.set(key, updated);
        return updated;
      }
    }
    return null;
  }

  async markSeen(orgId: string, actorId: string, seenAt: string): Promise<void> {
    for (const [key, actor] of this.rows) {
      if (
        actor.orgId === orgId &&
        actor.id === actorId &&
        (actor.lastSeenAt == null || actor.lastSeenAt < seenAt)
      ) {
        this.rows.set(key, { ...actor, lastSeenAt: seenAt });
      }
    }
  }
}

export class MemoryAgentRegistry extends AgentRegistryPort {
  items: AgentRecord[] = [];

  async list(orgId: string): Promise<AgentRecord[]> {
    return this.items.filter((agent) => agent.orgId === orgId);
  }

  async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    return this.items.find((agent) => agent.orgId === orgId && agent.id === id);
  }

  async findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.items.find((agent) => agent.orgId === orgId && agent.name === name);
  }

  async insert(record: AgentRecord): Promise<AgentRecord> {
    this.items.push(record);
    return record;
  }

  async update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    const index = this.items.findIndex((agent) => agent.orgId === orgId && agent.id === id);
    const current = this.items[index];
    if (current === undefined) {
      throw new Error(`agent not found: ${id}`);
    }
    const updated = { ...current, ...patch };
    this.items[index] = updated;
    return updated;
  }

  async delete(orgId: string, id: string): Promise<void> {
    this.items = this.items.filter((agent) => agent.orgId !== orgId || agent.id !== id);
  }
}

export class MemoryMembershipRepository extends MembershipRepository {
  items: MembershipRecord[] = [];

  async upsert(membership: UpsertMembershipInput): Promise<void> {
    this.items = this.items.filter(
      (row) => row.userId !== membership.userId || row.orgId !== membership.orgId,
    );
    this.items.push({ ...membership });
  }

  async upsertSync(membership: MembershipRecord): Promise<void> {
    this.items = this.items.filter(
      (row) => row.userId !== membership.userId || row.orgId !== membership.orgId,
    );
    this.items.push({ ...membership });
  }

  async findByUserAndOrg(userId: string, orgId: string): Promise<MembershipRecord | null> {
    return this.items.find((row) => row.userId === userId && row.orgId === orgId) ?? null;
  }

  async listByUser(userId: string): Promise<MembershipRecord[]> {
    return this.items.filter((row) => row.userId === userId);
  }

  async listByOrg(orgId: string): Promise<MembershipRecord[]> {
    return this.items.filter((row) => row.orgId === orgId);
  }

  async remove(userId: string, orgId: string): Promise<void> {
    this.items = this.items.filter((row) => row.userId !== userId || row.orgId !== orgId);
  }
}

export class MemoryUserRepository extends UserRepository {
  readonly items = new Map<string, UserRecord>();

  async insert(): Promise<void> {
    throw new Error('not used');
  }

  async findByLogin(login: string): Promise<UserRecord | null> {
    for (const user of this.items.values()) {
      if (user.login === login) {
        return user;
      }
    }
    return null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.items.get(id) ?? null;
  }

  async updatePasswordHash(): Promise<void> {
    throw new Error('not used');
  }

  async updateProfile(): Promise<void> {
    throw new Error('not used');
  }

  async count(): Promise<number> {
    return this.items.size;
  }

  async upsertSync(user: UserRecord): Promise<void> {
    this.items.set(user.id, user);
  }
}

export interface ActorDirectoryHarness<A extends AgentRegistryPort = AgentRegistryPort> {
  actors: MemoryActorStore;
  agents: A;
  memberships: MemoryMembershipRepository;
  users: MemoryUserRepository;
  directory: ActorDirectory;
}

export function createMemoryActorDirectory(): ActorDirectoryHarness<MemoryAgentRegistry>;
export function createMemoryActorDirectory(
  agents: AgentRegistryPort,
): ActorDirectoryHarness<AgentRegistryPort>;
export function createMemoryActorDirectory(
  agents: AgentRegistryPort = new MemoryAgentRegistry(),
): ActorDirectoryHarness<AgentRegistryPort> {
  const actors = new MemoryActorStore();
  const memberships = new MemoryMembershipRepository();
  const users = new MemoryUserRepository();
  const directory = new ActorDirectory(actors, agents, memberships, users, new NullActorLogger());
  return { actors, agents, memberships, users, directory };
}

function storageKey(orgId: string, kind: ActorKind, refId: string): string {
  return `${orgId}:${actorKey(kind, refId)}`;
}
