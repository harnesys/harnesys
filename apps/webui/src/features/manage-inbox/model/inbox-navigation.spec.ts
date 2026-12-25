import { describe, expect, test } from 'bun:test';
import type { WorkflowHumanTask } from '@harnesys/contracts';
import {
  inboxItemHasSubject,
  pickWorkflowHumanTask,
  workflowHumanTaskIdFromItem,
  workflowIdFromNotificationFields,
  workflowRunSubjectHref,
} from './inbox-navigation';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';

describe('inbox navigation helpers', () => {
  test('extracts workflow id from notification fields', () => {
    expect(
      workflowIdFromNotificationFields([
        { label: 'Workflow', value: WORKFLOW_ID },
        { label: 'Status', value: 'running' },
      ]),
    ).toBe(WORKFLOW_ID);
    expect(
      workflowIdFromNotificationFields([{ label: 'Workflow', value: 'not-a-uuid' }]),
    ).toBeNull();
    expect(workflowIdFromNotificationFields([{ label: 'Run', value: WORKFLOW_ID }])).toBeNull();
  });

  test('builds workflow run subject href from explicit href or workflow id field', () => {
    expect(
      workflowRunSubjectHref('org-1', {
        sourceKind: 'workflow_run',
        sourceId: 'run-1',
        fields: [{ label: 'Run', value: 'run-1', href: '/custom/run' }],
      }),
    ).toBe('/custom/run');
    expect(
      workflowRunSubjectHref('org-1', {
        sourceKind: 'workflow_run',
        sourceId: 'run-1',
        fields: [{ label: 'Workflow', value: WORKFLOW_ID }],
      }),
    ).toBe(`/o/org-1/workflows/${WORKFLOW_ID}/runs/run-1`);
    expect(
      workflowRunSubjectHref('org-1', {
        sourceKind: 'workflow_run',
        sourceId: 'run-1',
        fields: [],
      }),
    ).toBeNull();
    expect(
      workflowRunSubjectHref('org-1', {
        sourceKind: 'thread',
        sourceId: 'run-1',
        fields: [{ label: 'Workflow', value: WORKFLOW_ID }],
      }),
    ).toBeNull();
  });

  test('marks workflow run items and approvals as subjects', () => {
    expect(
      inboxItemHasSubject({ kind: 'workflow', sourceKind: 'workflow_run', sourceId: 'run-1' }),
    ).toBe(true);
    expect(
      inboxItemHasSubject({ kind: 'workflow', sourceKind: 'workflow_run', sourceId: null }),
    ).toBe(false);
    expect(inboxItemHasSubject({ kind: 'approval', sourceKind: null, sourceId: null })).toBe(true);
    expect(inboxItemHasSubject({ kind: 'system', sourceKind: 'system', sourceId: 'x' })).toBe(
      false,
    );
    expect(inboxItemHasSubject({ kind: 'feed', sourceKind: 'feed', sourceId: 'entry-1' })).toBe(
      true,
    );
  });
});

const TASK_ID = '22222222-2222-4222-8222-222222222222';
const RUN_ID = '33333333-3333-4333-8333-333333333333';

function humanTask(overrides: Partial<WorkflowHumanTask> = {}): WorkflowHumanTask {
  return {
    id: TASK_ID,
    orgId: 'org-1',
    runId: RUN_ID,
    stepId: 'step-1',
    kind: 'approval',
    payload: { title: 'Approve deploy', allowAttachments: false },
    status: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('workflow human task inbox helpers', () => {
  test('extracts task id from explicit task field or href', () => {
    expect(
      workflowHumanTaskIdFromItem({
        sourceKind: 'workflow_run',
        sourceId: RUN_ID,
        fields: [{ label: 'Human task', value: TASK_ID }],
      }),
    ).toBe(TASK_ID);
    expect(
      workflowHumanTaskIdFromItem({
        sourceKind: 'workflow_run',
        sourceId: RUN_ID,
        fields: [
          { label: 'Open', value: 'task', href: `/o/org-1/workflow-human-tasks/${TASK_ID}` },
        ],
      }),
    ).toBe(TASK_ID);
    expect(
      workflowHumanTaskIdFromItem({
        sourceKind: 'workflow_run',
        sourceId: RUN_ID,
        fields: [{ label: 'Workflow', value: WORKFLOW_ID }],
      }),
    ).toBeNull();
  });

  test('picks task by id, run id, title or single candidate', () => {
    const item = {
      id: 'notification:1',
      title: 'Approve deploy',
      sourceKind: 'workflow_run',
      sourceId: RUN_ID,
      fields: [],
    };
    expect(pickWorkflowHumanTask([humanTask()], item)?.id).toBe(TASK_ID);
    expect(
      pickWorkflowHumanTask([humanTask({ id: 'other', runId: 'other-run' }), humanTask()], item)
        ?.id,
    ).toBe(TASK_ID);
    expect(
      pickWorkflowHumanTask(
        [
          humanTask({
            id: 'other',
            payload: { title: 'Other', allowAttachments: false },
            status: 'answered',
          }),
          humanTask(),
        ],
        item,
      )?.id,
    ).toBe(TASK_ID);
    expect(pickWorkflowHumanTask([], item)).toBeNull();
  });
});
