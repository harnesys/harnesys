import { Injectable } from '@harnesys/brix';
import type { AgentPublic } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { requireAgent, toAgentPublic } from './agent.helpers.ts';

export interface GetAgentRequest {
  orgId: string;
  agentId: string;
}

@Injectable()
export class GetAgentUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: GetAgentRequest): Promise<AgentPublic> {
    const record = await requireAgent(this.agents, request.orgId, request.agentId);
    const ownerActorId = record.ownerActorId ?? null;
    if (ownerActorId === null) {
      return toAgentPublic(record);
    }
    const owner = await this.actors.findById(request.orgId, ownerActorId);
    return toAgentPublic(record, owner === null ? null : toActorRef(owner));
  }
}
