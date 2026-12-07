import { Module } from '@harnesys/brix';
import { GetToolchainDiscoveryUseCase } from './get-toolchain-discovery.use-case.ts';
import { InstallRuntimeVersionUseCase } from './install-runtime-version.use-case.ts';
import { RefreshToolchainUseCase } from './refresh-toolchain.use-case.ts';
import { ReinstallRuntimeVersionUseCase } from './reinstall-runtime-version.use-case.ts';
import { RemoveRuntimeVersionUseCase } from './remove-runtime-version.use-case.ts';
import { UpdateRuntimeVersionUseCase } from './update-runtime-version.use-case.ts';

const useCases = [
  GetToolchainDiscoveryUseCase,
  RefreshToolchainUseCase,
  InstallRuntimeVersionUseCase,
  ReinstallRuntimeVersionUseCase,
  UpdateRuntimeVersionUseCase,
  RemoveRuntimeVersionUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class ToolchainUseCaseModule {}
