import { describe, expect, test } from 'bun:test';
import { usageKindLabel, usagePurposeDescription, usagePurposeLabel } from './usage-labels';

describe('usage labels', () => {
  test('maps known purposes and falls back to the raw value', () => {
    expect(usagePurposeLabel('memory.consolidate')).toBe('Memory consolidation');
    expect(usagePurposeLabel('eval.judge')).toBe('Eval judge');
    expect(usagePurposeLabel('prompt.enhance')).toBe('Prompt enhancement');
    expect(usagePurposeLabel('custom.future')).toBe('custom.future');
    expect(usagePurposeLabel(null)).toBe('Unknown');
    expect(usagePurposeDescription('memory.reflect')).toContain('reflection');
  });

  test('maps model kinds', () => {
    expect(usageKindLabel('embed')).toBe('Embedding');
    expect(usageKindLabel('decision')).toBe('Decision');
    expect(usageKindLabel('future-kind')).toBe('future-kind');
  });
});
