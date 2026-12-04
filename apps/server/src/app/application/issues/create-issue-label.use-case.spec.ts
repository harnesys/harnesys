import { describe, expect, test } from 'bun:test';
import type { IssueLabelInsert, IssueLabelRecord } from '../../domain/issue/label.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { StubEvents } from './create-issue.use-case.work-fakes.ts';
import { CreateIssueLabelUseCase } from './create-issue-label.use-case.ts';

const NOW = new Date(0).toISOString();
const ORG_ID = 'org-1';

class ImmediateTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(): void {}
}

class UnorderedLabelRows extends IssueLabelRepositoryPort {
  readonly persisted: IssueLabelRecord[] = [
    {
      id: 'label-old',
      orgId: ORG_ID,
      title: 'Legacy',
      color: '#6b7280',
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];

  async listByOrg(orgId: string): Promise<IssueLabelRecord[]> {
    return this.persisted.filter((row) => row.orgId === orgId).map((row) => ({ ...row }));
  }

  async findById(orgId: string, id: string): Promise<IssueLabelRecord | undefined> {
    return (await this.listByOrg(orgId)).find((row) => row.id === id);
  }

  async insert(rec: IssueLabelInsert): Promise<IssueLabelRecord> {
    const created: IssueLabelRecord = { ...rec };
    this.persisted.unshift(created);
    return { ...created };
  }

  update(): never {
    throw new Error('not used');
  }

  async delete(): Promise<void> {}
}

describe('CreateIssueLabelUseCase', () => {
  test('returns exactly the created record, not the list tail', async () => {
    const labels = new UnorderedLabelRows();
    const events = new StubEvents();
    const useCase = new CreateIssueLabelUseCase(labels, events, new ImmediateTransactions());

    const response = await useCase.execute({
      orgId: ORG_ID,
      body: { title: 'Ready for review' },
    });

    const created = labels.persisted.find((row) => row.title === 'Ready for review');
    if (!created) {
      throw new Error('the created row is missing from the repository');
    }
    expect(response.label).toEqual({
      id: created.id,
      title: created.title,
      color: created.color,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    });
    expect(response.label.id).not.toBe('label-old');
    expect(response.items).toHaveLength(2);
    expect(response.items.at(-1)?.id).toBe('label-old');
    expect(events.emitted).toEqual([ORG_ID]);
  });
});
