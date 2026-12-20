import type { WorkflowNode } from '@harnesys/contracts';
import {
  renderTemplate,
  renderTemplatesDeep,
  resolveSubflowInputs,
  type CompiledWorkflowGraph,
  type WorkflowExpressionContext,
} from 'harnesys';

/**
 * Replay input context: keeps inputs/data variables and only steps that precede
 * the current node in the graph (or outer-scope steps), excluding later steps so
 * adding a later step does not change an earlier step's input hash.
 */
export function inputContextForNode(
  node: WorkflowNode,
  graph: CompiledWorkflowGraph,
  context: WorkflowExpressionContext,
): WorkflowExpressionContext {
  const orderIndex = new Map<string, number>();
  for (const [index, nodeId] of graph.order.entries()) {
    orderIndex.set(nodeId, index);
  }
  const currentIndex = orderIndex.get(node.id) ?? Number.MAX_SAFE_INTEGER;
  const steps: WorkflowExpressionContext['steps'] = {};
  for (const [nodeId, value] of Object.entries(context.steps)) {
    if (nodeId === node.id) {
      continue;
    }
    const index = orderIndex.get(nodeId);
    if (index === undefined || index < currentIndex) {
      steps[nodeId] = value;
    }
  }
  return { ...context, steps };
}

export function buildNodeInput(node: WorkflowNode, context: WorkflowExpressionContext): unknown {
  switch (node.type) {
    case 'agent':
      return renderTemplate(node.prompt, context);
    case 'script':
    case 'transform':
    case 'branch':
    case 'human':
    case 'wait':
      return contextSnapshot(context, node.id);
    case 'subflow':
      return resolveSubflowInputs(node, context);
    case 'issueOp':
      return renderTemplatesDeep(node.input, context);
    case 'notify':
      return {
        title: renderTemplate(node.title, context),
        text: renderTemplate(node.text, context),
        targets: node.targets,
      };
    case 'note':
      return { text: renderTemplate(node.text, context), level: node.level };
    case 'fail':
      return { code: node.code, message: renderTemplate(node.message, context), details: node.details };
    case 'start':
    case 'end':
      return null;
    default:
      return null;
  }
}

function contextSnapshot(
  context: WorkflowExpressionContext,
  excludeNodeId?: string,
): Record<string, unknown> {
  const steps: Record<string, unknown> = {};
  for (const [nodeId, value] of Object.entries(context.steps)) {
    if (nodeId !== excludeNodeId) {
      steps[nodeId] = value;
    }
  }
  return {
    inputs: context.inputs,
    steps,
    ...(context.item === undefined ? {} : { item: context.item }),
    ...(context.index === undefined ? {} : { index: context.index }),
    ...(context.items === undefined ? {} : { items: context.items }),
    ...(context.iteration === undefined ? {} : { iteration: context.iteration }),
  };
}
