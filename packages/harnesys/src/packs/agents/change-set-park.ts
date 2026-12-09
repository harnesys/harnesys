import { AskUserInterrupt } from '../../domain/errors.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { runGuard } from './run-guard.ts';

const PENDING_RESUME_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { approved: { type: 'boolean' } },
};

function pendingParkOf(result: unknown): AskUserInterrupt | null {
  if (result === null || typeof result !== 'object') {
    return null;
  }
  const value = result as { changeId?: unknown; status?: unknown };
  if (value.status !== 'pending_approval' || typeof value.changeId !== 'string') {
    return null;
  }
  return new AskUserInterrupt({
    prompt: "A capability change is waiting for the owner's decision.",
    source: 'agent_change',
    interruptId: value.changeId,
    resumeSchema: PENDING_RESUME_SCHEMA,
  });
}

/**
 * Runs a change-set tool and parks the run when the change needs owner approval. The interrupt
 * must escape the tool guard: the run ends here and the decision starts a new run.
 */
export async function runChangeSetTool<T>(run: () => Promise<T>): Promise<T | { error: string }> {
  const result = await runGuard(run);
  const park = pendingParkOf(result);
  if (park !== null) {
    throw park;
  }
  return result;
}
