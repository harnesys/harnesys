import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import { AssignIssueUseCase } from './assign-issue.use-case.ts';
import { stubActingActors, stubPublics } from './assignment.test-fakes.ts';

describe('AssignIssueUseCase permissions', () => {
  test('a viewer cannot assign', async () => {
    let assigned = false;
    const useCase = new AssignIssueUseCase(
      {
        assign: async () => {
          assigned = true;
          throw new Error('must not be called');
        },
      } as never,
      {} as never,
      stubPublics(),
      stubActingActors(),
    );
    await expect(
      useCase.execute({
        orgId: 'org-1',
        issueId: 'issue-1',
        principal: { kind: 'user', userId: 'user-1', orgId: 'org-1', capabilities: ['desk.read'] },
        body: { target: { kind: 'actor', actorId: 'actor-user-1' } },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(assigned).toBe(false);
  });
});
