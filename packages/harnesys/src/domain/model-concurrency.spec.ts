import { describe, expect, test } from 'bun:test';
import type { ModelConcurrencyCounters } from '../ports/model-concurrency.ts';
import {
  decideModelConcurrency,
  emptyModelConcurrencyState,
  grantModelConcurrency,
  MODEL_CONCURRENCY_LEASE_TTL_MS,
  modelConcurrencySnapshot,
  modelConcurrencyUsage,
  pruneModelConcurrency,
  releaseModelConcurrency,
} from './model-concurrency.ts';

const COUNTERS: ModelConcurrencyCounters = {
  providerKey: 'openrouter',
  providerLimit: 2,
  modelKey: 'openrouter:gpt',
  modelLimit: 1,
};

function decide(
  overrides: Partial<typeof COUNTERS>,
  usage: { provider: number; model: number },
): ReturnType<typeof decideModelConcurrency> {
  return decideModelConcurrency({
    counters: { ...COUNTERS, ...overrides },
    usage,
    leaseId: 'lease-1',
  });
}

describe('decideModelConcurrency', () => {
  test('blocks on the provider counter only', () => {
    expect(decide({ modelLimit: null }, { provider: 2, model: 5 })).toEqual({
      kind: 'blocked',
      blockedBy: 'provider',
    });
    expect(decide({ modelLimit: null }, { provider: 1, model: 5 })).toEqual({
      kind: 'granted',
      leaseId: 'lease-1',
    });
  });

  test('blocks on the model counter only', () => {
    expect(decide({ providerLimit: null }, { provider: 9, model: 1 })).toEqual({
      kind: 'blocked',
      blockedBy: 'model',
    });
    expect(decide({ providerLimit: null }, { provider: 9, model: 0 })).toEqual({
      kind: 'granted',
      leaseId: 'lease-1',
    });
  });

  test('reports the provider when both counters are saturated', () => {
    expect(decide({}, { provider: 2, model: 1 })).toEqual({
      kind: 'blocked',
      blockedBy: 'provider',
    });
  });

  test('reports the model when only the model counter is saturated', () => {
    expect(decide({}, { provider: 1, model: 1 })).toEqual({
      kind: 'blocked',
      blockedBy: 'model',
    });
  });

  test('grants when both counters have room', () => {
    expect(decide({}, { provider: 1, model: 0 })).toEqual({ kind: 'granted', leaseId: 'lease-1' });
  });

  test('treats a null limit as unlimited', () => {
    expect(
      decide({ providerLimit: null, modelLimit: null }, { provider: 1_000, model: 1_000 }),
    ).toEqual({ kind: 'granted', leaseId: 'lease-1' });
  });

  test('treats a non-positive limit as unlimited', () => {
    expect(decide({ providerLimit: 0, modelLimit: -1 }, { provider: 10, model: 10 })).toEqual({
      kind: 'granted',
      leaseId: 'lease-1',
    });
  });

  test('a limit of one admits exactly one lease per key', () => {
    const state = emptyModelConcurrencyState();
    const counters = { providerKey: 'p', providerLimit: 5, modelKey: 'p:m', modelLimit: 1 };
    expect(grantModelConcurrency({ state, counters, leaseId: 'a', nowMs: 0 }).admission).toEqual({
      kind: 'granted',
      leaseId: 'a',
    });
    expect(grantModelConcurrency({ state, counters, leaseId: 'b', nowMs: 0 }).admission).toEqual({
      kind: 'blocked',
      blockedBy: 'model',
    });
    releaseModelConcurrency(state, 'a');
    expect(grantModelConcurrency({ state, counters, leaseId: 'b', nowMs: 0 }).admission).toEqual({
      kind: 'granted',
      leaseId: 'b',
    });
  });
});

describe('model concurrency leases', () => {
  const counters = { providerKey: 'p', providerLimit: null, modelKey: 'p:m', modelLimit: null };

  test('counts overlapping provider and model keys', () => {
    const state = emptyModelConcurrencyState();
    grantModelConcurrency({ state, counters, leaseId: 'a', nowMs: 0 });
    grantModelConcurrency({
      state,
      counters: { ...counters, modelKey: 'p:other' },
      leaseId: 'b',
      nowMs: 0,
    });
    expect(modelConcurrencyUsage(state, counters)).toEqual({ provider: 2, model: 1 });
    expect(modelConcurrencySnapshot(state)).toEqual({
      provider: new Map([['p', 2]]),
      model: new Map([
        ['p:m', 1],
        ['p:other', 1],
      ]),
    });
  });

  test('expires a lease after the TTL so a crash cannot hold a slot', () => {
    const state = emptyModelConcurrencyState();
    grantModelConcurrency({ state, counters, leaseId: 'a', nowMs: 0 });
    expect(pruneModelConcurrency(state, MODEL_CONCURRENCY_LEASE_TTL_MS - 1)).toEqual([]);
    expect(pruneModelConcurrency(state, MODEL_CONCURRENCY_LEASE_TTL_MS)).toEqual(['a']);
    expect(modelConcurrencySnapshot(state)).toEqual({
      provider: new Map(),
      model: new Map(),
    });
  });

  test('release drops a lease once', () => {
    const state = emptyModelConcurrencyState();
    grantModelConcurrency({ state, counters, leaseId: 'a', nowMs: 0 });
    releaseModelConcurrency(state, 'a');
    releaseModelConcurrency(state, 'a');
    expect(modelConcurrencyUsage(state, counters)).toEqual({ provider: 0, model: 0 });
  });
});
