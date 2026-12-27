import { describe, expect, test } from 'bun:test';
import { AgentConfigSchema } from './agent.ts';
import {
  AgentFallbackSchema,
  AgentGenerationSettingsSchema,
  AgentModelRefSchema,
} from './agent-model.ts';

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

describe('agent fallback config', () => {
  test('AgentConfigSchema accepts fallbackJson provider/model entries and rejects extra fields', () => {
    expect(
      AgentConfigSchema.safeParse({
        fallbackJson: [{ provider: 'openai', model: 'gpt-4.1' }],
      }).success,
    ).toBe(true);
    expect(
      AgentConfigSchema.safeParse({
        fallbackJson: [{ provider: 'openai', model: 'gpt-4.1', effort: 'high' }],
      }).success,
    ).toBe(false);
    expect(AgentFallbackSchema.safeParse([]).success).toBe(true);
    expect(AgentFallbackSchema.safeParse([{ provider: '', model: 'gpt-4.1' }]).success).toBe(false);
  });

  test('AgentConfigSchema caps the fallback list at 10 entries', () => {
    const entries = Array.from({ length: 11 }, (_, index) => ({
      provider: 'openai',
      model: `model-${index}`,
    }));
    expect(AgentConfigSchema.safeParse({ fallbackJson: entries }).success).toBe(false);
  });
});
