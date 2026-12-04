import { Injectable, Logger } from '@harnesys/brix';
import type { ActorKind, ActorRecord } from '../../domain/actor/actor.ts';
import { actorKey } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { MembershipRepository } from '../../domain/identity/membership-repository.port.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { userActorInput } from './actor-sync.targets.ts';
import {
  type ActorSyncResult,
  applyActorSync,
  departActor,
  syncAgentActor,
} from './agent-actor-sync.ts';

export interface ActorReconcileCounts {
  agents: number;
  members: number;
  created: number;
  updated: number;
  departed: number;
  unchanged: number;
}

interface ActorSyncContext {
  orgId?: string;
  userId?: string;
  agentId?: string;
}

@Injectable()
export class ActorDirectory {
  constructor(
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly memberships: MembershipRepository,
    private readonly users: UserRepository,
    private readonly logger: Logger,
  ) {}

  async reconcileOrg(orgId: string): Promise<ActorReconcileCounts> {
    const existing = await this.actors.listAll(orgId);
    const byKey = new Map(existing.map((actor) => [actorKey(actor.kind, actor.refId), actor]));
    const seen = new Set<string>();
    const counts: ActorReconcileCounts = {
      agents: 0,
      members: 0,
      created: 0,
      updated: 0,
      departed: 0,
      unchanged: 0,
    };
    for (const agent of await this.agents.list(orgId)) {
      counts.agents += 1;
      const key = actorKey('agent', agent.id);
      seen.add(key);
      this.count(counts, await syncAgentActor(this.actors, orgId, agent, byKey.get(key) ?? null));
    }
    for (const membership of await this.memberships.listByOrg(orgId)) {
      const user = await this.users.findById(membership.userId);
      if (user === null) {
        this.logger.warn(
          { orgId, userId: membership.userId },
          'membership user missing; actor reconcile skipped it',
        );
        continue;
      }
      counts.members += 1;
      const input = userActorInput(orgId, user);
      const key = actorKey(input.kind, input.refId);
      seen.add(key);
      this.count(counts, await applyActorSync(this.actors, byKey.get(key) ?? null, input));
    }
    for (const actor of existing) {
      if (seen.has(actorKey(actor.kind, actor.refId))) {
        continue;
      }
      if (await departActor(this.actors, actor)) {
        counts.departed += 1;
      } else {
        counts.unchanged += 1;
      }
    }
    return counts;
  }

  async ensureAgentActor(orgId: string, agentId: string): Promise<ActorRecord | null> {
    const agent = await this.agents.findById(orgId, agentId);
    if (agent === undefined) {
      await this.departRef(orgId, 'agent', agentId);
      return null;
    }
    return (await syncAgentActor(this.actors, orgId, agent)).actor;
  }

  async ensureUserActor(orgId: string, userId: string): Promise<ActorRecord | null> {
    const membership = await this.memberships.findByUserAndOrg(userId, orgId);
    if (membership === null) {
      await this.departRef(orgId, 'user', userId);
      return null;
    }
    const user = await this.users.findById(userId);
    if (user === null) {
      this.logger.warn({ orgId, userId }, 'user missing; actor sync skipped it');
      return null;
    }
    const existing = await this.actors.findByRef(orgId, 'user', userId);
    return (await applyActorSync(this.actors, existing, userActorInput(orgId, user))).actor;
  }

  async afterUserWrite(orgId: string, userId: string): Promise<void> {
    await this.bestEffort({ orgId, userId }, async () => {
      await this.ensureUserActor(orgId, userId);
    });
  }

  async afterUserRemoval(orgId: string, userId: string): Promise<void> {
    await this.bestEffort({ orgId, userId }, async () => {
      await this.departRef(orgId, 'user', userId);
    });
  }

  async afterUserProfileChange(userId: string): Promise<void> {
    await this.bestEffort({ userId }, async () => {
      for (const membership of await this.memberships.listByUser(userId)) {
        await this.bestEffort({ orgId: membership.orgId, userId }, async () => {
          await this.ensureUserActor(membership.orgId, userId);
        });
      }
    });
  }

  async afterSessionCreated(userId: string, orgId?: string): Promise<void> {
    if (orgId !== undefined) {
      if (orgId.length === 0) {
        return;
      }
      await this.bestEffort({ orgId, userId }, async () => {
        await this.ensureSessionUserActor(orgId, userId);
      });
      return;
    }
    await this.bestEffort({ userId }, async () => {
      for (const membership of await this.memberships.listByUser(userId)) {
        await this.bestEffort({ orgId: membership.orgId, userId }, async () => {
          await this.ensureSessionUserActor(membership.orgId, userId);
        });
      }
    });
  }

  private async ensureSessionUserActor(orgId: string, userId: string): Promise<void> {
    const actor = await this.actors.findByRef(orgId, 'user', userId);
    if (actor?.status === 'active' && actor.listed) {
      return;
    }
    await this.ensureUserActor(orgId, userId);
  }

  private async departRef(orgId: string, kind: ActorKind, refId: string): Promise<void> {
    const actor = await this.actors.findByRef(orgId, kind, refId);
    if (actor !== null) {
      await departActor(this.actors, actor);
    }
  }

  private count(counts: ActorReconcileCounts, applied: ActorSyncResult): void {
    if (applied.outcome === 'created') {
      counts.created += 1;
      return;
    }
    if (applied.outcome === 'updated') {
      counts.updated += 1;
      return;
    }
    counts.unchanged += 1;
  }

  private async bestEffort(context: ActorSyncContext, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn({ ...context, error }, 'actor sync failed; boot reconcile will repair it');
    }
  }
}
