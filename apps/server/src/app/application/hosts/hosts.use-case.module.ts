import { Module } from '@harnesys/brix';
import { ImportSshConfigUseCase } from './import-ssh-config.use-case.ts';
import { ScanHostKeyUseCase } from './scan-host-key.use-case.ts';
import { TestHostConnectionUseCase } from './test-host-connection.use-case.ts';
import { TrustHostKeyUseCase } from './trust-host-key.use-case.ts';

@Module({
  providers: [
    ScanHostKeyUseCase,
    TrustHostKeyUseCase,
    TestHostConnectionUseCase,
    ImportSshConfigUseCase,
  ],
  exports: [
    ScanHostKeyUseCase,
    TrustHostKeyUseCase,
    TestHostConnectionUseCase,
    ImportSshConfigUseCase,
  ],
})
export class HostsUseCaseModule {}
