import { describe, expect, test } from 'bun:test';
import { EscalationIssueContextService } from './escalation-issue-context.service.ts';

describe('EscalationIssueContextService previewCandidate', () => {
  test('loads the issue assignee and falls back to the primary unit when the board has none', async () => {
    const service = new EscalationIssueContextService(
      { forEvent: () => ({}) } as never,
      {
        findById: async () => ({
          id: 'issue-1',
          boardId: 'board-1',
          assigneeActorId: 'actor-1',
        }),
      } as never,
      { findById: async () => ({ id: 'board-1', departmentId: null }) } as never,
      {} as never,
      {
        listByActor: async () => [
          { departmentId: 'unit-other', isPrimary: false },
          { departmentId: 'unit-1', isPrimary: true },
        ],
      } as never,
    );
    const candidate = await service.previewCandidate({
      orgId: 'org-1',
      issueId: 'issue-1',
    });
    expect(candidate).toMatchObject({
      subjectKind: 'issue',
      subjectId: 'issue-1',
      assigneeActorId: 'actor-1',
      owningDepartmentId: 'unit-1',
    });
  });
});
