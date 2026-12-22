import { describe, expect, test } from 'bun:test';
import type {
  IssueBoardInsert,
  IssueBoardRecord,
  SavedBoardRule,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueBoardStatusAttemptsRow } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { ListIssueBoardsUseCase } from './list-issue-boards.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-12-03T10:00:00.000Z';

class GatingBoards extends IssueBoardRepositoryPort {
  readonly rows: IssueBoardRecord[] = [];

  async listByOrg(
    _orgId: string,
    options?: { includeArchived?: boolean },
  ): Promise<IssueBoardRecord[]> {
    if (options?.includeArchived === true) {
      return this.rows;
    }
    return this.rows.filter((board) => board.status !== 'archived' && board.archivedAt === null);
  }

  findById(): Promise<IssueBoardRecord | undefined> {
    return Promise.resolve(undefined);
  }

  insert(_rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    throw new Error('not used');
  }

  update(): Promise<IssueBoardRecord> {
    throw new Error('not used');
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }

  addStatus(): Promise<never> {
    throw new Error('not used');
  }

  updateStatus(): Promise<never> {
    throw new Error('not used');
  }

  removeStatus(): Promise<void> {
    return Promise.resolve();
  }

  reorderStatuses(): Promise<void> {
    return Promise.resolve();
  }

  saveRule(): Promise<SavedBoardRule> {
    throw new Error('not used');
  }

  removeRule(): Promise<void> {
    return Promise.resolve();
  }

  reorderRules(): Promise<void> {
    return Promise.resolve();
  }
}

class EmptyJournal extends IssueExecutionJournalPort {
  settleByRunId(): never {
    throw new Error('not used');
  }
  listByIssue(): never {
    throw new Error('not used');
  }
  listByIssues(): never {
    throw new Error('not used');
  }
  findLatestSettled(): never {
    throw new Error('not used');
  }
  getAttemptsSnapshot(): never {
    throw new Error('not used');
  }
  listBoardStatusAttempts(): Promise<IssueBoardStatusAttemptsRow[]> {
    return Promise.resolve([]);
  }
}

function board(id: string, overrides: Partial<IssueBoardRecord> = {}): IssueBoardRecord {
  return {
    id,
    orgId: ORG,
    name: id,
    description: '',
    color: '#000000',
    icon: 'box',
    status: 'active',
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: [],
    rules: [],
    ...overrides,
  };
}

describe('ListIssueBoardsUseCase archive gating', () => {
  test('default list excludes archived boards and includeArchived returns them', async () => {
    const boards = new GatingBoards();
    boards.rows.push(
      board('active'),
      board('archived-status', { status: 'archived', archivedAt: NOW }),
      board('archived-at-only', { archivedAt: NOW }),
    );
    const useCase = new ListIssueBoardsUseCase(boards, new EmptyJournal());

    const defaultList = await useCase.execute(ORG);
    expect(defaultList.items.map((item) => item.id)).toEqual(['active']);

    const withArchived = await useCase.execute(ORG, { includeArchived: true });
    expect(withArchived.items.map((item) => item.id).sort()).toEqual([
      'active',
      'archived-at-only',
      'archived-status',
    ]);
  });
});
