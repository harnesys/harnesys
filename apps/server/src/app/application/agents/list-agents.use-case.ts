import { Injectable } from '@harnesys/brix';
import type { ListAgentsResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { toAgentPublic } from './agent.helpers.ts';

export interface ListAgentsRequest {
  orgId: string;
}

@Injectable()
export class ListAgentsUseCase {
  constructor(private readonly agents: AgentRegistryPort) {}

  async execute(request: ListAgentsRequest): Promise<ListAgentsResponse> {
    const items = (await this.agents.list(request.orgId)).map(toAgentPublic);
    return { items };
  }
}
