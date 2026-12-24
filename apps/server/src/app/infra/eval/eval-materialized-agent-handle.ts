import type { EvalStreamEvent } from '../../domain/eval/eval-events.ts';
import type { EvalCancelReason, EvalRunnerHandle } from '../../domain/eval/eval-runner.port.ts';

export type CleanupMaterializedAgent = (orgId: string, agentId: string) => Promise<void>;

/**
 * Wraps a runner handle for an ephemeral materialized agent so the agent is
 * cleaned up once the event stream closes or the run is cancelled.
 */
export function wrapMaterializedAgentHandle(
  orgId: string,
  agentId: string,
  handle: EvalRunnerHandle,
  cleanupAgent: CleanupMaterializedAgent,
): EvalRunnerHandle {
  let cleaned: Promise<void> | null = null;
  const cleanup = (): Promise<void> => {
    if (cleaned === null) {
      cleaned = cleanupAgent(orgId, agentId);
    }
    return cleaned;
  };
  return {
    events: wrapMaterializedEvents(handle, cleanup),
    linkage: handle.linkage,
    cancel: async (reason: EvalCancelReason): Promise<void> => {
      try {
        await handle.cancel(reason);
      } finally {
        await cleanup();
      }
    },
  };
}

async function* wrapMaterializedEvents(
  handle: EvalRunnerHandle,
  cleanup: () => Promise<void>,
): AsyncGenerator<EvalStreamEvent> {
  try {
    for await (const event of handle.events) {
      yield event;
    }
  } finally {
    await cleanup();
  }
}
