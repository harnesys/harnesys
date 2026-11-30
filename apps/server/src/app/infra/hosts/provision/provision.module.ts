import { Module } from '@harnesys/brix';
import { FleetUseCaseModule } from '../../../application/fleet/fleet.use-case.module.ts';
import { HostDoctorUseCaseModule } from '../../../application/hosts/host-doctor.use-case.module.ts';
import {
  HostProvisionEnginePort,
  HostProvisionInstallerPort,
} from '../../../application/hosts/host-job-runner.ts';
import { InstallerCommandAdapter } from './installer-command.adapter.ts';
import { HostProvisionEngineAdapter } from './provision-engine.adapter.ts';

@Module({
  global: true,
  imports: [FleetUseCaseModule, HostDoctorUseCaseModule],
  providers: [
    { provide: HostProvisionEnginePort, useClass: HostProvisionEngineAdapter },
    { provide: HostProvisionInstallerPort, useClass: InstallerCommandAdapter },
  ],
  exports: [HostProvisionEnginePort, HostProvisionInstallerPort],
})
export class HostsProvisionModule {}
