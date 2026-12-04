import { Module } from '@harnesys/brix';
import { AgentUseCaseModule } from '../../../application/agents/agent.use-case.module.ts';
import { AgentDeletionToolsProvider } from './agent-deletion-tools.provider.ts';

@Module({
  imports: [AgentUseCaseModule],
  providers: [AgentDeletionToolsProvider],
  exports: [AgentDeletionToolsProvider],
})
export class AgentDeletionToolsModule {}
