import { describe, expect, test } from 'bun:test';
import { AutomationItemSchema, automationTargetKindOf } from './automations.ts';
import {
  BOARD_TRANSFER_FORMAT,
  BOARD_TRANSFER_VERSION,
  BOARD_TRANSFER_VERSION_V2,
  BoardImportMappingSchema,
  BoardTransferDocumentSchema,
  BoardTransferWorkflowSnapshotSchema,
} from './board-transfer.ts';
import { GetIssueResponseSchema } from './issue-board-ux.ts';
import { ImportIssueBoardBodySchema } from './issue-boards.ts';
import { IssueWorkflowRunPublicSchema } from './issues.ts';
import {
  DEFAULT_PUSH_NOTIFICATION_KINDS,
  NotificationKindSchema,
  NotificationRecordSchema,
  NotificationSourceKindSchema,
  UpdateUserNotificationChannelBodySchema,
} from './notifications.ts';
import { CreateThreadBodySchema, ThreadKindSchema } from './thread.ts';

const WORKFLOW_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const RULE_ID = '99999999-9999-4999-8999-999999999999';
const ORG_ID = '44444444-4444-4444-8444-444444444444';
const ISSUE_ID = '77777777-7777-4777-8777-777777777777';
const RUN_ID = '55555555-5555-4555-8555-555555555555';

function minimalSpec() {
  return {
    meta: { name: 'Gate' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    },
  };
}

function minimalBoard() {
  return {
    name: 'Board',
    maxRunsPerStatus: 10,
    maxConcurrentRuns: null,
    statuses: [
      { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
      { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
    ],
    rules: [],
    references: {
      actors: [],
      agents: [],
      labels: [],
      departments: [],
      executionProfiles: [],
    },
  };
}

function workflowSnapshot() {
  return {
    id: WORKFLOW_ID,
    slug: 'gate',
    name: 'Gate',
    versionId: VERSION_ID,
    versionNumber: 1,
    spec: minimalSpec(),
    capabilities: {},
    contentHash: 'sha256:abc',
    publishedAt: '2026-01-01T00:00:00Z',
  };
}

describe('board transfer v1 and v2', () => {
  test('v1 stays unchanged and v2 embeds workflow snapshots', () => {
    const v1 = {
      format: BOARD_TRANSFER_FORMAT,
      version: BOARD_TRANSFER_VERSION,
      exportedAt: '2026-01-01T00:00:00Z',
      board: minimalBoard(),
    };
    const parsedV1 = BoardTransferDocumentSchema.parse(v1);
    expect(parsedV1.version).toBe(1);
    expect(
      BoardTransferDocumentSchema.safeParse({
        ...v1,
        version: BOARD_TRANSFER_VERSION_V2,
        workflows: [workflowSnapshot()],
      }).success,
    ).toBe(true);
    const parsedV2 = BoardTransferDocumentSchema.parse({
      ...v1,
      version: BOARD_TRANSFER_VERSION_V2,
      workflows: [workflowSnapshot()],
    });
    expect(parsedV2.version === 2 && parsedV2.workflows.length).toBe(1);
    expect(
      BoardTransferWorkflowSnapshotSchema.safeParse({
        ...workflowSnapshot(),
        spec: { meta: { name: 'Bad' }, graph: { nodes: [], edges: [] } },
      }).success,
    ).toBe(false);
    expect(BoardTransferDocumentSchema.safeParse({ ...v1, version: 3 }).success).toBe(false);
    expect(
      BoardTransferDocumentSchema.safeParse({
        ...v1,
        version: BOARD_TRANSFER_VERSION_V2,
      }).success,
    ).toBe(true);
  });

  test('import body and mapping accept workflow snapshots and mappings', () => {
    const mapping = BoardImportMappingSchema.parse({
      actors: {},
      agents: {},
      labels: {},
      departments: {},
      executionProfiles: {},
      workflows: {
        [WORKFLOW_ID]: { mode: 'create', slug: 'gate', name: 'Gate' },
        [VERSION_ID]: { mode: 'existing', workflowId: WORKFLOW_ID, versionId: VERSION_ID },
      },
    });
    expect(mapping.workflows?.[WORKFLOW_ID]?.mode).toBe('create');
    expect(
      ImportIssueBoardBodySchema.safeParse({
        board: minimalBoard(),
        workflows: [workflowSnapshot()],
        mapping: {
          actors: {},
          agents: {},
          labels: {},
          departments: {},
          executionProfiles: {},
        },
      }).success,
    ).toBe(true);
  });
});

describe('issue workflow runs, notifications, automations and thread kind', () => {
  test('IssueWorkflowRunPublic parses and issue_get exposes workflowRuns at top level', () => {
    const run = IssueWorkflowRunPublicSchema.parse({
      id: ISSUE_ID,
      step: 'gate',
      ruleId: RULE_ID,
      phase: 'gate',
      workflowId: WORKFLOW_ID,
      workflowVersionId: VERSION_ID,
      runId: RUN_ID,
      requestedStatus: 'todo',
      status: 'completed',
      outcome: 'completed',
      verdict: 'approved',
      result: { approved: true },
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    expect(run.phase).toBe('gate');
    expect('workflowRuns' in GetIssueResponseSchema.shape).toBe(true);
    expect('workflowRuns' in (IssueWorkflowRunPublicSchema.shape as object)).toBe(false);
  });

  test('notifications accept workflow kinds and default push includes workflow', () => {
    expect(NotificationKindSchema.safeParse('workflow').success).toBe(true);
    expect(NotificationSourceKindSchema.safeParse('workflow_run').success).toBe(true);
    expect(DEFAULT_PUSH_NOTIFICATION_KINDS).toContain('workflow');
    expect(
      UpdateUserNotificationChannelBodySchema.safeParse({ enabledKinds: ['workflow'] }).success,
    ).toBe(true);
    expect(
      NotificationRecordSchema.parse({
        id: ISSUE_ID,
        orgId: ORG_ID,
        channel: 'inbox',
        title: 'Workflow finished',
        text: 'Done',
        createdAt: '2026-01-01T00:00:00Z',
        kind: 'workflow',
        sourceKind: 'workflow_run',
        sourceId: RUN_ID,
      }).sourceKind,
    ).toBe('workflow_run');
  });

  test('automation target kind and thread kind include workflow', () => {
    expect(automationTargetKindOf('workflow')).toBe('workflow');
    expect(automationTargetKindOf('unknown')).toBe('thread');
    const item = AutomationItemSchema.parse({
      id: 'automation-1',
      orgId: ORG_ID,
      integrationId: 'platform',
      kind: 'schedule.cron',
      label: 'Nightly',
      status: 'active',
      connection: { required: false, connected: true },
      updatedAt: '2026-01-01T00:00:00Z',
      targetKind: 'workflow',
    });
    expect(item.targetKind).toBe('workflow');
    expect(ThreadKindSchema.safeParse('workflow').success).toBe(true);
    expect(CreateThreadBodySchema.safeParse({ kind: 'workflow', title: 'Hidden' }).success).toBe(
      false,
    );
  });
});
