import {
  type AgentNode,
  type WorkflowCapabilities,
  WorkflowCapabilitiesSchema,
  type WorkflowNode,
  type WorkflowSpec,
  type WorkflowWorkspaceRef,
} from '@harnesys/contracts';
import { collectWorkflowNodes } from './workflow-spec-graph.ts';

interface CapabilityAccumulator {
  agents: Map<string, Set<string>>;
  tools: Set<string>;
  subflowWorkflowIds: Set<string>;
  usesScripts: boolean;
  usesHttp: boolean;
  usesTools: boolean;
  usesIssueOps: boolean;
  usesNotify: boolean;
  usesHuman: boolean;
  usesWorktrees: boolean;
}

function usesWorktree(ref: WorkflowWorkspaceRef | undefined): boolean {
  return ref?.kind === 'worktree' || ref?.kind === 'worktree-per-item';
}

function recordAgent(acc: CapabilityAccumulator, node: AgentNode): void {
  const nodeIds = acc.agents.get(node.agentId) ?? new Set<string>();
  nodeIds.add(node.id);
  acc.agents.set(node.agentId, nodeIds);
  for (const tool of node.tools ?? []) {
    acc.tools.add(tool);
  }
  acc.usesWorktrees = acc.usesWorktrees || usesWorktree(node.workspace);
}

function recordNode(acc: CapabilityAccumulator, node: WorkflowNode): void {
  if (node.worktreePolicy !== undefined) {
    acc.usesWorktrees = true;
  }
  switch (node.type) {
    case 'agent':
      recordAgent(acc, node);
      break;
    case 'llm':
      if (node.tools !== undefined && node.tools.length > 0) {
        acc.usesTools = true;
        for (const tool of node.tools) {
          acc.tools.add(tool);
        }
      }
      break;
    case 'script':
      acc.usesScripts = true;
      acc.usesWorktrees = acc.usesWorktrees || usesWorktree(node.workspace);
      break;
    case 'http':
      acc.usesHttp = true;
      break;
    case 'tool':
      acc.usesTools = true;
      acc.tools.add(node.name);
      break;
    case 'foreach':
      acc.usesWorktrees = acc.usesWorktrees || usesWorktree(node.workspace);
      break;
    case 'issueOp':
      acc.usesIssueOps = true;
      break;
    case 'notify':
      acc.usesNotify = true;
      break;
    case 'human':
      acc.usesHuman = true;
      break;
    case 'subflow':
      acc.subflowWorkflowIds.add(node.workflowId);
      break;
    default:
      break;
  }
}

function emptyAccumulator(): CapabilityAccumulator {
  return {
    agents: new Map(),
    tools: new Set(),
    subflowWorkflowIds: new Set(),
    usesScripts: false,
    usesHttp: false,
    usesTools: false,
    usesIssueOps: false,
    usesNotify: false,
    usesHuman: false,
    usesWorktrees: false,
  };
}

export function deriveWorkflowCapabilities(spec: WorkflowSpec): WorkflowCapabilities {
  const acc = emptyAccumulator();
  for (const node of collectWorkflowNodes(spec.graph)) {
    recordNode(acc, node);
  }
  return WorkflowCapabilitiesSchema.parse({
    agents: [...acc.agents.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([agentId, nodeIds]) => ({
        agentId,
        nodeIds: [...nodeIds].sort(),
      })),
    tools: [...acc.tools].sort(),
    usesScripts: acc.usesScripts,
    usesHttp: acc.usesHttp,
    usesTools: acc.usesTools,
    usesIssueOps: acc.usesIssueOps,
    usesNotify: acc.usesNotify,
    usesHuman: acc.usesHuman,
    usesWorktrees: acc.usesWorktrees,
    usesSubflows: acc.subflowWorkflowIds.size > 0,
    subflowWorkflowIds: [...acc.subflowWorkflowIds].sort(),
  });
}
