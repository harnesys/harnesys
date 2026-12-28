import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { DeleteIssueBoardUseCase } from './delete-issue-board.use-case.ts';

const ORG = 'org-1';
const BOARD_A = 'board-a';
const BOARD_B = 'board-b';

describe('DeleteIssueBoardUseCase', () => {
  test('uses listByBoard and cancels active scripts and workflows before deleting board issues', async () => {
    const calls: string[] = [];
    const issueA = { id: 'issue-a1', orgId: ORG, boardId: BOARD_A } as IssueRecord;
    const issueB = { id: 'issue-b1', orgId: ORG, boardId: BOARD_B } as IssueRecord;
    const useCase = new DeleteIssueBoardUseCase(
      {
        findById: async () => ({ id: BOARD_A, orgId: ORG }) as IssueBoardRecord,
        delete: async (_orgId: string, boardId: string) => {
          calls.push(`board.delete:${boardId}`);
        },
      } as never,
      {
        listByOrg: async () => {
          calls.push('issues.listByOrg');
          return [issueA, issueB];
        },
        listByBoard: async (_orgId: string, boardId: string) => {
          calls.push(`issues.listByBoard:${boardId}`);
          return [issueA];
        },
        delete: async (_orgId: string, issueId: string) => {
          calls.push(`issue.delete:${issueId}`);
        },
      } as never,
      {
        removeAll: async () => {
          calls.push('storage.removeAll');
        },
      } as never,
      {
        orgDataDir: () => '/tmp/unused',
        orgDir: () => '/tmp/unused',
      } as never,
      {
        emit: () => {
          calls.push('events.emit');
        },
      } as never,
      {
        stopActiveRun: async (input: { issueId: string }) => {
          calls.push(`runControl.stop:${input.issueId}`);
        },
      } as never,
      {
        deleteByIssue: async (_orgId: string, issueId: string) => {
          calls.push(`thread.delete:${issueId}`);
        },
      } as never,
      {
        cancelForIssue: async (_orgId: string, issueId: string) => {
          calls.push(`scripts.cancel:${issueId}`);
        },
      } as never,
      {
        cancelForIssue: async (_orgId: string, issueId: string) => {
          calls.push(`workflows.cancel:${issueId}`);
        },
      } as never,
    );

    await useCase.execute({ orgId: ORG, boardId: BOARD_A });

    expect(calls).not.toContain('issues.listByOrg');
    expect(calls).toEqual([
      `issues.listByBoard:${BOARD_A}`,
      'runControl.stop:issue-a1',
      'scripts.cancel:issue-a1',
      'workflows.cancel:issue-a1',
      'thread.delete:issue-a1',
      'storage.removeAll',
      'issue.delete:issue-a1',
      `board.delete:${BOARD_A}`,
      'events.emit',
    ]);
  });
});
