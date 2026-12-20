import type { WorkflowNode } from '@harnesys/contracts';
import {
  computeStepInputHash,
  hashWorkflowValue,
  renderTemplate,
  promptCacheKeyOf,
  type CompiledWorkflowGraph,
  type WorkflowExpressionContext,
} from 'harnesys';
import { inputContextForNode } from './workflow-node-input.ts';

export function containerContextInput(context: WorkflowExpressionContext): Record<string, unknown> {
  return {
    inputs: context.inputs,
    steps: context.steps,
    ...(context.item === undefined ? {} : { item: context.item }),
    ...(context.index === undefined ? {} : { index: context.index }),
    ...(context.items === undefined ? {} : { items: context.items }),
    ...(context.iteration === undefined ? {} : { iteration: context.iteration }),
  };
}

export function containerInputHash(
  node: WorkflowNode,
  context: WorkflowExpressionContext,
  graph?: CompiledWorkflowGraph,
): { input: Record<string, unknown>; inputHash: string } {
  const filtered = graph === undefined ? context : inputContextForNode(node, graph, context);
  const input = containerContextInput(filtered);
  return { input, inputHash: computeStepInputHash({ node, input }) };
}

/** Prompt-cache key for a foreach item based on its rendered body agent prompts. */
export function foreachItemCacheKey(
  bodyNodes: readonly WorkflowNode[],
  itemContext: WorkflowExpressionContext,
): string {
  const keys: string[] = [];
  for (const node of bodyNodes) {
    if (node.type !== 'agent') {
      continue;
    }
    const promptKey = promptCacheKeyOf({
      agentId: node.agentId,
      ...(node.model === undefined ? {} : { model: node.model }),
      systemPrompt: renderTemplate(node.prompt, itemContext),
      toolNames: node.tools ?? [],
      toolRegistry: new Map(),
      ...(node.outputSchema === undefined ? {} : { outputSchema: node.outputSchema }),
    }).promptCacheKey;
    keys.push(
      hashWorkflowValue({
        promptKey,
        effort: node.effort ?? null,
        workspace: node.workspace ?? null,
      }),
    );
  }
  keys.sort();
  return keys.length === 0 ? 'no-agent' : keys.join('|');
}
