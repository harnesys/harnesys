import { describe, expect, test } from 'bun:test';
import { AgentConfigSchema, AgentEngineSchema } from './agent.ts';

describe('AgentEngineSchema', () => {
  test('accepts graph and harness engine refs', () => {
    expect(AgentEngineSchema.safeParse({ kind: 'graph' }).success).toBe(true);
    expect(
      AgentEngineSchema.safeParse({
        kind: 'harness',
        driver: 'opencode',
        model: 'provider/model',
        effort: 'high',
        mode: 'build',
        options: { approvalPolicy: 'never' },
      }).success,
    ).toBe(true);
  });

  test('rejects malformed harness refs', () => {
    expect(AgentEngineSchema.safeParse({ kind: 'harness' }).success).toBe(false);
    expect(AgentEngineSchema.safeParse({ kind: 'unknown', driver: 'x' }).success).toBe(false);
  });

  test('validates engine config keys', () => {
    expect(
      AgentConfigSchema.safeParse({ engineJson: { kind: 'harness', driver: 'opencode' } }).success,
    ).toBe(true);
    expect(AgentConfigSchema.safeParse({ engineJson: { kind: 'harness' } }).success).toBe(false);
    expect(AgentConfigSchema.safeParse({ engine: { kind: 'graph' } }).success).toBe(true);
  });
});
