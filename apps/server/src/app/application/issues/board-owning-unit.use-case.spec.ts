import { describe, expect, test } from 'bun:test';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import { DepartmentNotFoundException } from '../../domain/department/department.error.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type {
  BoardRuleRecord,
  IssueBoardInsert,
  IssueBoardPatch,
  IssueBoardRecord,
} from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import { UpdateIssueBoardUseCase } from './update-issue-board.use-case.ts';

const ORG_ID = 'org-1';
const NOW = '2026-12-03T10:00:00.000Z';

class FakeDepartments extends DepartmentRegistryPort {
  readonly rows: DepartmentRecord[] = [
    {
      id: 'dept-1',
      orgId: ORG_ID,
      name: 'Platform',
      kind: 'department',
      description: '',
      parentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];

  list(): Promise<DepartmentRecord[]> {
    return Promise.resolve(this.rows);
  }

  findById(_orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    return Promise.resolve(this.rows.find((row) => row.id === id));
  }

  findByName(_orgId: string, name: string): Promise<DepartmentRecord | undefined> {
    return Promise.resolve(this.rows.find((row) => row.name === name));
  }

  insert(): Promise<DepartmentRecord> {
    throw new Error('not used');
  }

  update(_orgId: string, _id: string, _patch: DepartmentPatch): Promise<DepartmentRecord> {
    throw new Error('not used');
  }

  delete(): Promise<void> {
    throw new Error('not used');
  }
}

class FakeBoards extends IssueBoardRepositoryPort {
  readonly rows = new Map<string, IssueBoardRecord>();

  listByOrg(): Promise<IssueBoardRecord[]> {
    return Promise.resolve([...this.rows.values()]);
  }

  findById(_orgId: string, id: string): Promise<IssueBoardRecord | undefined> {
    return Promise.resolve(this.rows.get(id));
  }

  insert(rec: IssueBoardInsert): Promise<IssueBoardRecord> {
    const board: IssueBoardRecord = { ...rec, rules: [] };
    this.rows.set(board.id, board);
    return Promise.resolve(board);
  }

  update(_orgId: string, id: string, patch: IssueBoardPatch): Promise<IssueBoardRecord> {
    const current = this.rows.get(id);
    if (!current) {
      throw new Error(`unknown board ${id}`);
    }
    const board: IssueBoardRecord = { ...current, ...patch };
    this.rows.set(id, board);
    return Promise.resolve(board);
  }

  delete(): Promise<void> {
    throw new Error('not used');
  }

  addStatus(): Promise<never> {
    throw new Error('not used');
  }

  updateStatus(): Promise<never> {
    throw new Error('not used');
  }

  removeStatus(): Promise<void> {
    throw new Error('not used');
  }

  reorderStatuses(): Promise<void> {
    throw new Error('not used');
  }

  saveRule(): Promise<BoardRuleRecord> {
    throw new Error('not used');
  }

  removeRule(): Promise<void> {
    throw new Error('not used');
  }

  reorderRules(): Promise<void> {
    throw new Error('not used');
  }
}

class FakeEvents extends IssueEventsPort {
  readonly emitted: IssueDomainEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: IssueDomainEvent): void {
    this.emitted.push(event);
  }
}

class ImmediateTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(): void {}
}

function build(): { create: CreateIssueBoardUseCase; update: UpdateIssueBoardUseCase } {
  const boards = new FakeBoards();
  const departments = new FakeDepartments();
  const events = new FakeEvents();
  return {
    create: new CreateIssueBoardUseCase(boards, departments, events, new ImmediateTransactions()),
    update: new UpdateIssueBoardUseCase(boards, departments, events),
  };
}

function statuses() {
  return BOARD_TEMPLATES.simple.statuses.map((status) => ({ ...status }));
}

describe('board owning unit', () => {
  test('create validates the unit and returns the stored id', async () => {
    const { create } = build();
    const created = await create.execute({
      orgId: ORG_ID,
      body: { name: 'Platform board', statuses: statuses(), departmentId: 'dept-1' },
    });
    expect(created.board.departmentId).toBe('dept-1');
    await expect(
      create.execute({
        orgId: ORG_ID,
        body: { name: 'Ghost board', statuses: statuses(), departmentId: crypto.randomUUID() },
      }),
    ).rejects.toThrow(DepartmentNotFoundException);
  });

  test('update sets and clears the unit, and rejects an unknown one', async () => {
    const { create, update } = build();
    const created = await create.execute({
      orgId: ORG_ID,
      body: { name: 'Platform board', statuses: statuses() },
    });
    expect(created.board.departmentId).toBeNull();
    const set = await update.execute({
      orgId: ORG_ID,
      boardId: created.board.id,
      body: { departmentId: 'dept-1' },
    });
    expect(set.board.departmentId).toBe('dept-1');
    const cleared = await update.execute({
      orgId: ORG_ID,
      boardId: created.board.id,
      body: { departmentId: null },
    });
    expect(cleared.board.departmentId).toBeNull();
    await expect(
      update.execute({
        orgId: ORG_ID,
        boardId: created.board.id,
        body: { departmentId: crypto.randomUUID() },
      }),
    ).rejects.toThrow(DepartmentNotFoundException);
  });
});
