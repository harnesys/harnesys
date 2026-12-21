import type {
  DecisionQuestions,
  WorkflowNode,
} from '@harnesys/contracts';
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
  const descendantNodeIds = new Set<string>();
  collectDescendantNodeIds(graph, descendantNodeIds);
  const steps: WorkflowExpressionContext['steps'] = {};
  for (const [nodeId, value] of Object.entries(context.steps)) {
    if (nodeId === node.id) {
      continue;
    }
    const index = orderIndex.get(nodeId);
    if (index !== undefined) {
      if (index < currentIndex) {
        steps[nodeId] = value;
      }
      continue;
    }
    // Outer-scope steps stay visible to body nodes, but steps from nested container
    // graphs are not part of this graph's input snapshot.
    if (!descendantNodeIds.has(nodeId)) {
      steps[nodeId] = value;
    }
  }
  return { ...context, steps };
}

function collectDescendantNodeIds(graph: CompiledWorkflowGraph, out: Set<string>): void {
  for (const compiled of Object.values(graph.nodes)) {
    if (compiled.body !== undefined) {
      collectGraphNodeIds(compiled.body, out);
    }
    if (compiled.branches !== undefined) {
      for (const branch of compiled.branches) {
        collectGraphNodeIds(branch.graph, out);
      }
    }
  }
}

function collectGraphNodeIds(graph: CompiledWorkflowGraph, out: Set<string>): void {
  for (const nodeId of Object.keys(graph.nodes)) {
    out.add(nodeId);
  }
  collectDescendantNodeIds(graph, out);
}

export function buildNodeInput(node: WorkflowNode, context: WorkflowExpressionContext): unknown {
  switch (node.type) {
    case 'agent':
      return renderTemplate(node.prompt, context);
    case 'decision':
      return buildDecisionInput(node, context);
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

function buildDecisionInput(
  node: Extract<WorkflowNode, { type: 'decision' }>,
  context: WorkflowExpressionContext,
): Record<string, unknown> {
  const state =
    typeof node.state === 'string'
      ? renderTemplate(node.state, context)
      : (renderTemplatesDeep(node.state, context) as Record<string, unknown>);
  const images =
    node.images === undefined
      ? undefined
      : node.images.map((image) => renderTemplate(image, context));
  const questions = renderDecisionQuestions(node.questions, context);
  return {
    state,
    ...(images === undefined ? {} : { images }),
    questions,
    ...(node.model === undefined ? {} : { model: node.model }),
  };
}

function renderDecisionQuestions(
  questions: DecisionQuestions,
  context: WorkflowExpressionContext,
): DecisionQuestions {
  const rendered: DecisionQuestions = {};
  for (const [questionId, question] of Object.entries(questions)) {
    const instructions = renderTemplate(question.instructions, context);
    switch (question.type) {
      case 'boolean':
        rendered[questionId] = {
          type: 'boolean',
          instructions,
          ...(question.criteria === undefined
            ? {}
            : {
                criteria: {
                  ...(question.criteria.true === undefined
                    ? {}
                    : { true: renderTemplate(question.criteria.true, context) }),
                  ...(question.criteria.false === undefined
                    ? {}
                    : { false: renderTemplate(question.criteria.false, context) }),
                },
              }),
        };
        break;
      case 'choice': {
        const criteria: Record<string, string> = {};
        for (const [optionKey, description] of Object.entries(question.criteria)) {
          criteria[optionKey] = renderTemplate(description, context);
        }
        rendered[questionId] = { type: 'choice', instructions, criteria };
        break;
      }
      case 'score':
        rendered[questionId] = {
          type: 'score',
          instructions,
          criteria: question.criteria.map((level) => renderTemplate(level, context)),
        };
        break;
      case 'box':
        rendered[questionId] = { type: 'box', instructions };
        break;
    }
  }
  return rendered;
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
