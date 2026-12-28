import { describe, expect, test } from 'bun:test';
import { applyPrimaryModelToConfig } from './eval-variant-config.ts';

describe('applyPrimaryModelToConfig harness variants', () => {
  test('sets explicit effort and preserves options and mode', () => {
    const config = {
      engineJson: {
        kind: 'harness' as const,
        driver: 'opencode',
        model: 'old/model',
        mode: 'plan',
        options: { approvalPolicy: 'never' },
      },
    };
    const next = applyPrimaryModelToConfig(config, {
      provider: 'provider',
      model: 'model',
      effort: 'high',
    });
    expect(next.engineJson).toEqual({
      kind: 'harness',
      driver: 'opencode',
      model: 'provider/model',
      effort: 'high',
      mode: 'plan',
      options: { approvalPolicy: 'never' },
    });
    const cleared = applyPrimaryModelToConfig(next, {
      provider: 'provider',
      model: 'other',
    });
    expect(cleared.engineJson).toEqual({
      kind: 'harness',
      driver: 'opencode',
      model: 'provider/other',
      mode: 'plan',
      options: { approvalPolicy: 'never' },
    });
  });
});
