import type { ActorRef } from '@harnesys/contracts';
import { requireActiveUserActor } from '../../../application/agents/agent.helpers.ts';
import { toActorRef } from '../../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../../domain/agent/agent.ts';

export interface AgentOwnerFields {
  ownerActorId: string | null;
  owner: ActorRef | null;
  ownerWarning: string | null;
}

export async function ownerFieldsOf(
  actors: ActorDirectoryPort,
  orgId: string,
  created: AgentRecord,
): Promise<AgentOwnerFields> {
  const ownerActorId = created.ownerActorId ?? null;
  if (ownerActorId === null) {
    return {
      ownerActorId,
      owner: null,
      ownerWarning: `No owner is assigned: the creating agent has no owner. Set an active person with org_agent_owner_set (agentId: ${created.id}).`,
    };
  }
  try {
    const actor = await requireActiveUserActor(actors, orgId, ownerActorId);
    return { ownerActorId, owner: toActorRef(actor), ownerWarning: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ownerActorId,
      owner: null,
      ownerWarning: `Configured owner ${ownerActorId} is unusable: ${message}; set an active person with org_agent_owner_set (agentId: ${created.id}).`,
    };
  }
}
