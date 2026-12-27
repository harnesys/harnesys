import { describe, expect, test } from 'bun:test';
import type {
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { ImmediateTransactions } from './assignment.service.fixture.ts';
import { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import { RecordingEvents } from './dispatch-issue-execution.fakes.ts';
import { UpdateIssueBoardUseCase } from './update-issue-board.use-case.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

const NOT_USED = () => Promise.reject(new Error('not used'));

class RecordingBoards extends IssueBoardRepositoryPort {
  readonly inserts: IssueBoardInsert[] = [];
  readonly patches: IssueBoardPatch[] = [];

  insert(rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    this.inserts.push(rec);
    return Promise.resolve(boardRecord(rec.maxConcurrentRuns ?? null));
  }

  update(_orgId: string, _id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord> {
    this.patches.push(patch);
    return Promise.resolve(boardRecord(patch.maxConcurrentRuns ?? null));
  }

  findById(): Promise<IssueBoardRecord> {
    return Promise.resolve(boardRecord(null));
  }

  listByOrg = NOT_USED;
  delete = NOT_USED;
  addStatus = NOT_USED;
  updateStatus = NOT_USED;
  removeStatus = NOT_USED;
  reorderStatuses = NOT_USED;
  saveRule = NOT_USED;
  removeRule = NOT_USED;
  reorderRules = NOT_USED;
}

function boardRecord(maxConcurrentRuns: number | null): IssueBoardRecord {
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
    statuses: [],
    rules: [],
    maxConcurrentRuns,
  };
}

function createUseCase(boards: RecordingBoards): CreateIssueBoardUseCase {
  return new CreateIssueBoardUseCase(
    boards,
    { findById: async () => undefined } as never,
    new RecordingEvents(),
    new ImmediateTransactions(),
  );
}

function updateUseCase(boards: RecordingBoards): UpdateIssueBoardUseCase {
  return new UpdateIssueBoardUseCase(
    boards,
    { findById: async () => undefined } as never,
    new RecordingEvents(),
  );
}

const statuses = [
  { key: 'todo', label: 'Todo', category: 'started' as const, order: 0, isEntry: true },
  { key: 'done', label: 'Done', category: 'finished' as const, order: 1, isEntry: false },
];

describe('issue board concurrency limit', () => {
  test('create keeps a null limit, an explicit limit and an absent one', async () => {
    const boards = new RecordingBoards();
    const useCase = createUseCase(boards);

    await useCase.execute({ orgId: ORG, body: { name: 'A', statuses, maxConcurrentRuns: null } });
    await useCase.execute({ orgId: ORG, body: { name: 'B', statuses, maxConcurrentRuns: 3 } });
    await useCase.execute({ orgId: ORG, body: { name: 'C', statuses } });

    expect(boards.inserts[0]?.maxConcurrentRuns).toBeNull();
    expect(boards.inserts[1]?.maxConcurrentRuns).toBe(3);
    expect('maxConcurrentRuns' in (boards.inserts[2] ?? {})).toBe(false);
  });

  test('update clears to null, sets a limit and keeps the current value when absent', async () => {
    const boards = new RecordingBoards();
    const useCase = updateUseCase(boards);

    await useCase.execute({ orgId: ORG, boardId: 'board-1', body: { maxConcurrentRuns: null } });
    await useCase.execute({ orgId: ORG, boardId: 'board-1', body: { maxConcurrentRuns: 2 } });
    await useCase.execute({ orgId: ORG, boardId: 'board-1', body: { name: 'Renamed' } });

    expect(boards.patches[0]).toMatchObject({ maxConcurrentRuns: null });
    expect(boards.patches[1]).toMatchObject({ maxConcurrentRuns: 2 });
    expect('maxConcurrentRuns' in (boards.patches[2] ?? {})).toBe(false);
  });
});

describe('issue board create status validation', () => {
  test('rejects duplicate keys and an invalid entry count before inserting', async () => {
    const boards = new RecordingBoards();
    const useCase = createUseCase(boards);
    const first = statuses[0];
    if (first === undefined) {
      throw new Error('test statuses need a first entry');
    }
    const duplicated = [first, { ...first, order: 1, isEntry: false }];
    const duplicateError = await useCase
      .execute({ orgId: ORG, body: { name: 'Duplicate keys', statuses: duplicated } })
      .catch((thrown: unknown) => thrown);
    expect((duplicateError as { details?: unknown }).details).toEqual({
      issues: [{ field: 'statuses', code: 'dup-key', key: first.key }],
    });

    const noEntry = statuses.map((status) => ({ ...status, isEntry: false }));
    const entryError = await useCase
      .execute({ orgId: ORG, body: { name: 'No entry', statuses: noEntry } })
      .catch((thrown: unknown) => thrown);
    expect((entryError as { details?: unknown }).details).toEqual({
      issues: [{ field: 'statuses', code: 'entry-count' }],
    });
    expect(boards.inserts).toHaveLength(0);
  });
});
