import type { WorkflowNode } from '@harnesys/contracts';
import type { ForeachItem } from 'harnesys';
import { promptCacheKeyOf } from 'harnesys';

/**
 * Stable prompt-cache grouping key for agent steps inside a fan-out body.
 * Mirrors the RT prompt prefix key (agent/model/prompt/tools/outputSchema/workspace)
 * without changing the tool set handed to the agent.
 */
export function agentStepPromptCacheKey(node: WorkflowNode): string | undefined {
  if (node.type !== 'agent') {
    return undefined;
  }
  return promptCacheKeyOf({
    agentId: node.agentId,
    ...(node.model === undefined ? {} : { model: node.model }),
    systemPrompt: node.prompt,
    toolNames: node.tools ?? [],
    toolRegistry: new Map(),
    ...(node.outputSchema === undefined ? {} : { outputSchema: node.outputSchema }),
  }).promptCacheKey;
}

/** Cache key signature across the agent nodes of a foreach body graph. */
export function foreachBodyCacheKey(nodes: readonly WorkflowNode[]): string {
  const keys = nodes
    .map(agentStepPromptCacheKey)
    .filter((key): key is string => key !== undefined)
    .sort();
  return keys.length === 0 ? 'no-agent' : keys.join('|');
}

/**
 * Orders fan-out items by prompt-cache group in staggered rounds: the first item
 * of every group starts first, then the second item of every group, etc. Items
 * within a group keep their original index order and the final order is
 * deterministic for a given plan.
 */
export function orderItemsForPromptCache(
  items: readonly ForeachItem[],
  cacheKeyOf: (item: ForeachItem) => string,
): ForeachItem[] {
  const groups = new Map<string, ForeachItem[]>();
  for (const item of items) {
    const key = cacheKeyOf(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const orderedKeys = [...groups.keys()].sort((left, right) => {
    const leftFirst = groups.get(left)?.[0]?.index ?? Number.MAX_SAFE_INTEGER;
    const rightFirst = groups.get(right)?.[0]?.index ?? Number.MAX_SAFE_INTEGER;
    return leftFirst - rightFirst || left.localeCompare(right);
  });
  const result: ForeachItem[] = [];
  let round = 0;
  let added = true;
  while (added) {
    added = false;
    for (const key of orderedKeys) {
      const group = groups.get(key) ?? [];
      const item = group[round];
      if (item !== undefined) {
        result.push(item);
        added = true;
      }
    }
    round += 1;
  }
  return result;
}
