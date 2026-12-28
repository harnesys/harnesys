import type { Logger } from '@harnesys/brix';
import type { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface BootRunRecoveryDeps {
  orgs: Pick<OrgMachineStore, 'list'>;
  threads: Pick<ThreadRepositoryPort, 'hasNonTerminalRuns'>;
  ensureRuntime: (orgId: string) => Promise<unknown>;
  logger: Pick<Logger, 'warn'>;
}

export async function recoverOrphanedRunsOnBoot(deps: BootRunRecoveryDeps): Promise<void> {
  for (const entry of deps.orgs.list()) {
    try {
      const hasPending = await deps.threads.hasNonTerminalRuns(entry.orgId);
      if (!hasPending) {
        continue;
      }
      await deps.ensureRuntime(entry.orgId);
    } catch (error) {
      deps.logger.warn(
        { orgId: entry.orgId, error: error instanceof Error ? error.message : String(error) },
        'orphaned run recovery failed',
      );
    }
  }
}
