import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  EscalationPolicyRecord,
  EscalationStepRecord,
} from '../../domain/escalation/escalation.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { type PersistenceHarness, sqliteHarness } from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { EscalationEventStore } from './escalation-event.store.ts';

const NOW = '2026-12-03T12:00:00.000Z';
const OLD = '2026-12-03T11:00:00.000Z';

let harness: PersistenceHarness;
let store: EscalationEventStore;
let orgId: string;

beforeAll(async () => {
  harness = sqliteHarness(tempHome());
  bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
  store = new EscalationEventStore(harness.provider);
  orgId = harness.orgId('escalation-claim');
  await harness.provider.openOrg(orgId);
});

afterAll(async () => {
  unbindOrgTransactions();
  await harness.close();
});

function tempHome(): string {
  return mkdtempSync(join(tmpdir(), 'harnesys-escalation-claim-'));
}

const policy: EscalationPolicyRecord = {
  id: 'policy-1',
  orgId: 'org-1',
  departmentId: null,
  name: 'Unassigned',
  event: 'issue.unassigned',
  enabled: true,
  effectiveFrom: NOW,
  createdAt: NOW,
  updatedAt: NOW,
  steps: [],
};

const step: EscalationStepRecord = {
  id: 'step-1',
  orgId: 'org-1',
  policyId: 'policy-1',
  position: 0,
  afterMinutes: 60,
  target: { kind: 'subject-lead' },
  action: { kind: 'notify' },
};

function claimInput(now = NOW) {
  return {
    orgId,
    policy: { ...policy, orgId },
    step: { ...step, orgId },
    subjectKind: 'issue' as const,
    subjectId: 'issue-1',
    anchorAt: NOW,
    now,
  };
}

describe('escalation event claim', () => {
  test('the unique claim index lets exactly one of two concurrent workers fire', async () => {
    const first = new EscalationEventStore(harness.provider);
    const second = new EscalationEventStore(harness.provider);
    const outcomes = await Promise.all([first.claim(claimInput()), second.claim(claimInput())]);
    const claimed = outcomes.filter((outcome) => outcome.event !== null);
    expect(claimed).toHaveLength(1);
    expect(outcomes.map((outcome) => outcome.outcome).sort()).toEqual([
      'already-claimed',
      'claimed',
    ]);
    const eventId = claimed[0]?.event?.id;
    expect(eventId).toBeDefined();
    await first.finish({
      orgId,
      eventId: eventId ?? '',
      claimedAt: NOW,
      state: 'done',
      targetActorId: null,
      detail: 'notified:1:0',
      lastError: null,
      now: NOW,
    });
    expect((await second.claim(claimInput())).outcome).toBe('finished');
  });

  test('a stale claim is retried twice, then failed as stale-claim', async () => {
    await store.claim({
      ...claimInput(OLD),
      subjectId: 'issue-stale',
      anchorAt: OLD,
      now: OLD,
    });
    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .updateTable('escalation_events')
      .set({ claimed_at: OLD, attempts: 1 })
      .where('org_id', '=', orgId)
      .where('subject_id', '=', 'issue-stale')
      .execute();
    const second = await store.claim({
      ...claimInput(NOW),
      subjectId: 'issue-stale',
      anchorAt: OLD,
      now: NOW,
    });
    expect(second.outcome).toBe('retried');
    expect(second.event?.attempts).toBe(2);
    await session.kysely
      .updateTable('escalation_events')
      .set({ claimed_at: OLD })
      .where('org_id', '=', orgId)
      .where('subject_id', '=', 'issue-stale')
      .execute();
    const third = await store.claim({
      ...claimInput(NOW),
      subjectId: 'issue-stale',
      anchorAt: OLD,
      now: NOW,
    });
    expect(third.outcome).toBe('retried');
    expect(third.event?.attempts).toBe(3);
    await session.kysely
      .updateTable('escalation_events')
      .set({ claimed_at: OLD })
      .where('org_id', '=', orgId)
      .where('subject_id', '=', 'issue-stale')
      .execute();
    const exhausted = await store.claim({
      ...claimInput(NOW),
      subjectId: 'issue-stale',
      anchorAt: OLD,
      now: NOW,
    });
    expect(exhausted.outcome).toBe('stale-exhausted');
    const row = await session.kysely
      .selectFrom('escalation_events')
      .select(['state', 'last_error'])
      .where('org_id', '=', orgId)
      .where('subject_id', '=', 'issue-stale')
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ state: 'failed', last_error: 'stale-claim' });
  });
});
