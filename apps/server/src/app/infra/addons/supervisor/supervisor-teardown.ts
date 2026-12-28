import type { Logger } from '@harnesys/brix';
import type { InstanceSnapshot } from '../../../domain/addons/ports/instance-supervisor.port.ts';
import type { InstanceRegistry } from './instance-registry.ts';
import type { InstanceRuntime } from './instance-runtime.ts';
import type { SupervisorRestartPolicy } from './supervisor-restarts.ts';

export interface SupervisorTeardownTarget {
  readonly runtimes: Map<string, InstanceRuntime>;
  readonly singleFlights: Map<string, Promise<InstanceSnapshot>>;
  readonly restarts: SupervisorRestartPolicy;
  readonly registry: InstanceRegistry;
  readonly log: Logger;
}

export async function stopOrgRuntimes(
  target: SupervisorTeardownTarget,
  orgId: string,
  reason: string,
): Promise<void> {
  const prefix = `${orgId}/`;
  target.restarts.clearOrg(orgId);
  const pendingStarts: Promise<InstanceSnapshot>[] = [];
  for (const [key, flight] of target.singleFlights.entries()) {
    if (key.startsWith(prefix)) {
      pendingStarts.push(flight);
    }
  }
  if (pendingStarts.length > 0) {
    await Promise.allSettled(pendingStarts);
  }
  target.restarts.clearOrg(orgId);
  const matching: Array<[string, InstanceRuntime]> = [];
  for (const [key, runtime] of target.runtimes.entries()) {
    if (key.startsWith(prefix)) {
      matching.push([key, runtime]);
      target.runtimes.delete(key);
    }
  }
  await Promise.allSettled(
    matching.map(async ([key, runtime]) => {
      try {
        await runtime.shutdown(reason);
      } catch (error) {
        target.log.warn(
          { key, reason, error: error instanceof Error ? error.message : String(error) },
          'addon instance org teardown shutdown failed',
        );
      }
    }),
  );
  target.restarts.clearOrg(orgId);
  target.registry.removeOrg(orgId);
  target.log.info({ orgId, reason, stopped: matching.length }, 'org addon instances stopped');
}

export async function stopAllRuntimes(
  target: SupervisorTeardownTarget,
  reason: string,
): Promise<void> {
  target.restarts.clearAll();
  if (target.singleFlights.size > 0) {
    await Promise.allSettled([...target.singleFlights.values()]);
  }
  target.restarts.clearAll();
  const entries = [...target.runtimes.entries()];
  target.runtimes.clear();
  await Promise.allSettled(
    entries.map(async ([key, runtime]) => {
      try {
        await runtime.shutdown(reason);
      } catch (error) {
        target.log.warn(
          { key, reason, error: error instanceof Error ? error.message : String(error) },
          'addon instance shutdown failed',
        );
      }
    }),
  );
  target.restarts.clearAll();
  target.registry.clear();
  target.log.info({ reason, stopped: entries.length }, 'all addon instances stopped');
}
