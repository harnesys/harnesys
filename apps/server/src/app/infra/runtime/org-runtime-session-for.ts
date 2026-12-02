import type { InMemoryRuntimeState, RuntimeHandle, SessionHandle } from 'harnesys';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import type { OrgRuntimeDeps } from './org-runtime.types.ts';
import { prepareSessionTarget } from './org-runtime-session-target.ts';
import type { TargetCache } from './prepare-org-target.ts';
import { threadSessionKey } from './thread-session-key.ts';
import type { ThreadSessionRef } from './wait-ticker.ts';

export interface SessionSeed {
  seededThreadState(threadId: string, agentId?: string): Promise<InMemoryRuntimeState>;
}

export function createRuntimeSessionFor(
  deps: OrgRuntimeDeps,
  runtime: RuntimeHandle,
  seed: SessionSeed,
  targetCache: TargetCache,
  threadSessions: Map<string, ThreadSessionRef>,
): (threadId: string, agentId: string) => Promise<SessionHandle> {
  return async (threadId, agentId) => {
    const key = threadSessionKey(threadId, agentId);
    const existing = threadSessions.get(key);
    if (existing?.handle) {
      return existing.handle;
    }
    const prepared = await prepareSessionTarget(deps, threadId, agentId, targetCache);
    if (!prepared) {
      throw new ThreadNotFoundException(threadId);
    }
    const state = await seed.seededThreadState(threadId, agentId);
    const handle = Promise.resolve(
      runtime.session(prepared.agentDef, {
        state,
        permissions: prepared.permissions,
        paths: prepared.paths,
      }),
    );
    threadSessions.set(key, { state, handle });
    return handle;
  };
}
