import type { WorkflowCapabilities, WorkflowSpec } from '@harnesys/contracts';
import {
  AGENT_ID,
  edge,
  endNode,
  makeSpec,
  startNode,
} from '../../application/workflows/runs/workflow-spec.fixtures.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import {
  type PublishedWorkflowVersion,
  WorkflowDefinitionLookupPort,
} from '../../domain/issue/workflow-board.port.ts';
import { WORKFLOW_ID } from './workflow-issue-s10.fixtures.ts';

export const ORG_ID = 'org-1';
export const NOW = '2026-01-01T00:00:00.000Z';

export function issueRecord(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG_ID,
    boardId: 'board-1',
    title: 'Fix the bug',
    description: 'Details',
    statusKey: 'review',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function s10Spec(): WorkflowSpec {
  return makeSpec({
    name: 'Issue audit pipeline',
    inputs: {
      type: 'object',
      properties: {
        issue: { type: 'object' },
        args: { type: 'object' },
        verdict: { type: 'string' },
      },
      required: ['issue'],
    },
    outputs: {
      type: 'object',
      properties: {
        verdict: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['verdict', 'summary'],
    },
    nodes: [
      startNode(),
      {
        id: 'agent',
        type: 'agent',
        agentId: AGENT_ID,
        prompt: 'Inspect {{ inputs.issue.title }}',
      },
      {
        id: 'decide',
        type: 'transform',
        code: [
          'const args = inputs.args || {};',
          "const verdict = args.verdict || inputs.verdict || 'pass';",
          'const issue = inputs.issue || {};',
          "return { verdict: verdict, summary: String(issue.title || '') };",
        ].join(' '),
      },
      endNode('end', {
        verdict: '{{ steps.decide.output.verdict }}',
        summary: '{{ steps.decide.output.summary }}',
      }),
    ],
    edges: [edge('start', 'agent'), edge('agent', 'decide'), edge('decide', 'end')],
  });
}

export class StaticLookup extends WorkflowDefinitionLookupPort {
  constructor(readonly versionId: string) {
    super();
  }

  async resolvePublished(): Promise<PublishedWorkflowVersion | undefined> {
    return {
      workflowId: WORKFLOW_ID,
      versionId: this.versionId,
      versionNumber: 1,
      slug: 'issue-audit',
      name: 'Issue audit',
      tags: [],
      spec: s10Spec(),
      outputSchema: {},
      capabilities: {
        agents: [],
        tools: [],
        usesScripts: false,
        usesIssueOps: false,
        usesNotify: false,
        usesHuman: false,
        usesWorktrees: false,
        usesSubflows: false,
        subflowWorkflowIds: [],
      } as WorkflowCapabilities,
      contentHash: 'hash',
      publishedAt: NOW,
    };
  }
}
