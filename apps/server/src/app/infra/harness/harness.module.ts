import { Module } from '@harnesys/brix';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { ToolchainModule } from '../toolchain/toolchain.module.ts';
import { HarnessCatalogService } from './catalog.ts';
import { AcpDriver } from './drivers/acp-driver.ts';
import { ClaudeDriver } from './drivers/claude-driver.ts';
import { CodexDriver } from './drivers/codex-driver.ts';
import { OpencodeDriver } from './drivers/opencode-driver.ts';
import { HarnessRegistry } from './registry.ts';

const HARNESS_DRIVERS = [OpencodeDriver, ClaudeDriver, CodexDriver, AcpDriver] as const;

@Module({
  imports: [MachineHomeModule, ToolchainModule],
  providers: [
    ...HARNESS_DRIVERS.map((driver) => ({
      provide: driver,
      useFactory: () => new driver(),
    })),
    {
      provide: HarnessRegistry,
      useFactory: (
        opencode: OpencodeDriver,
        claude: ClaudeDriver,
        codex: CodexDriver,
        acp: AcpDriver,
      ) => new HarnessRegistry([opencode, claude, codex, acp]),
      inject: [OpencodeDriver, ClaudeDriver, CodexDriver, AcpDriver],
    },
    HarnessCatalogService,
  ],
  exports: [HarnessCatalogService, HarnessRegistry],
})
export class HarnessInfraModule {}
