import { Module } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostJobStorePort } from '../../domain/host/host-job-store.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { HostConnectionRepositoryAdapter } from './host-connection-repository.adapter.ts';
import { HostEventsAdapter } from './host-events.adapter.ts';
import { HostJobStoreAdapter } from './host-job-store.adapter.ts';
import { HostRecoveryService } from './host-recovery.service.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    { provide: HostConnectionRepositoryPort, useClass: HostConnectionRepositoryAdapter },
    { provide: HostJobStorePort, useClass: HostJobStoreAdapter },
    { provide: HostEventsPort, useClass: HostEventsAdapter },
    HostRecoveryService,
  ],
  exports: [HostConnectionRepositoryPort, HostJobStorePort, HostEventsPort],
})
export class HostsModule {}
