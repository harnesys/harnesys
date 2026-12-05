import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOARD_TEMPLATES } from '@harnesys/contracts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { IssueBoardRepositoryAdapter } from '../../infra/issues/board-repository.adapter.ts';
import { createTestLayout } from '../../infra/issues/board-repository.test-layout.ts';
import { IssueLabelRepositoryAdapter } from '../../infra/issues/label-repository.adapter.ts';
import { invalidateOrgSqliteCache } from '../../infra/org-sqlite/org-sqlite-session.ts';
import { RecordingLogger } from '../../infra/persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../infra/persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../infra/persistence/transaction/org-transaction.store.ts';
import { StubEvents } from './create-issue.use-case.work-fakes.ts';
import { CreateIssueBoardUseCase } from './create-issue-board.use-case.ts';
import { CreateIssueLabelUseCase } from './create-issue-label.use-case.ts';

class UnusedDepartments extends DepartmentRegistryPort {
  list(): Promise<DepartmentRecord[]> {
    return Promise.resolve([]);
  }

  findById(): Promise<DepartmentRecord | undefined> {
    return Promise.resolve(undefined);
  }

  findByName(): Promise<DepartmentRecord | undefined> {
    return Promise.resolve(undefined);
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

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

function deferred(): Deferred {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

class PausableTransactions extends OrgTransactionPort {
  private readonly entered = deferred();
  private readonly gate = deferred();
  private paused = false;

  constructor(private readonly inner: OrgTransactionPort) {
    super();
  }

  readonly started = this.entered.promise;

  async runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    return this.inner.runInTransaction(orgId, async () => {
      if (!this.paused) {
        this.paused = true;
        this.entered.resolve();
        await this.gate.promise;
      }
      return work();
    });
  }

  afterCommit(orgId: string, work: () => void | Promise<void>): void {
    this.inner.afterCommit(orgId, work);
  }

  release(): void {
    this.gate.resolve();
  }
}

const home = mkdtempSync(join(tmpdir(), 'harnesys-label-board-race-'));
const layout = createTestLayout(home);
const orgId = crypto.randomUUID();
layout.ensureOrgDir(orgId);
const provider = new SqlitePersistenceProvider(layout);
const store = new OrgTransactionStore(provider, new RecordingLogger());
const transactions = new PausableTransactions(store);
bindOrgTransactions(store);
const boards = new IssueBoardRepositoryAdapter(provider, transactions);
const labels = new IssueLabelRepositoryAdapter(provider);
const events = new StubEvents();
const createBoard = new CreateIssueBoardUseCase(
  boards,
  new UnusedDepartments(),
  events,
  transactions,
);
const createLabel = new CreateIssueLabelUseCase(labels, events, transactions);

describe('label and board writes on one org', () => {
  test('label create queues behind an active board transaction', async () => {
    const boardPromise = createBoard.execute({
      orgId,
      body: { name: 'Board', template: 'simple' },
    });
    await transactions.started;

    let labelSettled = false;
    const labelPromise = createLabel.execute({ orgId, body: { title: 'Triage' } }).finally(() => {
      labelSettled = true;
    });

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const settledWhileBoardHeld = labelSettled;
    transactions.release();

    const [boardResult, labelResult] = await Promise.allSettled([boardPromise, labelPromise]);
    expect(settledWhileBoardHeld).toBe(false);
    expect(labelResult.status).toBe('fulfilled');
    expect(boardResult.status).toBe('fulfilled');
    if (labelResult.status !== 'fulfilled') {
      throw labelResult.reason;
    }
    if (boardResult.status !== 'fulfilled') {
      throw boardResult.reason;
    }
    expect(labelResult.value.label.title).toBe('Triage');
    expect(boardResult.value.board.statuses.map((status) => status.key)).toEqual(
      BOARD_TEMPLATES.simple.statuses.map((status) => status.key),
    );
    expect((await labels.listByOrg(orgId)).map((label) => label.title)).toEqual(['Triage']);
    expect(await boards.listByOrg(orgId)).toHaveLength(1);
  });
});

afterAll(() => {
  unbindOrgTransactions();
  invalidateOrgSqliteCache(layout, orgId);
  rmSync(home, { recursive: true, force: true });
});
