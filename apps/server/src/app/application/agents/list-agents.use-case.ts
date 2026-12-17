import { Injectable } from '@harnesys/brix';
import type { ListAgentsResponse } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { isEphemeralLabAgent } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ownerRefsOf, toAgentPublic } from './agent.helpers.ts';

export interface ListAgentsRequest {
  orgId: string;
}

@Injectable()
export class ListAgentsUseCase {
  constructor(
    private readonly agents: AgentRegistryPort,
    private readonly actors: ActorDirectoryPort,
  ) {}

  async execute(request: ListAgentsRequest): Promise<ListAgentsResponse> {
    const records = (await this.agents.list(request.orgId)).filter(
      (record) => !isEphemeralLabAgent(record),
    );
    const owners = await ownerRefsOf(request.orgId, records, this.actors);
    const items = records.map((record) => {
      const ownerActorId = record.ownerActorId ?? null;
      return toAgentPublic(
        record,
        ownerActorId === null ? null : (owners.get(ownerActorId) ?? null),
      );
    });
    return { items };
  }
}
