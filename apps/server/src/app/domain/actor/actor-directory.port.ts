import type { ActorKind } from '@harnesys/contracts';
import type {
  ActorListQuery,
  ActorPatch,
  ActorRecord,
  ActorSyncInput,
  ActorUnitMembershipRecord,
  AgentOwnerLink,
} from './actor.ts';

export abstract class ActorDirectoryPort {
  abstract findById(orgId: string, actorId: string): Promise<ActorRecord | null>;
  abstract findByRef(orgId: string, kind: ActorKind, refId: string): Promise<ActorRecord | null>;
  abstract list(orgId: string, query: ActorListQuery): Promise<ActorRecord[]>;
  abstract listAll(orgId: string): Promise<ActorRecord[]>;
  abstract listUnitsByActorIds(
    orgId: string,
    actorIds: readonly string[],
  ): Promise<ActorUnitMembershipRecord[]>;
  abstract listAgentOwners(orgId: string, agentIds: readonly string[]): Promise<AgentOwnerLink[]>;
  abstract create(input: ActorSyncInput): Promise<ActorRecord>;
  abstract update(orgId: string, actorId: string, patch: ActorPatch): Promise<ActorRecord | null>;
  abstract markSeen(orgId: string, actorId: string, seenAt: string): Promise<void>;
}
