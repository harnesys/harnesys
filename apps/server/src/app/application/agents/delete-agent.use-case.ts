import { Injectable } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { assertAgentWriteAccess } from './agent.helpers.ts';
import { AgentDeletionService } from './agent-deletion.service.ts';

export interface DeleteAgentRequest {
  orgId: string;
  agentId: string;
  principal?: Principal | null;
}

@Injectable()
export class DeleteAgentUseCase {
  constructor(private readonly deletion: AgentDeletionService) {}

  async execute(request: DeleteAgentRequest): Promise<void> {
    assertAgentWriteAccess(request.principal, request.orgId);
    await this.deletion.delete({
      orgId: request.orgId,
      agentId: request.agentId,
      activeRuns: 'cancel',
    });
  }
}
