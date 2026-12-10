import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CreateEscalationPolicyBody } from '@harnesys/contracts';
import { EscalationPolicyService } from '../../application/escalation/escalation-policy.service.ts';
import type { DepartmentPatch, DepartmentRecord } from '../../domain/department/department.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { EscalationPolicyStore } from './escalation-policy.store.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const LATER = '2026-12-04T12:00:00.000Z';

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

beforeAll(() => {
  harness = sqliteHarness(mkdtempSync(join(tmpdir(), 'harnesys-escalation-seed-')));
  const transactions = new OrgTransactionStore(harness.provider, new RecordingLogger());
  const store = new EscalationPolicyStore(harness.provider, transactions);
  service = new EscalationPolicyService(
    store,
    new EmptyDepartments(),
    { findById: async () => undefined } as never,
    transactions,
    new RecordingLogger(),
  );
});

afterAll(async () => {
  await harness.close();
});

async function policiesOf(orgId: string) {
  const session = await harness.provider.openOrg(orgId);
  return await session.kysely
    .selectFrom('escalation_policies')
    .select(['id', 'event', 'department_id', 'effective_from'])
    .where('org_id', '=', orgId)
    .orderBy('event', 'asc')
    .execute();
}

async function seedMarkersOf(orgId: string) {
  const session = await harness.provider.openOrg(orgId);
  return await session.kysely
    .selectFrom('escalation_seed_state')
    .selectAll()
    .where('org_id', '=', orgId)
    .execute();
}

function customStalledPolicy(): CreateEscalationPolicyBody {
  return {
    name: 'Custom stalled',
    event: 'issue.stalled',
    enabled: true,
    steps: [
      {
        afterMinutes: 30,
        target: { kind: 'org-role', role: 'owner' },
        action: { kind: 'notify' },
      },
    ],
  };
}

describe('escalation default seeding state', () => {
  test('a custom policy for one event still receives the other missing defaults', async () => {
    const orgId = harness.orgId('seed-custom');
    await service.create(orgId, customStalledPolicy(), NOW);
    await service.ensureDefaults(orgId, NOW);

    const policies = await policiesOf(orgId);
    expect(policies.map((policy) => policy.event)).toEqual([
      'approval.pending',
      'issue.stalled',
      'issue.unassigned',
    ]);
    expect(policies.find((policy) => policy.event === 'issue.stalled')?.id).not.toBeUndefined();
    expect(await seedMarkersOf(orgId)).toEqual([{ org_id: orgId, seeded_at: NOW }]);
    const session = await harness.provider.openOrg(orgId);
    const stepCount = await session.kysely
      .selectFrom('escalation_steps')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('org_id', '=', orgId)
      .executeTakeFirstOrThrow();
    expect(Number(stepCount.count)).toBe(1 + 2 + 3);
  });

  test('a second ensureDefaults call is a no-op', async () => {
    const orgId = harness.orgId('seed-second');
    await service.ensureDefaults(orgId, NOW);
    const beforePolicies = await policiesOf(orgId);
    const beforeMarker = await seedMarkersOf(orgId);

    await service.ensureDefaults(orgId, LATER);

    expect(await policiesOf(orgId)).toEqual(beforePolicies);
    expect(await seedMarkersOf(orgId)).toEqual(beforeMarker);
  });

  test('a deleted default policy is not resurrected', async () => {
    const orgId = harness.orgId('seed-deleted');
    await service.ensureDefaults(orgId, NOW);
    const seeded = await policiesOf(orgId);
    const unassigned = seeded.find((policy) => policy.event === 'issue.unassigned');
    expect(unassigned).toBeDefined();
    if (unassigned === undefined) {
      return;
    }
    await service.delete(orgId, unassigned.id);
    await service.ensureDefaults(orgId, LATER);

    const after = await policiesOf(orgId);
    expect(after.map((policy) => policy.event)).toEqual(['approval.pending', 'issue.stalled']);
    expect(await seedMarkersOf(orgId)).toEqual([{ org_id: orgId, seeded_at: NOW }]);
  });

  test('two concurrent callers create one default set and one marker', async () => {
    const orgId = harness.orgId('seed-concurrent');
    await Promise.all([service.ensureDefaults(orgId, NOW), service.ensureDefaults(orgId, NOW)]);

    const policies = await policiesOf(orgId);
    expect(policies.map((policy) => policy.event)).toEqual([
      'approval.pending',
      'issue.stalled',
      'issue.unassigned',
    ]);
    expect(await seedMarkersOf(orgId)).toEqual([{ org_id: orgId, seeded_at: NOW }]);
    const session = await harness.provider.openOrg(orgId);
    const steps = await session.kysely
      .selectFrom('escalation_steps')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('org_id', '=', orgId)
      .executeTakeFirstOrThrow();
    expect(Number(steps.count)).toBe(8);
  });
});
