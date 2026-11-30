import { Module } from '@harnesys/brix';
import { FleetUseCaseModule } from '../fleet/fleet.use-case.module.ts';
import { VaultUseCaseModule } from '../vault/vault.use-case.module.ts';
import { CheckHostUseCase } from './check-host.use-case.ts';
import { CreateHostUseCase } from './create-host.use-case.ts';
import { DeleteHostUseCase } from './delete-host.use-case.ts';
import { GenerateSshKeyUseCase } from './generate-ssh-key.use-case.ts';
import { GetHostUseCase } from './get-host.use-case.ts';
import { ImportSshConfigUseCase } from './import-ssh-config.use-case.ts';
import { ListHostsUseCase } from './list-hosts.use-case.ts';
import { ScanHostKeyUseCase } from './scan-host-key.use-case.ts';
import { TestHostConnectionUseCase } from './test-host-connection.use-case.ts';
import { TrustHostKeyUseCase } from './trust-host-key.use-case.ts';
import { UpdateHostUseCase } from './update-host.use-case.ts';

const useCases = [
  ScanHostKeyUseCase,
  TrustHostKeyUseCase,
  TestHostConnectionUseCase,
  ImportSshConfigUseCase,
  ListHostsUseCase,
  GetHostUseCase,
  CreateHostUseCase,
  UpdateHostUseCase,
  DeleteHostUseCase,
  CheckHostUseCase,
  GenerateSshKeyUseCase,
];

@Module({
  imports: [FleetUseCaseModule, VaultUseCaseModule],
  providers: [...useCases],
  exports: [...useCases],
})
export class HostsUseCaseModule {}
