import { Module } from '@harnesys/brix';
import { AgentOwnerBackfillStatePort } from '../../domain/agent/agent-owner-backfill-state.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DeskModule } from '../desk/desk.module.ts';
import { AgentOwnerBackfillStateStore } from './agent-owner-backfill-state.store.ts';
import { AgentRegistryAdapter } from './agent-registry.adapter.ts';
import { AgentRegistryWithLabOverlay } from './agent-registry-with-lab-overlay.adapter.ts';

@Module({
  global: true,
  imports: [DeskModule],
  providers: [
    AgentRegistryAdapter,
    { provide: AgentRegistryPort, useClass: AgentRegistryWithLabOverlay },
    { provide: AgentOwnerBackfillStatePort, useClass: AgentOwnerBackfillStateStore },
  ],
  exports: [AgentRegistryPort, AgentOwnerBackfillStatePort],
})
export class AgentModule {}
