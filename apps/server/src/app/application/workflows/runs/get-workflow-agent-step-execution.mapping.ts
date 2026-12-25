import type {
  AgentNode,
  WorkflowAgentExecutionModel,
  WorkflowNode,
  WorkflowSpec,
} from '@harnesys/contracts';
import { isToolPolicyKey, type SessionEvent } from 'harnesys';
import type { AgentRecord } from '../../../domain/agent/agent.ts';
import { collectWorkflowNodes } from '../../../domain/workflow/definition/workflow-spec-graph.ts';

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function nonNegativeInt(value: unknown): number {
  const num = finiteNumber(value);
  return num === undefined ? 0 : Math.max(0, Math.round(num));
}

export function nullableNumber(value: unknown): number | null {
  return finiteNumber(value) ?? null;
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function eventRecordOf(event: SessionEvent): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event)) {
    record[key] = value;
  }
  return record;
}

function modelOfNode(value: unknown): WorkflowAgentExecutionModel | null {
  if (!isRecord(value)) {
    return null;
  }
  const raw = value.model;
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    const slash = trimmed.indexOf('/');
    if (slash > 0 && slash < trimmed.length - 1) {
      return {
        provider: trimmed.slice(0, slash),
        model: trimmed.slice(slash + 1),
        effort: null,
      };
    }
    return { provider: null, model: trimmed, effort: null };
  }
  if (isRecord(raw)) {
    const provider = nonEmptyString(raw.provider);
    const model = nonEmptyString(raw.model);
    const effort = nonEmptyString(raw.effort);
    if (provider === null && model === null && effort === null) {
      return null;
    }
    return { provider, model, effort };
  }
  return null;
}

function graphNodeEntries(rawGraph: unknown): {
  primary: string | null;
  entries: Array<[string, unknown]>;
} {
  if (!isRecord(rawGraph)) {
    return { primary: null, entries: [] };
  }
  const primary = nonEmptyString(rawGraph.primary);
  const nodes = rawGraph.nodes;
  if (Array.isArray(nodes)) {
    return {
      primary,
      entries: nodes.map((node, index) => {
        const id =
          isRecord(node) && typeof node.id === 'string' && node.id ? node.id : String(index);
        return [id, node];
      }),
    };
  }
  if (isRecord(nodes)) {
    return { primary, entries: Object.entries(nodes) };
  }
  return { primary, entries: [] };
}

export function baseModelFromConfig(
  config: Record<string, unknown>,
): WorkflowAgentExecutionModel | null {
  const graph = graphNodeEntries(config.graphJson);
  const byId = new Map(graph.entries);
  if (graph.primary !== null) {
    const fromPrimary = modelOfNode(byId.get(graph.primary));
    if (fromPrimary !== null) {
      return fromPrimary;
    }
  }
  const fromThink = modelOfNode(byId.get('think'));
  if (fromThink !== null) {
    return fromThink;
  }
  for (const [, node] of graph.entries) {
    if (isRecord(node) && node.type === 'llm:generate') {
      const ref = modelOfNode(node);
      if (ref !== null) {
        return ref;
      }
    }
  }
  for (const [, node] of graph.entries) {
    const ref = modelOfNode(node);
    if (ref !== null) {
      return ref;
    }
  }
  return null;
}

export function effectiveModelOf(
  base: WorkflowAgentExecutionModel | null,
  node: AgentNode,
): WorkflowAgentExecutionModel | null {
  let provider = base?.provider ?? null;
  let model = base?.model ?? null;
  let effort = base?.effort ?? null;
  if (typeof node.model === 'string' && node.model.length > 0) {
    const slash = node.model.indexOf('/');
    if (slash > 0 && slash < node.model.length - 1) {
      provider = node.model.slice(0, slash);
      model = node.model.slice(slash + 1);
    } else {
      model = node.model;
    }
  }
  effort = node.effort ?? effort;
  if (provider === null && model === null && effort === null) {
    return null;
  }
  return { provider, model, effort };
}

function permissionRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, gate] of Object.entries(value)) {
    if (isToolPolicyKey(key) && typeof gate === 'string') {
      out[key] = gate;
    }
  }
  return out;
}

export function effectivePermissionsOf(
  agent: AgentRecord | undefined,
  node: AgentNode,
): Record<string, string> {
  const out: Record<string, string> = agent
    ? permissionRecord(agent.config.permissionsJson ?? agent.config.permissions)
    : {};
  for (const key of node.permissions?.allow ?? []) {
    out[key] = 'allow';
  }
  for (const key of node.permissions?.deny ?? []) {
    out[key] = 'deny';
  }
  return out;
}

export function effectiveToolsOf(
  declaredRaw: string[] | undefined,
  agentFound: boolean,
  node: AgentNode,
  disabledTools: ReadonlySet<string>,
): string[] {
  const nodeTools = node.tools;
  let base: string[];
  if (declaredRaw !== undefined) {
    base = declaredRaw;
  } else if (agentFound) {
    base = nodeTools ?? [];
  } else {
    base = [];
  }
  let effective = base;
  if (nodeTools !== undefined) {
    const allowed = new Set(nodeTools);
    effective = effective.filter((name) => allowed.has(name));
  }
  return effective.filter((name) => !disabledTools.has(name));
}

export function agentNodeOf(
  version: { spec: WorkflowSpec } | undefined,
  nodeId: string | undefined,
): WorkflowNode | undefined {
  if (version === undefined || nodeId === undefined || nodeId.length === 0) {
    return undefined;
  }
  return collectWorkflowNodes(version.spec.graph).find(
    (node): node is WorkflowNode => node.id === nodeId,
  );
}

export function nodeIdFromPathKey(pathKey: string): string | undefined {
  const slash = pathKey.lastIndexOf('/');
  const segment = slash === -1 ? pathKey : pathKey.slice(slash + 1);
  if (!segment.startsWith('agent:')) {
    return undefined;
  }
  const nodeId = segment.slice('agent:'.length);
  return nodeId.length > 0 ? nodeId : undefined;
}

export function disabledToolsOfMetadata(metadata: Record<string, unknown> | undefined): string[] {
  if (!isRecord(metadata)) {
    return [];
  }
  const workflowStep = metadata.workflowStep;
  if (!isRecord(workflowStep)) {
    return [];
  }
  const collect = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  const direct = collect(workflowStep.disabledTools);
  const nested = isRecord(workflowStep.capabilities)
    ? collect(workflowStep.capabilities.disabledTools)
    : [];
  return [...new Set([...direct, ...nested])];
}
