import type { Logger } from '@harnesys/brix';
import type { RunClaimer, RunEngine, RuntimeHandle } from 'harnesys';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { TargetCache } from './prepare-org-target.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

export interface OrgRuntimeCloserDeps {
  runtime: RuntimeHandle;
  plugin: OrgPluginWiring;
  engine: RunEngine;
  claimerOf: () => RunClaimer | undefined;
  threadSessions: Map<string, ThreadSessionRef>;
  targetCache: TargetCache;
  sessionRequested: Map<string, string[]>;
  sessionRequestedModes: Map<string, string | undefined>;
  drainRunEvents?: () => Promise<void> | void;
  logger?: Logger;
}

export interface OrgRuntimeCloser {
  close(): Promise<void>;
  closeWhenIdle(): Promise<void>;
}

export function createOrgRuntimeCloser(deps: OrgRuntimeCloserDeps): OrgRuntimeCloser {
  function reportCloseFailure(error: unknown): void {
    deps.logger?.child('org-runtime').warn({ error }, 'org runtime close failed');
  }

  let disposal: Promise<void> | null = null;

  function dispose(): Promise<void> {
    disposal ??= (async () => {
      try {
        await deps.drainRunEvents?.();
        await Promise.allSettled([deps.runtime.close(), deps.plugin.close()]);
      } finally {
        deps.threadSessions.clear();
        deps.targetCache.clear();
        deps.sessionRequested.clear();
        deps.sessionRequestedModes.clear();
      }
    })();
    return disposal;
  }

  return {
    async close() {
      deps.claimerOf()?.stop();
      deps.engine.stop();
      try {
        await dispose();
      } catch (error) {
        reportCloseFailure(error);
      }
    },
    closeWhenIdle() {
      deps.claimerOf()?.halt();
      const idle = deps.engine.whenIdle().then(async () => {
        deps.engine.stop();
        await dispose();
      });
      return idle.catch(reportCloseFailure);
    },
  };
}
