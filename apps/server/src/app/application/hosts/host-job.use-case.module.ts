import { Module } from '@harnesys/brix';
import { HostJobRunner } from './host-job-runner.ts';
import { ProvisionFleetNodeUseCase } from './provision-fleet-node.use-case.ts';
import { RestartFleetNodeUseCase } from './restart-fleet-node.use-case.ts';
import { UninstallFleetNodeUseCase } from './uninstall-fleet-node.use-case.ts';
import { UpdateFleetNodeUseCase } from './update-fleet-node.use-case.ts';

const useCases = [
  HostJobRunner,
  ProvisionFleetNodeUseCase,
  UpdateFleetNodeUseCase,
  RestartFleetNodeUseCase,
  UninstallFleetNodeUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class HostJobUseCaseModule {}
