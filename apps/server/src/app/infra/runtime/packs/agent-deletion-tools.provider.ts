import { Injectable } from '@harnesys/brix';
import { AgentDeletionService } from '../../../application/agents/agent-deletion.service.ts';
import { setAgentDeletionService } from './agent-deletion-tools.holder.ts';

@Injectable()
export class AgentDeletionToolsProvider {
  constructor(private readonly deletion: AgentDeletionService) {
    setAgentDeletionService(this.deletion);
  }
}
