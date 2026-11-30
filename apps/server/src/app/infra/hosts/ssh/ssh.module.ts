import { Module } from '@harnesys/brix';
import { HostExecPort } from '../../../domain/host/host-exec.port.ts';
import { HostKeyTrustPort } from '../../../domain/host/host-key-trust.port.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import { MachineHomeModule } from '../../machine-home/machine-home.module.ts';
import { SecretModule } from '../../secret/secret.module.ts';
import { HostExecAdapter } from './host-exec.adapter.ts';
import { HostKeyTrustAdapter } from './host-key-trust.adapter.ts';
import { SshMasterAdapter } from './ssh-master.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule, SecretModule],
  providers: [
    { provide: SshMasterPort, useClass: SshMasterAdapter },
    { provide: HostExecPort, useClass: HostExecAdapter },
    { provide: HostKeyTrustPort, useClass: HostKeyTrustAdapter },
  ],
  exports: [SshMasterPort, HostExecPort, HostKeyTrustPort],
})
export class SshModule {}
