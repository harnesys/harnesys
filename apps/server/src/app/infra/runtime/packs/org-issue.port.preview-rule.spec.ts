import { describe, expect, test } from 'bun:test';
import type { BoardRuleInput, BoardRulePreview } from '@harnesys/contracts';
import { ExecuteWorkerOrgOperationUseCase } from '../../../application/fleet/execute-worker-org-operation.use-case.ts';
import { PreviewBoardRulesUseCase } from '../../../application/issues/preview-board-rules.use-case.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import type { IssueBoardRecord } from '../../../domain/issue/board.ts';
import type { IssueRecord } from '../../../domain/issue/issue.ts';
import type { RuleDirectorySnapshot } from '../../../domain/issue/rule-targets.ts';
import { issueToolsDeps, setIssueToolsDeps } from './issue-tools.holder.ts';
import type { OrgIssueDeps } from './org-issue.port.ts';
import { OrgIssuePort } from './org-issue.port.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';
const RULE_ID = '55555555-5555-4555-8555-555555555555';
const SCOPE = {
  orgId: ORG,
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function actor(id: string, kind: 'user' | 'agent'): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId: `${kind}-${id}`,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const CODER = actor('actor-coder', 'agent');
const OWNER = actor('actor-owner', 'user');

function board(): IssueBoardRecord {
  return {
    id: 'board-1',
    orgId: ORG,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
      { key: 'review', label: 'Review', category: 'started', order: 2, isEntry: false },
    ],
    rules: [],
  };
}

function issue(): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix',
    description: '',
    statusKey: 'doing',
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

const snapshot: RuleDirectorySnapshot = {
  actors: [CODER, OWNER],
  agents: [
    {
      id: 'agent-actor-coder',
      orgId: ORG,
      name: 'Coder',
      role: 'coder',
      instructions: '',
      budgetUsdDaily: null,
      level: 'top',
      parentId: null,
      departmentId: null,
      ownerActorId: null,
      executionProfileId: null,
      status: 'active',
      sharedSourceIds: [],
      sourceLevels: {},
      secretNames: [],
      skills: [],
      mcpServers: [],
      enabledPlugins: {},
      defaultModeId: null,
      config: {},
      hooks: [],
      createdAt: NOW,
      updatedAt: NOW,
    },
  ],
  departments: [],
  memberships: [],
  orgRoleActorIds: { owner: [OWNER.id], admin: [] },
};

const RULE: BoardRuleInput = {
  name: 'review pickup',
  trigger: { type: 'status_entered', statusKey: 'review' },
  conditions: [],
  guards: [],
  actions: [
    { type: 'assign', target: { kind: 'actor', actorId: CODER.id } },
    { type: 'notify', targets: [{ targetKind: 'org-role', role: 'owner' }], text: 'reviewing' },
  ],
  position: 0,
  enabled: true,
};

function realPreviewUseCase(updates: IssueRecord[]): PreviewBoardRulesUseCase {
  return new PreviewBoardRulesUseCase(
    { findById: async () => board() } as never,
    {
      findById: async (_orgId: string, issueId: string) => (issueId === 'issue-1' ? issue() : null),
      update: async (_orgId: string, _issueId: string, patch: Partial<IssueRecord>) => {
        const updated = { ...issue(), ...patch };
        updates.push(updated);
        return updated;
      },
    } as never,
    { listByOrg: async () => [] } as never,
    { listAll: async () => [] } as never,
    { snapshot: async () => snapshot } as never,
    {
      findById: async (_orgId: string, actorId: string) =>
        [CODER, OWNER].find((row) => row.id === actorId) ?? null,
    } as never,
    { resolveTargetActor: async () => CODER } as never,
    { findActiveByIssue: async () => null } as never,
    { getAttemptsSnapshot: async () => ({ status: 0, assignee: 0, byRule: {} }) } as never,
    {} as never,
    { get: () => ({ id: 'host-1', name: 'local', listen: '127.0.0.1:0', token: 't' }) } as never,
    {} as never,
    { findById: async () => null, findDefaultSource: async () => null } as never,
    {} as never,
    {} as never,
  );
}

function unusedUseCase(): { execute(input: never): Promise<never> } {
  return {
    execute() {
      throw new Error('not used by this spec');
    },
  };
}

function orgDeps(previewBoardRules: Pick<PreviewBoardRulesUseCase, 'execute'>): OrgIssueDeps {
  return {
    createBoard: unusedUseCase(),
    updateBoard: unusedUseCase(),
    addBoardStatus: unusedUseCase(),
    updateBoardStatus: unusedUseCase(),
    removeBoardStatus: unusedUseCase(),
    reorderBoardStatuses: unusedUseCase(),
    setBoardArchive: unusedUseCase(),
    deleteBoard: unusedUseCase(),
    saveBoardRule: unusedUseCase(),
    removeBoardRule: unusedUseCase(),
    setBoardWatchdog: unusedUseCase(),
    listBoards: unusedUseCase(),
    listSources: unusedUseCase(),
    listIssues: unusedUseCase(),
    getIssue: unusedUseCase(),
    createIssue: unusedUseCase(),
    updateIssue: unusedUseCase(),
    setIssueArchive: unusedUseCase(),
    updateStatus: unusedUseCase(),
    assignIssue: unusedUseCase(),
    escalateIssue: unusedUseCase(),
    nudgeIssue: unusedUseCase(),
    previewBoardRules,
    redispatchIssue: unusedUseCase(),
    addComment: unusedUseCase(),
    recordIssueVerdict: unusedUseCase(),
    addDependency: unusedUseCase(),
    removeDependency: unusedUseCase(),
    addSourceAttachment: unusedUseCase(),
    listLabels: unusedUseCase(),
    createLabel: unusedUseCase(),
    deleteLabel: unusedUseCase(),
  };
}

const WORKER_PREVIEW: BoardRulePreview = {
  ruleId: null,
  matchedRuleIds: [],
  skippedRules: [],
  assignee: null,
  executionProfileId: null,
  targetStatusKey: 'doing',
  finalStatusKey: 'doing',
  addLabelIds: [],
  removeLabelIds: [],
  unassign: false,
  notifications: [],
  stopped: false,
  dispatch: 'none',
};

describe('board rule preview plumbing', () => {
  test('OrgIssuePort.previewBoardRule delegates the rule payload to the use case', async () => {
    const captured: unknown[] = [];
    const response = { preview: WORKER_PREVIEW };
    const port = new OrgIssuePort(
      orgDeps({
        execute: async (request) => {
          captured.push(request);
          return response;
        },
      }),
    );
    const result = await port.previewBoardRule(SCOPE, 'board-1', 'issue-1', RULE, RULE_ID);
    expect(captured).toEqual([
      {
        orgId: ORG,
        boardId: 'board-1',
        issueId: 'issue-1',
        actorAgentId: SCOPE.agentId,
        rule: RULE,
        ruleId: RULE_ID,
      },
    ]);
    expect(result).toEqual(WORKER_PREVIEW);
  });

  test('worker op issue.previewBoardRule returns the same projection as the direct use case and writes nothing', async () => {
    const updates: IssueRecord[] = [];
    const useCase = realPreviewUseCase(updates);
    const previous = issueToolsDeps();
    setIssueToolsDeps(orgDeps(useCase));
    try {
      const direct = await useCase.execute({
        orgId: ORG,
        boardId: 'board-1',
        issueId: 'issue-1',
        actorAgentId: SCOPE.agentId,
        rule: RULE,
        ruleId: RULE_ID,
      });
      const workerOp = new ExecuteWorkerOrgOperationUseCase(
        { findByTokenHash: async () => ({ id: 'node-1', orgId: ORG }) } as never,
        {
          findByRun: async () => ({
            nodeId: 'node-1',
            doneAt: null,
            leaseUntil: '2999-01-01T00:00:00.000Z',
          }),
        } as never,
        {
          find: async () => null,
          save: async (_org: string, _run: string, _op: string, result: unknown) => result,
        } as never,
        {
          lifecycle: async () => ({
            get: async () => ({ agentId: SCOPE.agentId, threadId: SCOPE.threadId }),
          }),
        } as never,
        { findByRef: async () => null } as never,
      );
      const response = await workerOp.execute({
        orgId: ORG,
        bearerToken: 'node-token',
        body: {
          runId: 'run-1',
          operationId: 'op-1',
          operation: {
            kind: 'issue.previewBoardRule',
            issueId: 'issue-1',
            boardId: 'board-1',
            body: { rule: RULE, ruleId: RULE_ID },
          },
        },
      });
      expect(response.result).toEqual(direct.preview);
      expect(updates).toHaveLength(0);
    } finally {
      setIssueToolsDeps(previous as OrgIssueDeps);
    }
  });
});
