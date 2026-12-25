import { describe, expect, test } from 'bun:test';
import { ModeOpPermissionsSchema } from './mode-presets.ts';

describe('ModeOpPermissionsSchema', () => {
  test('accepts tool and tool-action policy keys', () => {
    const parsed = ModeOpPermissionsSchema.safeParse({
      'tool:shell': 'ask',
      'tool:threads_manage:delete': 'deny',
    });
    expect(parsed.success).toBe(true);
  });

  test('rejects legacy operation keys', () => {
    for (const key of [
      'fs.read',
      'fs.write',
      'process',
      'network',
      'mcp',
      'agents',
      'mcp_manage',
    ]) {
      expect(ModeOpPermissionsSchema.safeParse({ [key]: 'allow' }).success).toBe(false);
    }
  });

  test('rejects malformed tool keys and invalid gates', () => {
    expect(ModeOpPermissionsSchema.safeParse({ tool: 'allow' }).success).toBe(false);
    expect(ModeOpPermissionsSchema.safeParse({ 'tool:shell:': 'allow' }).success).toBe(false);
    expect(ModeOpPermissionsSchema.safeParse({ 'tool:shell': 'maybe' }).success).toBe(false);
  });
});
