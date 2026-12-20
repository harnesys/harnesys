import { describe, expect, test } from 'bun:test';
import { AgentGenerationSettingsSchema, AgentModelRefSchema } from './agent-model.ts';

describe('AgentGenerationSettingsSchema stall and structured output fields', () => {
  test('accepts the new optional fields within limits', () => {
    const parsed = AgentGenerationSettingsSchema.parse({
      stallTimeoutMs: 120_000,
      stallMaxRestarts: 0,
      structuredOutputRepairAttempts: 5,
    });
    expect(parsed.stallTimeoutMs).toBe(120_000);
    expect(parsed.stallMaxRestarts).toBe(0);
    expect(parsed.structuredOutputRepairAttempts).toBe(5);
    expect(
      AgentGenerationSettingsSchema.parse({
        stallMaxRestarts: 5,
        structuredOutputRepairAttempts: 0,
      }),
    ).toMatchObject({ stallMaxRestarts: 5, structuredOutputRepairAttempts: 0 });
  });

  test('rejects zero/negative/fractional/out-of-range values', () => {
    for (const value of [0, -1, 1.5]) {
      expect(AgentGenerationSettingsSchema.safeParse({ stallTimeoutMs: value }).success).toBe(
        false,
      );
    }
    for (const value of [-1, 6, 1.5]) {
      expect(AgentGenerationSettingsSchema.safeParse({ stallMaxRestarts: value }).success).toBe(
        false,
      );
      expect(
        AgentGenerationSettingsSchema.safeParse({ structuredOutputRepairAttempts: value }).success,
      ).toBe(false);
    }
  });

  test('keeps strict unknown-field rejection and existing fields', () => {
    expect(AgentGenerationSettingsSchema.safeParse({ streamIdleTimeoutMs: 5000 }).success).toBe(
      true,
    );
    expect(AgentGenerationSettingsSchema.safeParse({ stallTimeout: 1000 }).success).toBe(false);
    expect(
      AgentModelRefSchema.safeParse({
        provider: 'openai',
        model: 'gpt',
        generation: {
          stallTimeoutMs: 60_000,
          stallMaxRestarts: 3,
          structuredOutputRepairAttempts: 2,
        },
      }).success,
    ).toBe(true);
  });
});
