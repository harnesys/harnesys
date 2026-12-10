import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@harnesys/brix';
import { EscalationPolicyService } from '../../application/escalation/escalation-policy.service.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { EscalationPolicyStore } from './escalation-policy.store.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const LATER = '2026-12-04T12:00:00.000Z';

class SilentLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

class EmptyDepartments extends DepartmentRegistryPort {
  async list(): Promise<DepartmentRecord[]> {
    return [];
  }
  async findById(): Promise<DepartmentRecord | undefined> {
    return undefined;
  }
  async findByName(): Promise<DepartmentRecord | undefined> {
    return undefined;
  }
  async insert(rec: DepartmentRecord): Promise<DepartmentRecord> {
    return rec;
  }
  async update(_orgId: string, _id: string, _patch: DepartmentPatch): Promise<DepartmentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

let harness: PersistenceHarness;
let service: EscalationPolicyService;
let orgId: string;

beforeAll(async () => {
  harness = sqliteHarness(mkdtempSync(join(tmpdir(), 'harnesys-escalation-policy-')));
  orgId = harness.orgId('escalation-policy');
  await harness.provider.openOrg(orgId);
  const transactions = new OrgTransactionStore(harness.provider, new RecordingLogger());
  bindOrgTransactions(transactions);
  const store = new EscalationPolicyStore(harness.provider, transactions);
  service = new EscalationPolicyService(
    store,
    new EmptyDepartments(),
    { findById: async () => undefined } as never,
    transactions,
    new SilentLogger(),
  );
});

afterAll(async () => {
  unbindOrgTransactions();
  await harness.close();
});

describe('escalation policy service', () => {
  test('seeds the defaults once and resets effective_from only on enable or step edits', async () => {
    await service.ensureDefaults(orgId, NOW);
    const seeded = await service.listWithDefaults(orgId, LATER);
    expect(seeded).toHaveLength(3);
    expect(seeded.flatMap((policy) => policy.steps)).toHaveLength(8);
    expect(new Set(seeded.map((policy) => policy.effectiveFrom))).toEqual(new Set([NOW]));

    const unassigned = seeded.find((policy) => policy.event === 'issue.unassigned');
    expect(unassigned).toBeDefined();
    if (unassigned === undefined) {
      return;
    }
    const renamed = await service.update(orgId, unassigned.id, { name: 'Renamed policy' }, LATER);
    expect(renamed.effectiveFrom).toBe(NOW);
    const edited = await service.update(
      orgId,
      unassigned.id,
      {
        steps: [
          {
            afterMinutes: 30,
            target: { kind: 'org-role', role: 'owner' },
            action: { kind: 'notify' },
          },
        ],
      },
      LATER,
    );
    expect(edited.effectiveFrom).toBe(LATER);
    expect(edited.steps).toHaveLength(1);

    const disabled = await service.update(
      orgId,
      unassigned.id,
      { enabled: false },
      '2026-12-05T12:00:00.000Z',
    );
    expect(disabled.effectiveFrom).toBe(LATER);
    const enabled = await service.update(
      orgId,
      unassigned.id,
      { enabled: true },
      '2026-12-06T12:00:00.000Z',
    );
    expect(enabled.effectiveFrom).toBe('2026-12-06T12:00:00.000Z');
  });
});
