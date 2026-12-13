import { describe, expect, test } from 'bun:test';
import type {
  ModelConcurrencyAdmission,
  ModelConcurrencyPort,
  ModelConcurrencySnapshot,
} from '../ports/model-concurrency.ts';
import type { ModelQuotaPort, QuotaAdmission } from '../ports/model-quota.ts';
import type { ModelBinding } from '../ports/models.ts';
import { acquireLease, type QuotaLease } from './ai-llm-quota.ts';
import { InMemoryModelConcurrency } from './in-memory-model-concurrency.ts';

const BINDING: ModelBinding = {
  name: 'openrouter',
  driver: 'openrouter',
  enabled: true,
  model: { name: 'gpt', maxConcurrent: 1, rateLimits: { rpm: 1 } },
};

function grantedQuota(settled: number[]): ModelQuotaPort {
  return {
    admit: async (): Promise<QuotaAdmission> => ({ granted: true, reservation: 'r1' }),
    settle: async (_key, _reservation, actualTokens) => {
      settled.push(actualTokens ?? 0);
    },
  };
}

function waitingQuota(): ModelQuotaPort {
  return {
    admit: async (): Promise<QuotaAdmission> => ({ granted: false, waitMs: 0, reason: 'rpm' }),
    settle: async () => {},
  };
}

function recordingQuota(events: string[]): ModelQuotaPort {
  let seq = 0;
  return {
    admit: async (): Promise<QuotaAdmission> => {
      seq += 1;
      events.push('quota:admit');
      return { granted: true, reservation: `r${seq}` };
    },
    settle: async (_key, _reservation, actualTokens) => {
      events.push(`quota:settle:${actualTokens ?? 'none'}`);
    },
  };
}

function recordingConcurrency(events: string[], grantOnAttempt = 1): ModelConcurrencyPort {
  let attempts = 0;
  return {
    acquire: async (): Promise<ModelConcurrencyAdmission> => {
      attempts += 1;
      events.push(`concurrency:acquire:${attempts}`);
      return attempts >= grantOnAttempt
        ? { kind: 'granted', leaseId: `lease-${attempts}` }
        : { kind: 'blocked', blockedBy: 'model' };
    },
    release: async (leaseId) => {
      events.push(`concurrency:release:${leaseId}`);
    },
    snapshot: async (): Promise<ModelConcurrencySnapshot> => ({
      provider: new Map(),
      model: new Map(),
    }),
    dispose: () => {},
  };
}

function heldSlots(snapshot: ModelConcurrencySnapshot): number {
  return [...snapshot.provider.values()].reduce((sum, count) => sum + count, 0);
}

describe('acquireLease concurrency slot', () => {
  test('releases the provider and model slot on settle', async () => {
    const concurrency = new InMemoryModelConcurrency();
    const settled: number[] = [];
    const lease = (
      await acquireLease({
        gate: { quota: grantedQuota(settled), concurrency },
        binding: BINDING,
        prompt: '',
        messages: [],
      }).next()
    ).value as QuotaLease;

    expect(heldSlots(await concurrency.snapshot())).toBe(1);
    await lease.settle(12);
    expect(settled).toEqual([12]);
    expect(heldSlots(await concurrency.snapshot())).toBe(0);
  });

  test('holds no slot when the signal is already aborted', async () => {
    const concurrency = new InMemoryModelConcurrency();
    const controller = new AbortController();
    controller.abort();
    const lease = (
      await acquireLease({
        gate: { quota: grantedQuota([]), concurrency },
        binding: BINDING,
        prompt: '',
        messages: [],
        signal: controller.signal,
      }).next()
    ).value as QuotaLease;

    expect(lease.aborted).toBe(true);
    expect(heldSlots(await concurrency.snapshot())).toBe(0);
  });

  test('holds no concurrency slot while waiting for quota', async () => {
    const concurrency = new InMemoryModelConcurrency();
    const stream = acquireLease({
      gate: { quota: waitingQuota(), concurrency },
      binding: BINDING,
      prompt: '',
      messages: [],
    });

    const first = await stream.next();
    expect(first.done).toBe(false);
    expect(heldSlots(await concurrency.snapshot())).toBe(0);

    await stream.return(undefined as never);
    expect(heldSlots(await concurrency.snapshot())).toBe(0);
  });

  test('acquires after quota admission and releases after the quota settles', async () => {
    const events: string[] = [];
    const lease = (
      await acquireLease({
        gate: { quota: recordingQuota(events), concurrency: recordingConcurrency(events) },
        binding: BINDING,
        prompt: '',
        messages: [],
      }).next()
    ).value as QuotaLease;

    expect(events).toEqual(['quota:admit', 'concurrency:acquire:1']);
    await lease.settle(12);
    expect(events).toEqual([
      'quota:admit',
      'concurrency:acquire:1',
      'quota:settle:12',
      'concurrency:release:lease-1',
    ]);
  });

  test('releases the quota reservation before waiting for a blocked slot', async () => {
    const events: string[] = [];
    const lease = (
      await acquireLease({
        gate: {
          quota: recordingQuota(events),
          concurrency: recordingConcurrency(events, 2),
        },
        binding: BINDING,
        prompt: '',
        messages: [],
      }).next()
    ).value as QuotaLease;

    expect(events).toEqual([
      'quota:admit',
      'concurrency:acquire:1',
      'quota:settle:none',
      'quota:admit',
      'concurrency:acquire:2',
    ]);
    expect(lease.aborted).toBe(false);
    await lease.settle(7);
    expect(events.slice(-2)).toEqual(['quota:settle:7', 'concurrency:release:lease-2']);
  });
});
