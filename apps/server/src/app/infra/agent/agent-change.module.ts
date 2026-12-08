import { Module } from '@harnesys/brix';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { AgentChangeStoreAdapter } from './agent-change.store.adapter.ts';
import { AgentChangeExpiryAdapter } from './agent-change-expiry.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    { provide: AgentChangeStorePort, useClass: AgentChangeStoreAdapter },
    AgentChangeExpiryAdapter,
  ],
  exports: [AgentChangeStorePort],
})
export class AgentChangeModule {}
