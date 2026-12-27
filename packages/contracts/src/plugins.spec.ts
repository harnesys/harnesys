import { describe, expect, test } from 'bun:test';
import { InstallPluginBodySchema } from './plugins.ts';

describe('InstallPluginBodySchema', () => {
  test('accepts a git source with a subdirectory and ref', () => {
    const parsed = InstallPluginBodySchema.safeParse({
      source: 'owner/repo',
      subdirectory: 'plugins/demo',
      ref: 'main',
    });
    expect(parsed.success).toBe(true);
  });

  test('accepts a local path, and a marketplace catalog reference', () => {
    expect(InstallPluginBodySchema.safeParse({ path: '/tmp/plugin' }).success).toBe(true);
    expect(
      InstallPluginBodySchema.safeParse({ registryId: 'r1', pluginName: 'demo' }).success,
    ).toBe(true);
  });

  test('rejects subdirectory without a git source', () => {
    const parsed = InstallPluginBodySchema.safeParse({
      path: '/tmp/plugin',
      subdirectory: 'plugins/demo',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((issue) => issue.message)).toContain(
        'subdirectory requires source (a git repository)',
      );
    }
  });

  test('rejects ambiguous path plus source', () => {
    const parsed = InstallPluginBodySchema.safeParse({
      source: 'owner/repo',
      path: '/tmp/plugin',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map((issue) => issue.message)).toContain(
        'Provide either path (local directory) or source, not both',
      );
    }
  });
});
