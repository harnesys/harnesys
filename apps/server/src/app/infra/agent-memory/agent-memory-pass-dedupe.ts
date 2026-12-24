import type { SemanticScope } from 'harnesys';
import type { MemoryDedupeMode, MemoryFactWrite } from '../../domain/agent/agent-memory.port.ts';
import type { OrgExecutor } from '../memory/org-memory-consolidation.store.ts';
import { nearestDuplicateInExecutor } from '../runtime/packs/org-semantic-queries.ts';

export interface PassDedupeOptions {
  mode: MemoryDedupeMode;
  threshold: number;
}

export interface PassFactContext {
  orgId: string;
  agentName: string;
  threadId?: string;
}

export async function resolvePassFact(
  executor: OrgExecutor,
  context: PassFactContext,
  fact: MemoryFactWrite,
  vector: { vector: number[]; model: string } | { error: string } | undefined,
  dedupe: PassDedupeOptions | undefined,
): Promise<MemoryFactWrite> {
  if (dedupe === undefined || dedupe.mode === 'off' || fact.action === 'update') {
    return fact;
  }
  if (vector === undefined || 'error' in vector) {
    return fact;
  }
  const threadId = fact.threadId ?? context.threadId;
  const duplicate = await nearestDuplicateInExecutor(
    executor,
    { orgId: context.orgId, agentName: context.agentName, threadId },
    {
      text: fact.text,
      scope: fact.scope as SemanticScope,
      threshold: dedupe.threshold,
      ...(threadId === undefined ? {} : { threadId }),
      ...(fact.key === undefined ? {} : { excludeKey: fact.key }),
    },
    vector,
  );
  if (duplicate === undefined) {
    return fact;
  }
  const originalSupersedes =
    fact.action === 'supersede' && fact.supersedes !== undefined && fact.supersedes !== duplicate.id
      ? fact.supersedes
      : undefined;
  return {
    ...fact,
    action: 'update',
    factId: duplicate.id,
    ...(originalSupersedes === undefined ? {} : { supersedes: originalSupersedes }),
  };
}
