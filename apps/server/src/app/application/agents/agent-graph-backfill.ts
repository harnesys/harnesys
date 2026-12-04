import {
  type AgentGenerationSettings,
  type AgentGraph,
  type AgentModelRef,
  firstModelNodeId,
  isModelBearingNode,
  type Node,
} from 'harnesys';
import { buildReactGraph } from './react-preset.ts';

export interface BackfillModelCoords {
  provider: string;
  model: string;
}

export interface AgentGraphBackfillRow {
  modelId: string;
  config: Record<string, unknown>;
}

export interface AgentGraphBackfillResult {
  config: Record<string, unknown>;
  modelRef: AgentModelRef | undefined;
}

type ModelNode = Extract<Node, { type: 'llm:generate' | 'control:route' }>;

const MODEL_GENERATION_KEYS = [
  'temperature',
  'topP',
  'frequencyPenalty',
  'presencePenalty',
  'seed',
  'maxTokens',
  'contextWindowTokens',
] as const;

export function backfillAgentGraphModels(
  row: AgentGraphBackfillRow,
  models: ReadonlyMap<string, BackfillModelCoords>,
): AgentGraphBackfillResult {
  const config = { ...row.config };
  const generation = objectOf(config.generation);
  const modelRef = modelRefOf(config, generation, models.get(row.modelId));
  const graph = graphOfConfig(config);
  if (modelRef !== undefined) {
    seedGraph(graph, modelRef);
    config.graphJson = graph;
  }
  stripAgentModelSettings(config, generation);
  return { config, modelRef };
}

function modelRefOf(
  config: Record<string, unknown>,
  generation: Record<string, unknown>,
  coords: BackfillModelCoords | undefined,
): AgentModelRef | undefined {
  if (coords === undefined) {
    return undefined;
  }
  const effort =
    typeof config.effort === 'string' && config.effort !== '' ? config.effort : undefined;
  const modelGeneration = pickModelGeneration(generation);
  return {
    provider: coords.provider,
    model: coords.model,
    ...(effort === undefined ? {} : { effort }),
    ...(Object.keys(modelGeneration).length === 0 ? {} : { generation: modelGeneration }),
  };
}

function graphOfConfig(config: Record<string, unknown>): AgentGraph {
  const raw = config.graphJson;
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as AgentGraph)
    : buildReactGraph();
}

function seedGraph(graph: AgentGraph, ref: AgentModelRef): void {
  for (const [id, node] of Object.entries(graph.nodes)) {
    if (!isModelBearingNode(node)) {
      continue;
    }
    graph.nodes[id] = mergeNodeModel(node, ref);
  }
  ensurePrimary(graph);
}

function mergeNodeModel(node: ModelNode, ref: AgentModelRef): ModelNode {
  const current = node.model;
  if (current === undefined) {
    return { ...node, model: ref };
  }
  if (typeof current === 'string') {
    return node;
  }
  return {
    ...node,
    model: {
      ...current,
      ...(current.effort === undefined && ref.effort !== undefined ? { effort: ref.effort } : {}),
      ...(current.generation === undefined && ref.generation !== undefined
        ? { generation: ref.generation }
        : {}),
    },
  };
}

function ensurePrimary(graph: AgentGraph): void {
  const current = graph.primary === undefined ? undefined : graph.nodes[graph.primary];
  if (current !== undefined && isModelBearingNode(current)) {
    return;
  }
  const primary = firstModelNodeId(graph);
  if (primary !== undefined) {
    graph.primary = primary;
  }
}

function stripAgentModelSettings(
  config: Record<string, unknown>,
  generation: Record<string, unknown>,
): void {
  delete config.effort;
  const runtimeGeneration = omitModelGeneration(generation);
  if (Object.keys(runtimeGeneration).length === 0) {
    delete config.generation;
  } else {
    config.generation = runtimeGeneration;
  }
}

function pickModelGeneration(generation: Record<string, unknown>): AgentGenerationSettings {
  const out: AgentGenerationSettings = {};
  for (const key of MODEL_GENERATION_KEYS) {
    const value = generation[key];
    if (value !== undefined) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

function omitModelGeneration(generation: Record<string, unknown>): Record<string, unknown> {
  const out = { ...generation };
  for (const key of MODEL_GENERATION_KEYS) {
    delete out[key];
  }
  return out;
}

function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
