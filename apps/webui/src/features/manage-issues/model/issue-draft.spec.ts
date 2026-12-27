import { describe, expect, test } from 'bun:test';
import {
  draftFromIssue,
  emptyIssueDraft,
  ISSUE_DRAFT_DEFAULT_PRIORITY,
  ISSUE_DRAFT_DEFAULT_TYPE,
} from './issue-draft';

describe('issue draft defaults', () => {
  test('defaults priority and type to the server create defaults', () => {
    expect(ISSUE_DRAFT_DEFAULT_PRIORITY).toBe(3);
    expect(ISSUE_DRAFT_DEFAULT_TYPE).toBe('task');
    expect(emptyIssueDraft('todo')).toMatchObject({
      statusKey: 'todo',
      priority: 3,
      type: 'task',
      labels: [],
      startDate: null,
      dueDate: null,
      sourceId: '',
      branch: null,
    });
  });

  test('seeds from an existing issue field by field', () => {
    expect(
      draftFromIssue({
        title: 'Fix',
        description: 'Body',
        statusKey: 'doing',
        priority: 2,
        type: 'bug',
        labels: ['label-1'],
        startDate: '2026-01-01',
        dueDate: null,
        sourceId: 'source-1',
        branch: 'main',
      } as never),
    ).toMatchObject({
      title: 'Fix',
      priority: 2,
      type: 'bug',
      labels: ['label-1'],
      sourceId: 'source-1',
      branch: 'main',
    });
  });
});
