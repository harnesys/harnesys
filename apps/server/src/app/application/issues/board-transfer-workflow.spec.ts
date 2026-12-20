import { describe, expect, test } from 'bun:test';
import type {
  BoardRuleInput,
  BoardTransferDocument,
  BoardTransferReferences,
  WorkflowCapabilities,
  WorkflowSpec,
} from '@harnesys/contracts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { PublishedWorkflowVersion } from '../../domain/issue/workflow-board.port.ts';
import { WorkflowDefinitionLookupPort } from '../../domain/issue/workflow-board.port.ts';
import {
  collectBoardRuleWorkflowIds,
  remapBoardRules,
} from './board-transfer-mapper.ts';
import { ExportIssueBoardUseCase } from './export-issue-board.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T00:00:00.000Z';
const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';
const VERSION_ID = '88888888-8888-4888-8888-888888888888';

const REFERENCES: BoardTransferReferences = {
  actors: [],
  agents: [],
  labels: [],
  departments: [],
  executionProfiles: [],
};

function workflowRule(): BoardRuleInput {
  return {
    trigger: { type: 'status_entered', statusKey: 'review' },
    conditions: [],
    guards: [],
    actions: [
      {
        type: 'run_workflow',
        step: 'audit',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        args: { strict: true },
        verdicts: ['pass'],
        phase: 'gate',
        comment: 'always',
      },
    ],
    position: 0,
    enabled: true,
  };
}

function board(rules: BoardRuleInput[]): IssueBoardRecord {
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
      { key: 'review', label: 'Review', category: 'started', order: 1, isEntry: false },
      { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
    ],
    rules: rules.map((rule, index) => ({
      ...rule,
      id: `11111111-1111-4111-8111-11111111111${index}`,
      createdByUserId: null,
      createdByActorId: null,
      createdAt: NOW,
    })),
  };
}

function version(): PublishedWorkflowVersion {
  return {
    workflowId: WORKFLOW_ID,
    versionId: VERSION_ID,
    versionNumber: 2,
    slug: 'audit',
    name: 'Audit',
    description: 'Audit card',
    tags: ['qa'],
    spec: {
      schemaVersion: 1,
      meta: { name: 'Audit', tags: ['qa'] },
      inputs: {},
      outputs: {},
      phases: [],
      graph: { nodes: [], edges: [] },
    } as WorkflowSpec,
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

class FakeLookup extends WorkflowDefinitionLookupPort {
  async resolvePublished(): Promise<PublishedWorkflowVersion | undefined> {
    return version();
  }
}

function exportUseCase(rules: BoardRuleInput[], lookup = new FakeLookup()) {
  return new ExportIssueBoardUseCase(
    { findById: async () => board(rules) } as never,
    { findById: async () => null } as never,
    { findById: async () => undefined } as never,
    { findById: async () => undefined } as never,
    { findById: async () => undefined } as never,
    { findById: async () => undefined } as never,
    lookup,
  );
}

describe('workflow board transfer', () => {
  test('collects referenced workflow ids and remaps workflowId/versionNumber', () => {
    const rules = [workflowRule()];
    expect(collectBoardRuleWorkflowIds(rules)).toEqual([WORKFLOW_ID]);
    const remapped = remapBoardRules({
      rules,
      references: REFERENCES,
      mapping: {
        actors: {},
        agents: {},
        labels: {},
        departments: {},
        executionProfiles: {},
        workflows: { [WORKFLOW_ID]: { mode: 'existing', workflowId: 'target-wf' } },
      },
      labelIds: new Map(),
      workflows: new Map([[WORKFLOW_ID, { workflowId: 'target-wf', versionNumber: 5 }]]),
      workflowNames: new Map([[WORKFLOW_ID, 'Audit']]),
    });
    expect(remapped[0]?.actions[0]).toEqual({
      type: 'run_workflow',
      step: 'audit',
      workflowId: 'target-wf',
      workflowVersion: 5,
      args: { strict: true },
      verdicts: ['pass'],
      phase: 'gate',
      comment: 'always',
    });
  });

  test('missing workflow mapping fails with an actionable diagnostic', () => {
    expect(() =>
      remapBoardRules({
        rules: [workflowRule()],
        references: REFERENCES,
        mapping: {
          actors: {},
          agents: {},
          labels: {},
          departments: {},
          executionProfiles: {},
        },
        labelIds: new Map(),
        workflows: new Map(),
        workflowNames: new Map([[WORKFLOW_ID, 'Audit']]),
      }),
    ).toThrow(/references workflow "Audit".*map it to an existing workflow/);
  });

  test('exports v1 for boards without workflow constructs and v2 with snapshots when workflows are used', async () => {
    const v1 = await exportUseCase([]).execute({ orgId: ORG, boardId: 'board-1' });
    expect(v1.version).toBe(1);
    expect('workflows' in v1).toBe(false);

    const v2 = await exportUseCase([workflowRule()]).execute({
      orgId: ORG,
      boardId: 'board-1',
    });
    expect(v2.version).toBe(2);
    expect(v2.version === 2 ? v2.workflows : []).toEqual([
      {
        id: WORKFLOW_ID,
        slug: 'audit',
        name: 'Audit',
        description: 'Audit card',
        tags: ['qa'],
        versionId: VERSION_ID,
        versionNumber: 2,
        spec: expect.any(Object),
        capabilities: expect.any(Object),
        contentHash: 'hash',
        publishedAt: NOW,
      },
    ]);
    expect((v2 as BoardTransferDocument).version).toBe(2);
  });
});
