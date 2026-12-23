import { describe, expect, test } from 'bun:test';
import type { IssueBoardRecord } from '@harnesys/studio-shared';
import {
  type BuildThreadLoadScopeInput,
  buildIssueThreadQueryOptions,
  buildThreadLoadOptions,
} from './thread-load-scope';

const board = {
  id: 'board-1',
  statuses: [
    { key: 'todo', label: 'Todo', category: 'backlog', order: 0 },
    { key: 'doing', label: 'Doing', category: 'started', order: 1 },
    { key: 'done', label: 'Done', category: 'finished', order: 2 },
  ],
} as IssueBoardRecord;

function input(overrides: Partial<BuildThreadLoadScopeInput> = {}): BuildThreadLoadScopeInput {
  return {
    hiddenSections: {},
    hiddenKinds: [],
    issueThreadsExpanded: true,
    evalThreadsExpanded: true,
    activeBoardId: null,
    boardRoute: false,
    issueState: {
      boardScope: 'all',
      hiddenStatuses: [],
      onlyActive: false,
      showFinished: true,
    },
    boards: [board],
    archivedView: false,
    ...overrides,
  };
}

describe('thread load scope', () => {
  test('only requests thread categories enabled in the UI', () => {
    const options = buildThreadLoadOptions(
      input({
        hiddenKinds: ['evals', 'groups', 'people', 'runs', 'workflows'],
        hiddenSections: { issues: true, evals: true },
      }),
    );
    expect(options.categories).toEqual(['agents', 'issues']);
  });

  test('skips issue and experiment thread categories while collapsed or hidden', () => {
    const options = buildThreadLoadOptions(
      input({
        hiddenKinds: ['agents', 'groups', 'issues', 'people', 'runs', 'evals'],
        hiddenSections: { issues: true, evals: true },
        issueThreadsExpanded: false,
        evalThreadsExpanded: false,
      }),
    );
    expect(options.categories).toEqual([]);
  });

  test('translates issue thread filters into server query options', () => {
    const options = buildIssueThreadQueryOptions({
      state: {
        boardScope: 'board:board-1',
        hiddenStatuses: ['done'],
        onlyActive: true,
        showFinished: false,
      },
      boards: [board],
      activeBoardId: null,
      archivedView: false,
    });
    expect(options).toEqual({
      issueBoardId: 'board-1',
      excludeIssueStatusKeys: ['done'],
      onlyActive: true,
      excludeFinished: true,
    });
  });

  test('board route loads board issue threads without status/finished filtering', () => {
    const options = buildThreadLoadOptions(
      input({
        hiddenSections: { issues: true, evals: true },
        hiddenKinds: ['agents', 'evals', 'groups', 'issues', 'people', 'runs', 'workflows'],
        activeBoardId: 'board-1',
        boardRoute: true,
        issueState: {
          boardScope: 'current',
          hiddenStatuses: ['done'],
          onlyActive: true,
          showFinished: false,
        },
      }),
    );
    expect(options.categories).toEqual(['issues']);
    expect(options.issueBoardId).toBe('board-1');
    expect(options.excludeIssueStatusKeys).toBeUndefined();
    expect(options.excludeFinished).toBeUndefined();
  });
});
