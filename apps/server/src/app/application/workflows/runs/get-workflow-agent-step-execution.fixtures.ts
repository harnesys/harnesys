import type { WorkflowNode, WorkflowSpec } from '@harnesys/contracts';
import type { ThreadRecord } from '../../../domain/thread/thread.ts';
import { AGENT_ID, edge, endNode, makeSpec, startNode } from './workflow-spec.fixtures.ts';

export { AGENT_ID };

export const PATH_KEY = 'root/agent:research';

export function specWithAgent(node: WorkflowNode): WorkflowSpec {
  return makeSpec({
    inputs: { type: 'object' },
    nodes: [startNode(), node, endNode()],
    edges: [edge('start', node.id), edge(node.id, 'end')],
  });
}

export function agentNode(overrides: Partial<Extract<WorkflowNode, { type: 'agent' }>> = {}) {
  return {
    id: 'research',
    type: 'agent' as const,
    agentId: AGENT_ID,
    prompt: 'Research the topic',
    ...overrides,
  };
}

export function threadOf(
  id: string,
  orgId: string,
  metadata: Record<string, unknown> = {},
): ThreadRecord {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    orgId,
    title: 'hidden',
    kind: 'workflow',
    visibility: 'members',
    dmKey: null,
    autoReplyAgentId: null,
    policy: { version: 2, historyMode: 'none', responderMode: 'mention' },
    lastThreadSeq: 0,
    conversationCount: 0,
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: { hidden: true, ...metadata },
    runProfileId: null,
    workspaceRef: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
