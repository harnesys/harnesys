import { describe, expect, test } from 'bun:test';
import type { ContentGuardStatus } from '@harnesys/contracts';
import { DEFAULT_GUARD_POLICY, type GuardPolicy } from '@harnesys/contracts';
import { ContentGuardFactoryPort } from '../../domain/content-guard/content-guard-factory.port.ts';
import { ContentGuardPolicyStorePort } from '../../domain/content-guard/content-guard-policy-store.port.ts';
import {
  GetContentGuardStatusUseCase,
  InspectContentGuardUseCase,
  TrustGuardPathUseCase,
  UpdateContentGuardUseCase,
} from './content-guard.use-cases.ts';

class MemoryStore extends ContentGuardPolicyStorePort {
  constructor(public policyValue: GuardPolicy = DEFAULT_GUARD_POLICY) {
    super();
  }

  policy(_orgId: string): Promise<GuardPolicy> {
    return Promise.resolve(this.policyValue);
  }

  setPolicy(_orgId: string, policy: GuardPolicy): Promise<void> {
    this.policyValue = policy;
    return Promise.resolve();
  }

  spendToday(_orgId: string): Promise<{ calls: number; usd: number }> {
    return Promise.resolve({ calls: 0, usd: 0 });
  }
}

function statusOf(store: MemoryStore): GetContentGuardStatusUseCase {
  const status = Object.create(
    GetContentGuardStatusUseCase.prototype,
  ) as GetContentGuardStatusUseCase;
  status.execute = async (): Promise<ContentGuardStatus> => ({
    policy: await store.policy('org-1'),
    decisionModel: null,
    spendToday: { calls: 0, usd: 0 },
    checks: { instructions: '', rules: [], criteria: [] },
  });
  return status;
}

describe('content guard policy writes', () => {
  test('marks the trusted path list as initialized on an explicit save', async () => {
    const store = new MemoryStore({ ...DEFAULT_GUARD_POLICY, trustedPathsInitialized: false });
    const useCase = new UpdateContentGuardUseCase(store, statusOf(store));
    await useCase.execute('org-1', { ...store.policyValue, trustedPathsInitialized: false });
    expect(store.policyValue.trustedPathsInitialized).toBe(true);
  });

  test('rejects a custom rule id that collides with a built-in rule', async () => {
    const store = new MemoryStore();
    const useCase = new UpdateContentGuardUseCase(store, statusOf(store));
    await expect(
      useCase.execute('org-1', {
        ...DEFAULT_GUARD_POLICY,
        rules: {
          disabled: [],
          removed: [],
          overrides: {},
          custom: [{ id: 'ignore-previous', label: 'copy', pattern: 'copy' }],
        },
      }),
    ).rejects.toThrow(/collides with a built-in rule/);
  });

  test('adds one trusted path, normalized and without duplicates', async () => {
    const store = new MemoryStore();
    const useCase = new TrustGuardPathUseCase(store, statusOf(store));
    await useCase.execute('org-1', '/repo/');
    await useCase.execute('org-1', '/repo');
    expect(store.policyValue.trustedPaths).toEqual(['/repo']);
  });
});

describe('scoped preview scan', () => {
  test('passes the scope context to the guard factory', async () => {
    const factory = Object.create(ContentGuardFactoryPort.prototype) as ContentGuardFactoryPort;
    const seen: unknown[] = [];
    factory.forInspection = async (input) => {
      seen.push(input);
      return {
        screen: async () => ({ action: 'pass', text: '' }),
        inspect: async () => ({ hits: [], threshold: 0.75, flagged: false }),
      };
    };
    factory.forInbound = async () => undefined;
    const useCase = new InspectContentGuardUseCase(factory);
    await expect(
      useCase.execute('org-1', { text: 'hello' }, { triggerId: 'org-1/trigger-1' }),
    ).resolves.toEqual({ hits: [], threshold: 0.75, flagged: false });
    expect(seen).toEqual([{ orgId: 'org-1', scope: { triggerId: 'org-1/trigger-1' } }]);
  });
});
