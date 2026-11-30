import type { RunClaimer, RunEngine, RuntimeHandle } from 'harnesys';
import type { OrgSqliteSession } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgPluginWiring } from './org-plugin-wiring.ts';
import type { TargetCache } from './prepare-org-target.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

export interface OrgRuntimeCloserDeps {
  runtime: RuntimeHandle;
  plugin: OrgPluginWiring;
  session: OrgSqliteSession;
  engine: RunEngine;
  claimerOf: () => RunClaimer | undefined;
  threadSessions: Map<string, ThreadSessionRef>;
  targetCache: TargetCache;
  sessionRequested: Map<string, string[]>;
  sessionRequestedModes: Map<string, string | undefined>;
}

export interface OrgRuntimeCloser {
  close(): void;
  closeWhenIdle(): void;
}

export function createOrgRuntimeCloser(deps: OrgRuntimeCloserDeps): OrgRuntimeCloser {
  function dispose(): void {
    void deps.runtime.close();
    void deps.plugin.close();
    deps.session.close();
    deps.threadSessions.clear();
    deps.targetCache.clear();
    deps.sessionRequested.clear();
    deps.sessionRequestedModes.clear();
  }
  return {
    close() {
      deps.claimerOf()?.stop();
      deps.engine.stop();
      dispose();
    },
    closeWhenIdle() {
      deps.claimerOf()?.halt();
      void deps.engine.whenIdle().then(() => {
        deps.engine.stop();
        dispose();
      });
    },
  };
}
